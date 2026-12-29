import {recordResponse,runContext} from './xshopRun';
import type { MerchandisingData } from '../src/types/merchandising';
import { createXShopSnapshotCache } from './xshopSnapshotCache';
import { pool } from './db';
import { createXShopStore, STORE_COMPLETE_KEY, API_SYNCED_THROUGH_KEY } from './xshopStore';
import { withSharedBuyers } from './xshopBuyerFeed';
import { readSharedSales } from './xshopShared';
import { buildSnapshotFromStore, syncFromXShopApi } from './xshopSync';
import { syncXShopBigQuery } from './xshopBigQuery';
import {mergeXShopHistory} from './xshopRefreshHistory';
import { xshopSnapshotStore, writerRunHistory } from './xshopSnapshotStore';
import { XShopReadError, withXShopRetries, xshopRetryDelay, xshopHttpError } from './xshopRead';

import { MERCH_STORE, fbRoot, type XShopConfig } from './xshopConfig';

type Row = Record<string, any>;

export async function fetchXShopAPI(resource: string, params: Record<string, string> = {}, signal?: AbortSignal, config: XShopConfig = MERCH_STORE) {
  signal?.throwIfAborted();
  const ROOT = config.id === 'fb' ? fbRoot() : config.root;
  const key = process.env[config.keyName];
  const secret = process.env[config.secretName];
  if (!ROOT || !key || !secret) throw new XShopReadError('credentials');
  const url = new URL(resource, ROOT);
  if (!url.href.startsWith(ROOT)) throw new Error('Invalid XShop API resource');
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  return withXShopRetries(async () => {
    const response = await fetch(url, {
      method: 'GET', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, Accept: 'application/json' },
    });
    recordResponse(resource, response);
    const httpError = xshopHttpError(response.status, response.headers.get('content-type'));
    // Never forward raw provider errors, credentials, headers or payment metadata to the browser/logs.
    if (httpError) throw new XShopReadError(httpError, xshopRetryDelay(response.headers.get('retry-after')));
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new XShopReadError('response');
    }
    let data: unknown;
    try { data = await response.json(); }
    catch (error) {
      if (error instanceof TypeError || (error instanceof Error && ['TimeoutError', 'AbortError'].includes(error.name))) throw error;
      throw new XShopReadError('response');
    }
    if (!Array.isArray(data)) throw new XShopReadError('response');
    const total = Number(response.headers.get('x-wp-total'));
    const pages = Number(response.headers.get('x-wp-totalpages'));
    if (!response.headers.has('x-wp-total') || !response.headers.has('x-wp-totalpages')
      || !Number.isInteger(total) || !Number.isInteger(pages) || total < 0 || pages < 0) {
      throw new XShopReadError('response');
    }
    return { data: data as Row[], total, pages };
  }, undefined, signal);
}

/** An order's notes (not paginated, no total headers). Raw notes stay in memory: callers keep only staff notes. */
export async function fetchXShopOrderNotes(orderId: number, signal?: AbortSignal): Promise<Row[]> {
  const key = process.env.XSHOP_CONSUMER_KEY;
  const secret = process.env.XSHOP_CONSUMER_SECRET;
  if (!key || !secret) throw new XShopReadError('credentials');
  if (!Number.isSafeInteger(orderId) || orderId <= 0) throw new Error('Invalid XShop order id');
  const url = new URL(`orders/${orderId}/notes`, MERCH_STORE.root);
  url.searchParams.set('type', 'internal');
  return withXShopRetries(async () => {
    const response = await fetch(url, {
      method: 'GET', redirect: 'error',
      signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(30000)]) : AbortSignal.timeout(30000),
      headers: { Authorization: `Basic ${Buffer.from(`${key}:${secret}`).toString('base64')}`, Accept: 'application/json' },
    });
    recordResponse('notes', response);
    const httpError = xshopHttpError(response.status, response.headers.get('content-type'));
    if (httpError) throw new XShopReadError(httpError, xshopRetryDelay(response.headers.get('retry-after')));
    if (!response.headers.get('content-type')?.includes('application/json')) throw new XShopReadError('response');
    const data = await response.json().catch(() => null);
    if (!Array.isArray(data)) throw new XShopReadError('response');
    return data as Row[];
  }, undefined, signal);
}

export async function mapConcurrent<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const result = new Array<R>(items.length);
  let next = 0;
  let failed = false;
  const workers = await Promise.allSettled(Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (!failed && next < items.length) {
      const index = next++;
      try {
        result[index] = await fn(items[index]);
      } catch (error) {
        failed = true;
        throw error;
      }
    }
  }));
  // Drain outstanding reads before another refresh can start; failed workers
  // must not keep downloading while a new request starts a second snapshot.
  const rejection = workers.find(worker => worker.status === 'rejected');
  if (rejection?.status === 'rejected') throw rejection.reason;
  return result;
}

export async function fetchAllXShop(resource: string, request = fetchXShopAPI, signal?: AbortSignal, filters: Record<string, string> = {}): Promise<Row[]> {
  signal?.throwIfAborted();
  const params = { per_page: '100', orderby: 'id', order: 'asc', ...filters };
  const first = await request(resource, { ...params, page: '1' }, signal);
  if (first.pages > 1000) throw new Error(`XShop ${resource} exceeds the safe pagination limit`);
  const remaining = await mapConcurrent(
    Array.from({ length: Math.max(0, first.pages - 1) }, (_, index) => index + 2), 3,
    page => request(resource, { ...params, page: String(page) }, signal),
  );
  const rows = first.data.concat(...remaining.map(page => page.data));
  const ids = new Set(rows.map(row => row.id));
  if (ids.size !== rows.length || rows.length !== first.total
    || remaining.some(page => page.total !== first.total || page.pages !== first.pages)) {
    throw new XShopReadError('pagination');
  }
  return rows;
}

/**
 * The snapshot is built from the app's own copy of XShop (webhooks + history import + API refresh).
 * The XShop API is read only to fill an empty copy (full read) and when someone presses
 * "Refresh XShop Data" (orders modified since the last successful refresh).
 */
export const sharedMerchReader = process.env.REPLIT_DEPLOYMENT === '1' || process.env.NODE_ENV === 'production';
let apiRefreshRequested = false;
async function fetchSnapshot(signal?: AbortSignal): Promise<MerchandisingData> {
  const started = Date.now();
  const useApi = apiRefreshRequested;
  apiRefreshRequested = false;
  if (sharedMerchReader) {
    const run=runContext.getStore(); if(run)run.mode='shared';
    // Never poll the blocked shop from this deployment. Local webhooks/imports
    // remain writers, but a warehouse snapshot must never be written back.
    const local = await buildSnapshotFromStore(xshopStore);
    const dirty = await Promise.all([xshopStore.dirtyOrders(1),
      ...(['products', 'customers', 'coupons', 'giftCards'] as const).map(k => xshopStore.dirtyRecords(k, 1))]);
    signal?.throwIfAborted();
    if (dirty.some(rows => rows.length)) await syncXShopBigQuery(xshopStore, local);
    signal?.throwIfAborted();
    return readSharedSales(local);
  }
  if (!await xshopStore.getState(STORE_COMPLETE_KEY)) await syncFromXShopApi(xshopStore, signal, true);
  else if (useApi) await syncFromXShopApi(xshopStore, signal);
  signal?.throwIfAborted();
  const snapshot = await buildSnapshotFromStore(xshopStore);
  snapshot.syncedAt = await xshopStore.getState(API_SYNCED_THROUGH_KEY);
  const dates = snapshot.orders.map(order => order.processedAt).sort();
  console.log(`XShop snapshot ready: ${snapshot.orders.length}/${snapshot.sourceOrderCount} recognized orders, ${snapshot.products.length} products, ${snapshot.customers.length} customers; ${dates[0]?.slice(0, 10)} to ${dates[dates.length - 1]?.slice(0, 10)}; ${Math.round((Date.now() - started) / 1000)}s`);
  return snapshot;
}

export const xshopStore = createXShopStore(pool, MERCH_STORE.prefix);
// Every committed snapshot also writes the changed orders to BigQuery and rebuilds the books feed.
const snapshotCache = createXShopSnapshotCache(fetchSnapshot, xshopSnapshotStore, undefined, undefined, undefined, undefined,
  async snapshot => {
    if (!snapshot.sharedFeed) await syncXShopBigQuery(xshopStore, snapshot);
  });
export async function loadXShopData(forceRefresh = false, waitForRefresh = false) {
  if (forceRefresh) apiRefreshRequested = true;
  const data = await snapshotCache.load(forceRefresh, waitForRefresh);
  // The old production snapshot can be fresh by cache age but weeks behind XShop.
  // Keep it available until the first shared read succeeds, without bypassing error backoff.
  if (sharedMerchReader && !data.sharedFeed && !data.snapshotStatus?.refreshing
    && !data.snapshotStatus?.refreshError && !forceRefresh) {
    return withSharedBuyers(await snapshotCache.load(true, true));
  }
  return withSharedBuyers(data);
}
export const clearXShopCache = snapshotCache.clear;
export const getXShopCacheStatus = snapshotCache.status;
export async function getXShopRefreshHistory(){
  const local=await snapshotCache.history();
  if(!sharedMerchReader)return local;
  try{
    const attempts=mergeXShopHistory(await writerRunHistory(),local.attempts).reverse();
    return {...local,attempts};
  }catch{return {...local,persistenceUnavailable:true}}
}

/**
 * Rebuild after webhooks or an import (debounced; no provider call). Waits for the store to hold a
 * whole history first, so a partial copy never replaces the last complete snapshot.
 */
let rebuildRequestedAt = 0, rebuildTimer: ReturnType<typeof setTimeout> | null = null, rebuilding: Promise<void> | null = null;
export function scheduleXShopRebuild(delayMs = 3000) {
  rebuildRequestedAt = Date.now();
  if (rebuildTimer) clearTimeout(rebuildTimer);
  rebuildTimer = setTimeout(() => { rebuildTimer = null; void rebuildXShopNow(); }, delayMs);
  rebuildTimer.unref?.();
}
export function rebuildXShopNow(): Promise<void> {
  return rebuilding ??= (async () => {
    let builtAt = -Infinity, ok = false;
    try {
      if (!await xshopStore.getState(STORE_COMPLETE_KEY)) return;
      // A rebuild already running may have read the copy before the latest delivery: go again.
      for (let round = 0; round < 5 && builtAt < rebuildRequestedAt; round++) {
        builtAt = Date.parse((await snapshotCache.refreshNow(true)).lastUpdated);
      }
      ok = true;
    } catch {
      console.warn('XShop rebuild after webhook/import failed; the next delivery or refresh retries it');
    } finally {
      rebuilding = null;
      if (ok && builtAt < rebuildRequestedAt && !rebuildTimer) scheduleXShopRebuild();
    }
  })();
}
