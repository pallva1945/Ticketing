import express from 'express';
import { authenticateUser } from './adminRoutes';
import { getUserByEmail, pool } from './db';
import { FB_STORE, fbConfigured } from './xshopConfig';
import { createXShopStore, STORE_COMPLETE_KEY, type XShopStore } from './xshopStore';
import { registerXShopWebhook } from './xshopWebhook';
import { syncFromXShopApi } from './xshopSync';
import { importXShopRecords } from './xshopImport';
import { syncFBToBigQuery } from './xshopBigQuery';

export const FB_IMPORT = '/api/xshop/fb/import';
const defaults = {
  configured: fbConfigured,
  // Provisioned once in development, not by the running app or on a webhook request.
  open: () => createXShopStore(pool, FB_STORE.prefix, true),
  flush: syncFBToBigQuery,
  secret: () => process.env[FB_STORE.webhookName],
  async admin(req: express.Request) {
    const session = authenticateUser(req);
    const user = session?.email && await getUserByEmail(session.email);
    return !!user && user.status === 'active' && user.role === 'admin' && (!user.expires_at || new Date(user.expires_at) > new Date());
  },
};

/** Coalesce simultaneous till deliveries without losing a change made during a write. */
function createQueue(store: XShopStore, flush: typeof syncFBToBigQuery) {
  let pending: Promise<void> | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let changed = false;
  function drain(): Promise<void> {
    if (timer) clearTimeout(timer);
    timer = undefined;
    changed = true;
    if (!pending) pending = (async () => {
      do {
        changed = false;
        await flush(store);
      } while (changed);
    })().finally(() => { pending = undefined; });
    return pending;
  }
  function schedule(delay = 2000) {
    if (timer) return;
    timer = setTimeout(() => void drain().catch(() => {
      console.warn('F&B store: warehouse sync pending; retrying');
      schedule(60_000);
    }), delay);
    timer.unref();
  }
  return { schedule, drain };
}

/** Register before the global JSON parser: WooCommerce signs the original request bytes. */
export function registerFBStore(app: express.Application, deps = defaults) {
  if (!deps.configured()) {
    app.post([FB_STORE.webhookPath, FB_IMPORT], (_req, res) => {
      res.status(503).json({ success: false, code: 'fb_store_off' });
    });
    return { connected: false, catchUp: async () => {} };
  }
  const store = deps.open();
  const queue = createQueue(store, deps.flush);
  const webhook = registerXShopWebhook(app, store, () => queue.schedule(), deps.secret, null, FB_STORE);
  let importing = false;
  app.post(FB_IMPORT, express.json({ limit: '50mb' }), async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    if (!await deps.admin(req).catch(() => false)) { res.status(403).json({ success: false }); return; }
    if (importing) { res.status(409).json({ success: false, code: 'import_busy' }); return; }
    importing = true;
    try {
      const body = req.body ?? {};
      let result;
      if (body.fromApi === true) {
        result = await syncFromXShopApi(store, AbortSignal.timeout(240_000), false, FB_STORE);
      } else {
        const lists = ['orders', 'customers', 'products'].map(k => body[k]).filter(v => v !== undefined);
        if (!lists.length || lists.some(v => !Array.isArray(v)) || lists.reduce((n, v) => n + v.length, 0) > 2000) {
          res.status(400).json({ success: false, code: 'invalid_fb_import' }); return;
        }
        const { orders, customers, products } = body;
        result = await importXShopRecords(store, { orders, customers, products });
        if (!result.invalid && body.final === true) await store.setState(STORE_COMPLETE_KEY, new Date().toISOString());
      }
      try { await queue.drain(); }
      catch { queue.schedule(60_000); throw new Error('F&B write pending'); }
      res.json({ success: true, ...result });
    } catch {
      res.status(503).json({ success: false, code: 'fb_import_failed' });
    } finally { importing = false; }
  });
  return {
    connected: true,
    async catchUp() {
      try {
        await webhook.catchUp();
        // A worker may have stopped after persisting a delivery but before the debounced flush.
        const pending = await Promise.all([store.dirtyOrders(1), store.dirtyRecords('customers', 1), store.dirtyRecords('products', 1)]);
        if (pending.some(rows => rows.length)) queue.schedule();
      } catch { console.warn('F&B store: pending deliveries could not be checked'); }
    },
  };
}
