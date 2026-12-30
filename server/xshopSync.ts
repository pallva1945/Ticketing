import {uploadGiveawayNotes} from './xshopGiveawayWarehouse';
import {runContext} from './xshopRun';
import type { MerchandisingData } from '../src/types/merchandising';
import { isRecognizedOrder, isPendingPaymentOrder, mapPendingOrder, mapXShopOrder, mapXShopProduct, mapXShopCustomers } from './xshopMapping';
import { fetchAllXShop, fetchXShopAPI, fetchXShopOrderNotes, mapConcurrent } from './xshopApi';
import { staffNotes, wantsGiveawayNotes } from './xshopOrderNotes';
import { API_SYNCED_THROUGH_KEY, STORE_COMPLETE_KEY, type StoredOrder, type XShopStore } from './xshopStore';

import { MERCH_STORE, type XShopConfig } from './xshopConfig';

type Row = Record<string, any>;
/** Overlap for the incremental refresh, so an order saved while the last one ran is not missed. */
const OVERLAP_MS = 10 * 60 * 1000;
const wooGmt = (iso: string) => iso.slice(0, 19);

/**
 * Refunds for the mapping. Webhooks and the order list only give each refund's id and amount: then
 * the refund is an amount-only refund dated when we first saw it (split over lines and shipping by
 * value). The API refresh and the history import bring the full refunds (own dates and lines).
 */
export function refundsFor(order: StoredOrder): Row[] {
  const summary: Row[] = Array.isArray(order.payload.refunds) ? order.payload.refunds : [];
  if (order.refundDetails && summary.every(r => order.refundDetails!.some(d => String(d.id) === String(r.id)))) return order.refundDetails;
  return summary.map(r => ({
    id: r.id, amount: String(Math.abs(Number(r.total) || 0)),
    date_created_gmt: order.refundFirstSeen[String(r.id)] || order.receivedAt,
  }));
}

/**
 * The Merchandising snapshot built from the app's own copy of XShop (no provider call).
 * `lastUpdated` is the moment the copy was read: anything stored after it needs another build.
 */
export async function buildSnapshotFromStore(store: XShopStore): Promise<MerchandisingData> {
  const lastUpdated = new Date().toISOString();
  const [stored, rawProducts, rawCustomers] = await Promise.all([store.loadOrders(), store.loadProducts(), store.loadCustomers()]);
  const recognized = stored.filter(order => isRecognizedOrder(order.payload));
  const orders = recognized.map(order => mapXShopOrder(order.payload, refundsFor(order)));
  if (orders.some(order => order.currency !== 'EUR')) throw new Error('XShop contains non-EUR orders; currency conversion is required');
  return {
    orders,
    products: rawProducts.map(product => mapXShopProduct(product.payload, product.variations)),
    customers: mapXShopCustomers(rawCustomers, orders),
    pendingPayment: stored.filter(order => isPendingPaymentOrder(order.payload)).map(order => mapPendingOrder(order.payload)),
    latestOrderAt: stored.map(o => o.payload.date_created_gmt).filter(Boolean).sort().at(-1)?.replace(/Z?$/, 'Z'),
    lastUpdated, source: 'XShop', complete: true,
    sourceOrderCount: stored.length, excludedOrderCount: stored.length - orders.length,
  };
}

/**
 * The manual fallback ("Refresh XShop Data"): reads from the XShop API and saves into the copy.
 * Full the first time (or `full`), afterwards only orders and products modified since the last
 * successful refresh. Customers are always read in full (the API has no modified filter for them).
 */
export async function syncFromXShopApi(store: XShopStore, signal?: AbortSignal, full = false, config: XShopConfig = MERCH_STORE) {
  const request: typeof fetchXShopAPI = (resource, params, abort) => fetchXShopAPI(resource, params, abort, config);
  const started = new Date();
  const since = full ? null : await store.getState(API_SYNCED_THROUGH_KEY);
  const run=runContext.getStore();
  if(run)run.mode=since?'incremental':'full';
  const filters: Record<string, string> = since ? { modified_after: wooGmt(new Date(Date.parse(since) - OVERLAP_MS).toISOString()), dates_are_gmt: 'true' } : {};
  const rawOrders = await fetchAllXShop('orders', request, signal, filters);
  if(run)run.received=rawOrders.length;
  // A variation's stock, price or cost can change without advancing the parent timestamp.
  const rawProducts = await fetchAllXShop('products', request, signal, config.id === 'merch' ? {} : filters);
  if(run)run.products=rawProducts.length;
  if (config.id === 'merch' && !rawProducts.length) throw new Error('Empty XShop catalogue');
  const rawCustomers = await fetchAllXShop('customers', request, signal, { role: 'all' });
  if(run)run.customers=rawCustomers.length;
  const rawCoupons = config.id === 'fb' ? [] : await fetchAllXShop('coupons', request, signal);
  const refunds = new Map((await mapConcurrent(rawOrders.filter(order => order.refunds?.length), 3, async order => ({
    id: order.id, refunds: await fetchAllXShop(`orders/${order.id}/refunds`, request, signal),
  }))).map(row => [row.id, row.refunds]));
  const variations = new Map((await mapConcurrent(rawProducts.filter(product => product.type === 'variable'), 3, async product => ({
    id: product.id, rows: await fetchAllXShop(`products/${product.id}/variations`, request, signal),
  }))).map(row => [row.id, row.rows]));
  signal?.throwIfAborted();
  const receivedAt = started.toISOString();
  let changed = 0;
  if(run){run.added=0;run.modified=0;}
  for (const order of rawOrders) {
    if (await store.upsertOrder(order, 'api', receivedAt, refunds.get(order.id) ?? [], false) === 'stored') changed++;
  }
  for (const product of rawProducts) {
    if (await store.upsertProduct(product, product.type === 'variable' ? variations.get(product.id) ?? [] : []) === 'stored') changed++;
  }
  // Customers and coupons have no modified filter in the API: always read in full.
  for (const customer of rawCustomers) {
    if (await store.upsertCustomer(customer, 'api') === 'stored') changed++;
  }
  for (const coupon of rawCoupons) {
    if (await store.upsertCoupon(coupon, 'api') === 'stored') changed++;
  }
  const customerIds = new Set(rawCustomers.map(row => Number(row.id)));
  for (const customer of await store.loadCustomers()) {
    if (!customerIds.has(Number(customer.id))) await store.deleteCustomer(Number(customer.id));
  }
  const couponIds = new Set(rawCoupons.map(row => Number(row.id)));
  if (config.id === 'merch') for (const coupon of await store.loadCoupons()) {
    if (!couponIds.has(Number(coupon.id))) await store.deleteCoupon(Number(coupon.id));
  }
  if (!since) {
    // A full read is the whole shop: orders and products it no longer has were deleted in XShop.
    const orderIds = new Set(rawOrders.map(order => Number(order.id)));
    for (const order of await store.loadOrders()) {
      if (!orderIds.has(order.orderId) && order.source !== 'import' && await store.deleteOrder(order.orderId, receivedAt) === 'stored') changed++;
    }
    const productIds = new Set(rawProducts.map(product => Number(product.id)));
    for (const product of await store.loadProducts()) {
      if (!productIds.has(Number(product.payload.id))) await store.deleteProduct(Number(product.payload.id));
    }
    await store.setState(STORE_COMPLETE_KEY, receivedAt);
  }
  await store.setState(API_SYNCED_THROUGH_KEY, receivedAt);
  if (config.id === 'merch') changed += await refreshGiveawayNotes(store, undefined, signal);
  console.log(`XShop ${since ? 'incremental' : 'full'} API refresh: ${rawOrders.length} orders, ${rawProducts.length} products, ${rawCustomers.length} customers and ${rawCoupons.length} coupons read, ${changed} changed`);
  return { full: !since, orders: rawOrders.length, products: rawProducts.length, changed };
}

// Serialize startup, webhook and API work. Even an empty successful read is a checkpoint.
let notesQueue = Promise.resolve();
export function refreshGiveawayNotes(store: XShopStore, orderIds?: number[], signal?: AbortSignal): Promise<number> {
  const work = notesQueue.then(async () => {
    const ids = (await store.pendingNoteOrders()).filter(row => {
      if (orderIds && !orderIds.includes(Number(row.order_id))) return false;
      if (wantsGiveawayNotes(row.payload)) return true;
      if (!isRecognizedOrder(row.payload)) return false;
      const order = mapXShopOrder(row.payload, row.refund_details ?? row.payload.refunds ?? []);
      return order.financialStatus !== 'refunded' && order.lineItems.some(item => item.quantity > 0 && item.netRevenue === 0 && order.revenueAllocation !== 'unreconciled');
    }).map(row => Number(row.order_id));
    let failed = 0;
    for (const [i,id] of ids.entries()) {
      signal?.throwIfAborted();
      try {
        const raw = await fetchXShopOrderNotes(id, signal);
        await store.saveOrderNotes(id, staffNotes(raw));
      } catch {
        signal?.throwIfAborted();
        // Stop after the provider's retries. Leave old values and retry pending reads next cycle.
        failed = ids.length - i;
        break;
      }
      await new Promise(resolve => setTimeout(resolve, 450));
    }
    const run = runContext.getStore();
    if (run) run.notesFailed = failed;
    if (failed) console.warn(`XShop: ${failed} note reads pending`);
    try { return await uploadGiveawayNotes(store); }
    catch {
      if (run) run.notesFailed = failed + 1;
      console.warn('XShop: note upload pending');
      return 0;
    }
  });
  notesQueue = work.then(()=>{},()=>{});
  return work;
}
