import express from 'express';
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { XShopStore } from './xshopStore';

import { MERCH_STORE, type XShopConfig } from './xshopConfig';

/**
 * XShop (WooCommerce) webhooks: `POST /api/xshop/webhook`, no session. Each delivery must carry
 * X-WC-Webhook-Signature = base64 HMAC-SHA256 of the raw body with the secret XSHOP_WEBHOOK_SECRET;
 * without the secret everything is refused. A delivery is logged, answered 200 at once and
 * processed afterwards (its payload is kept only until processed, so a restart can finish it).
 */
export const XSHOP_WEBHOOK_PATH = MERCH_STORE.webhookPath;
export const XSHOP_WEBHOOK_MAX_BYTES = 2 * 1024 * 1024;
export const XSHOP_WEBHOOK_RATE = { windowMs: 60_000, max: 300 };
const ORDER_TOPICS = new Set(['order.created', 'order.updated', 'order.restored', 'order.deleted']);
const PRODUCT_TOPICS = new Set(['product.created', 'product.updated', 'product.restored', 'product.deleted']);
const CUSTOMER_TOPICS = new Set(['customer.created', 'customer.updated', 'customer.deleted']);
const COUPON_TOPICS = new Set(['coupon.created', 'coupon.updated', 'coupon.restored', 'coupon.deleted']);

export function xshopSignatureValid(rawBody: Buffer, signature: string | undefined, secret: string): boolean {
  if (!signature) return false;
  const expected = Buffer.from(createHmac('sha256', secret).update(rawBody).digest('base64'));
  const given = Buffer.from(signature.trim());
  return given.length === expected.length && timingSafeEqual(given, expected);
}

import { wantsGiveawayNotes } from './xshopOrderNotes';
type Row = Record<string, any>;
const header = (req: express.Request, name: string) => {
  const value = req.headers[name];
  return typeof value === 'string' ? value.slice(0, 200) : null;
};

/** Per-IP fixed window, in memory (each instance limits its own share). */
export function createRateLimit({ windowMs, max } = XSHOP_WEBHOOK_RATE, now = Date.now) {
  const hits = new Map<string, { start: number; count: number }>();
  return (req: express.Request, res: express.Response, next: express.NextFunction) => {
    const key = req.ip || 'unknown';
    const time = now();
    let entry = hits.get(key);
    if (!entry || time - entry.start >= windowMs) {
      if (hits.size > 10_000) hits.clear();
      entry = { start: time, count: 0 };
      hits.set(key, entry);
    }
    if (++entry.count > max) {
      res.setHeader('Retry-After', String(Math.ceil((entry.start + windowMs - time) / 1000)));
      res.status(429).json({ success: false, message: 'Too many requests' });
      return;
    }
    next();
  };
}

/** Applies one delivery to the store. Returns the log result and whether the snapshot must be rebuilt. */
export async function applyXShopDelivery(store: XShopStore, topic: string, payload: Row, receivedAt: string): Promise<{ result: string; detail: string; changed: boolean }> {
  if (ORDER_TOPICS.has(topic)) {
    const id = Number(payload?.id);
    const outcome = topic === 'order.deleted' ? await store.deleteOrder(id, receivedAt)
      : await store.upsertOrder(payload, 'webhook', receivedAt, null, topic === 'order.restored');
    return { result: 'processed', detail: outcome, changed: outcome === 'stored' };
  }
  if (PRODUCT_TOPICS.has(topic)) {
    const id = Number(payload?.id);
    const outcome = topic === 'product.deleted' ? await store.deleteProduct(id) : await store.upsertProduct(payload, null, topic === 'product.restored');
    return { result: 'processed', detail: outcome, changed: outcome === 'stored' };
  }
  if (CUSTOMER_TOPICS.has(topic)) {
    const outcome = topic === 'customer.deleted' ? await store.deleteCustomer(Number(payload?.id)) : await store.upsertCustomer(payload, 'webhook');
    return { result: 'processed', detail: outcome, changed: outcome === 'stored' };
  }
  if (COUPON_TOPICS.has(topic)) {
    const outcome = topic === 'coupon.deleted' ? await store.deleteCoupon(Number(payload?.id)) : await store.upsertCoupon(payload, 'webhook', topic === 'coupon.restored');
    return { result: 'processed', detail: outcome, changed: outcome === 'stored' };
  }
  return { result: 'ignored', detail: 'topic not used', changed: false };
}

export function registerXShopWebhook(app: express.Application, store: XShopStore, onChange: () => void,
  secret: (() => string | undefined) | undefined = undefined,
  /** Giveaway orders: read their staff notes (AUT/MOT); resolves true when new notes were stored. */
  readGiveawayNotes: ((orderId: number) => Promise<boolean>) | null = null,
  config: XShopConfig = MERCH_STORE) {
  async function handleDelivery(id: number, topic: string, payload: Row, receivedAt: string) {
    try {
      const { result, detail, changed } = await applyXShopDelivery(store, topic, payload, receivedAt);
      await store.finishDelivery(id, result, detail);
      if (changed) onChange();
      if (readGiveawayNotes && ORDER_TOPICS.has(topic) && topic !== 'order.deleted' && wantsGiveawayNotes(payload)) {
        void readGiveawayNotes(Number(payload.id)).then(stored => { if (stored) onChange(); }).catch(() => {});
      }
    } catch (error) {
      // Never log the payload (customer data) or raw errors with it.
      const detail = config.id === 'fb' ? 'F&B delivery failed' : error instanceof Error ? error.message.slice(0, 200) : 'unknown error';
      console.warn(config.id === 'fb' ? detail : `XShop webhook ${topic} could not be processed: ${detail}`);
      await store.finishDelivery(id, 'failed', detail).catch(() => {});
    }
  }

  app.post(config.webhookPath, createRateLimit(), express.raw({ type: () => true, limit: XSHOP_WEBHOOK_MAX_BYTES }), async (req, res) => {
    const receivedAt = new Date().toISOString();
    const deliveryId = header(req, 'x-wc-webhook-delivery-id');
    const topic = header(req, 'x-wc-webhook-topic');
    const body: Buffer = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
    const log = (result: string, detail: string | null = null, resourceId: string | null = null) =>
      store.logDelivery({ deliveryId, topic, resourceId, receivedAt, result, detail }).catch(() => 0);
    try {
      const key = secret ? secret() : process.env[config.webhookName];
      if (!key) {
        await log('rejected_no_secret');
        res.status(503).json({ success: false, message: 'Webhook not configured' });
        return;
      }
      // WooCommerce checks a new webhook with an unsigned "webhook_id=N" ping: answer it, store nothing.
      if (!topic && !req.headers['x-wc-webhook-signature'] && /^webhook_id=\d{1,12}$/.test(body.toString('utf8').trim())) {
        await log('ping');
        res.json({ success: true });
        return;
      }
      if (!xshopSignatureValid(body, header(req, 'x-wc-webhook-signature') ?? undefined, key)) {
        await log('rejected_signature');
        res.status(401).json({ success: false, message: 'Invalid signature' });
        return;
      }
      let payload: Row;
      try {
        payload = JSON.parse(body.toString('utf8'));
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('not an object');
      } catch {
        await log('rejected', 'body is not a JSON object');
        res.status(400).json({ success: false, message: 'Invalid body' });
        return;
      }
      const resourceId = payload.id === undefined ? null : String(payload.id).slice(0, 40);
      if (!topic) {
        await log('rejected', 'missing topic', resourceId);
        res.status(400).json({ success: false, message: 'Missing topic' });
        return;
      }
      if (deliveryId && await store.deliverySeen(deliveryId)) {
        await log('duplicate', null, resourceId);
        res.json({ success: true, duplicate: true });
        return;
      }
      const id = await store.logDelivery({ deliveryId, topic, resourceId, receivedAt, result: 'received', payload });
      res.json({ success: true });
      setImmediate(() => { void handleDelivery(id, topic, payload, receivedAt); });
    } catch {
      // Storage unavailable: let WooCommerce retry the delivery.
      if (!res.headersSent) res.status(503).json({ success: false, message: 'Temporarily unavailable' });
    }
  });
  // Payload too large and other body errors: answer without a stack trace.
  app.use(config.webhookPath, (error: Row, _req: express.Request, res: express.Response, next: express.NextFunction) => {
    if (!error) return next();
    void store.logDelivery({ deliveryId: null, topic: null, resourceId: null, receivedAt: new Date().toISOString(),
      result: 'rejected', detail: error.type === 'entity.too.large' ? 'body too large' : 'unreadable body' }).catch(() => {});
    res.status(error.type === 'entity.too.large' ? 413 : 400).json({ success: false, message: 'Rejected' });
  });

  return {
    /** Deliveries accepted before a restart but not processed yet. */
    async catchUp() {
      for (const delivery of await store.unprocessedDeliveries()) {
        await handleDelivery(delivery.id, delivery.topic, delivery.payload, delivery.receivedAt);
      }
    },
  };
}
