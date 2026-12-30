import {runContext} from './xshopRun';
import type pg from 'pg';

/**
 * The app's own copy of XShop (Postgres): the raw orders and products as XShop sent them, filled by
 * webhooks, the one-off history import and the manual API refresh. Raw payloads include customer
 * details, so they stay here only; BigQuery gets the PII-free tables built from them.
 */
type Row = Record<string, any>;
export type UpsertResult = 'stored' | 'unchanged' | 'stale';
export type XShopSource = 'webhook' | 'import' | 'api';
export type RecordKind = 'customers' | 'products' | 'coupons' | 'giftCards';

export interface StoredOrder {
  orderId: number;
  payload: Row;
  /** Full refund records (with dates and lines) when known; null when only the order's summary is known. */
  refundDetails: Row[] | null;
  /** Refund id → when we first saw it (the refund date when XShop gives no details). */
  refundFirstSeen: Record<string, string>;
  source: XShopSource;
  receivedAt: string;
}

export interface XShopDelivery {
  deliveryId: string | null;
  topic: string | null;
  resourceId: string | null;
  receivedAt: string;
  result: string;
  detail?: string | null;
  payload?: unknown;
}

const iso = (value: unknown, fallback: string) => {
  if (typeof value !== 'string' || !value) return fallback;
  const date = new Date(value.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : fallback;
};
const refundIds = (payload: Row) => (Array.isArray(payload.refunds) ? payload.refunds : []).map((r: Row) => String(r.id));
// JSONB does not keep key order: compare canonical forms.
const canonical = (value: unknown): unknown => Array.isArray(value) ? value.map(canonical)
  : value && typeof value === 'object' ? Object.fromEntries(Object.keys(value).sort().map(key => [key, canonical((value as Row)[key])])) : value;
const sameJson = (a: unknown, b: unknown) => JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));

export function createXShopStore(pool: pg.Pool, prefix = 'xshop_', provisioned = false) {
  const t = {
    orders: `${prefix}raw_orders`, products: `${prefix}raw_products`, customers: `${prefix}raw_customers`,
    deliveries: `${prefix}webhook_deliveries`, state: `${prefix}sync_state`,
    coupons: `${prefix}raw_coupons`, giftCards: `${prefix}raw_gift_cards`, notes: `${prefix}order_notes`,
  };
  /** Customers and coupons: latest `date_modified` wins, deletes are tombstones. */
  const entity = (table: string, idColumn: string) => ({
    async upsert(payload: Row, source: XShopSource, force = false): Promise<UpsertResult> {
      const id = Number(payload?.id);
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('XShop record without a valid id');
      const modifiedAt = iso(payload.date_modified_gmt, new Date().toISOString());
      return tx(async client => {
        const { rows: [existing] } = await client.query(`SELECT modified_at, payload, deleted FROM ${table} WHERE ${idColumn} = $1 FOR UPDATE`, [id]);
        // Records without date_modified (some accounts) are dated when received: an identical payload is unchanged.
        if (existing && !force && !existing.deleted && sameJson(existing.payload, payload)) return 'unchanged';
        if (existing && existing.modified_at && !force && modifiedAt < new Date(existing.modified_at).toISOString()) return 'stale';
        await client.query(`INSERT INTO ${table} (${idColumn}, modified_at, payload, deleted, source, updated_at, bq_synced_at) VALUES ($1, $2, $3, false, $4, now(), NULL)
          ON CONFLICT (${idColumn}) DO UPDATE SET modified_at = EXCLUDED.modified_at, payload = EXCLUDED.payload, deleted = false, source = EXCLUDED.source,
            updated_at = now(), bq_synced_at = NULL`, [id, modifiedAt, JSON.stringify(payload), source]);
        return 'stored';
      });
    },
    async remove(id: number): Promise<UpsertResult> {
      if (!Number.isSafeInteger(id) || id <= 0) throw new Error('XShop record without a valid id');
      await init();
      const { rowCount } = await pool.query(`UPDATE ${table} SET deleted = true, updated_at = now(), bq_synced_at = NULL WHERE ${idColumn} = $1 AND NOT deleted`, [id]);
      return rowCount ? 'stored' : 'unchanged';
    },
    async load(): Promise<Row[]> {
      await init();
      return (await pool.query(`SELECT payload FROM ${table} WHERE NOT deleted ORDER BY ${idColumn}`)).rows.map(row => row.payload);
    },
  });
  let ready: Promise<void> | null = provisioned ? Promise.resolve() : null;
  const init = () => ready ??= pool.query(`
    CREATE TABLE IF NOT EXISTS ${t.orders} (
      order_id BIGINT PRIMARY KEY,
      modified_at TIMESTAMPTZ NOT NULL,
      status TEXT,
      payload JSONB NOT NULL,
      refund_details JSONB,
      refund_first_seen JSONB NOT NULL DEFAULT '{}'::jsonb,
      deleted BOOLEAN NOT NULL DEFAULT false,
      source TEXT NOT NULL,
      received_at TIMESTAMPTZ NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      bq_synced_at TIMESTAMPTZ
    );
    CREATE INDEX IF NOT EXISTS ${t.orders}_dirty ON ${t.orders} (updated_at) WHERE bq_synced_at IS NULL;
    CREATE TABLE IF NOT EXISTS ${t.products} (
      product_id BIGINT PRIMARY KEY,
      modified_at TIMESTAMPTZ NOT NULL,
      payload JSONB NOT NULL,
      variations JSONB,
      deleted BOOLEAN NOT NULL DEFAULT false,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ${t.customers} (
      customer_id BIGINT PRIMARY KEY,
      payload JSONB NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    ALTER TABLE ${t.products} ADD COLUMN IF NOT EXISTS bq_synced_at TIMESTAMPTZ;
    ALTER TABLE ${t.customers} ADD COLUMN IF NOT EXISTS modified_at TIMESTAMPTZ;
    ALTER TABLE ${t.customers} ADD COLUMN IF NOT EXISTS deleted BOOLEAN NOT NULL DEFAULT false;
    ALTER TABLE ${t.customers} ADD COLUMN IF NOT EXISTS source TEXT;
    ALTER TABLE ${t.customers} ADD COLUMN IF NOT EXISTS bq_synced_at TIMESTAMPTZ;
    CREATE TABLE IF NOT EXISTS ${t.coupons} (
      coupon_id BIGINT PRIMARY KEY,
      modified_at TIMESTAMPTZ NOT NULL,
      payload JSONB NOT NULL,
      deleted BOOLEAN NOT NULL DEFAULT false,
      source TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      bq_synced_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS ${t.giftCards} (
      card_key TEXT PRIMARY KEY,
      payload JSONB NOT NULL,
      source TEXT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
      bq_synced_at TIMESTAMPTZ
    );
    CREATE TABLE IF NOT EXISTS ${t.deliveries} (
      id BIGSERIAL PRIMARY KEY,
      delivery_id TEXT,
      topic TEXT,
      resource_id TEXT,
      received_at TIMESTAMPTZ NOT NULL,
      processed_at TIMESTAMPTZ,
      result TEXT NOT NULL,
      detail TEXT,
      payload JSONB
    );
    CREATE INDEX IF NOT EXISTS ${t.deliveries}_delivery ON ${t.deliveries} (delivery_id);
    CREATE INDEX IF NOT EXISTS ${t.deliveries}_received ON ${t.deliveries} (received_at);
    CREATE TABLE IF NOT EXISTS ${t.notes} (
      order_id BIGINT PRIMARY KEY,
      notes JSONB NOT NULL,
      fetched_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );
    CREATE TABLE IF NOT EXISTS ${t.state} (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
    );`).then(() => {}).catch(error => { ready = null; throw error; });

  async function tx<T>(work: (client: pg.PoolClient) => Promise<T>): Promise<T> {
    await init();
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const result = await work(client);
      await client.query('COMMIT');
      return result;
    } catch (error) {
      await client.query('ROLLBACK').catch(() => {});
      throw error;
    } finally {
      client.release();
    }
  }

  const customers = entity(t.customers, 'customer_id');
  const coupons = entity(t.coupons, 'coupon_id');
  const recordTables: Record<RecordKind, { table: string; id: string }> = {
    customers: { table: t.customers, id: 'customer_id' }, products: { table: t.products, id: 'product_id' },
    coupons: { table: t.coupons, id: 'coupon_id' }, giftCards: { table: t.giftCards, id: 'card_key' },
  };

  return {
    tables: t,
    init,

    /**
     * Latest version wins: an older `date_modified` is ignored ("stale"), the same version again is
     * "unchanged" unless it brings refund details we did not have. `force` (order.restored) accepts
     * the payload even when a deletion was recorded later.
     */
    async upsertOrder(payload: Row, source: XShopSource, receivedAt: string, refundDetails: Row[] | null = null, force = false): Promise<UpsertResult> {
      const orderId = Number(payload?.id);
      if (!Number.isSafeInteger(orderId) || orderId <= 0) throw new Error('XShop order without a valid id');
      const modifiedAt = iso(payload.date_modified_gmt, receivedAt);
      let inserted=false;
      const outcome:UpsertResult=await tx(async client => {
        const { rows: [existing] } = await client.query(
          `SELECT modified_at, payload, refund_details, refund_first_seen, deleted FROM ${t.orders} WHERE order_id = $1 FOR UPDATE`, [orderId]);
        const firstSeen: Record<string, string> = { ...(existing?.refund_first_seen || {}) };
        for (const id of refundIds(payload)) firstSeen[id] ??= receivedAt;
        let details = refundDetails;
        if (existing) {
          const previous = new Date(existing.modified_at).toISOString();
          if (!force && modifiedAt < previous) return 'stale';
          // Keep known refund details while they still cover every refund of the order.
          if (!details && existing.refund_details && refundIds(payload).every(id =>
            (existing.refund_details as Row[]).some(r => String(r.id) === id))) details = existing.refund_details;
          if (!force && modifiedAt === previous && !existing.deleted && sameJson(existing.payload, payload)
            && sameJson(existing.refund_details, details) && sameJson(existing.refund_first_seen, firstSeen)) return 'unchanged';
        }
        await client.query(`INSERT INTO ${t.orders} (order_id, modified_at, status, payload, refund_details, refund_first_seen, deleted, source, received_at, updated_at, bq_synced_at)
          VALUES ($1, $2, $3, $4, $5, $6, false, $7, $8, now(), NULL)
          ON CONFLICT (order_id) DO UPDATE SET modified_at = EXCLUDED.modified_at, status = EXCLUDED.status, payload = EXCLUDED.payload,
            refund_details = EXCLUDED.refund_details, refund_first_seen = EXCLUDED.refund_first_seen, deleted = false,
            source = EXCLUDED.source, received_at = EXCLUDED.received_at, updated_at = now(), bq_synced_at = NULL`,
          [orderId, force && existing && modifiedAt < new Date(existing.modified_at).toISOString() ? receivedAt : modifiedAt,
            String(payload.status ?? ''), JSON.stringify(payload), details ? JSON.stringify(details) : null, JSON.stringify(firstSeen), source, receivedAt]);
        inserted=!existing;
        return 'stored';
      });
      const run=runContext.getStore();
      if(run && source==='api' && outcome==='stored'){
        const key=inserted?'added':'modified';run[key]=(run[key]??0)+1;
      }
      return outcome;
    },

    /** order.deleted: a tombstone (kept, so a late older update cannot bring the order back). */
    async deleteOrder(orderId: number, at: string): Promise<UpsertResult> {
      if (!Number.isSafeInteger(orderId) || orderId <= 0) throw new Error('XShop order without a valid id');
      return tx(async client => {
        const { rows: [existing] } = await client.query(`SELECT deleted FROM ${t.orders} WHERE order_id = $1 FOR UPDATE`, [orderId]);
        if (existing?.deleted) return 'unchanged';
        await client.query(`INSERT INTO ${t.orders} (order_id, modified_at, status, payload, deleted, source, received_at, updated_at, bq_synced_at)
          VALUES ($1, $2, 'deleted', $3, true, 'webhook', $2, now(), NULL)
          ON CONFLICT (order_id) DO UPDATE SET deleted = true, status = 'deleted', modified_at = GREATEST(${t.orders}.modified_at, EXCLUDED.modified_at),
            updated_at = now(), bq_synced_at = NULL`, [orderId, at, JSON.stringify({ id: orderId })]);
        return 'stored';
      });
    },

    async upsertProduct(payload: Row, variations: Row[] | null = null, force = false): Promise<UpsertResult> {
      const productId = Number(payload?.id);
      if (!Number.isSafeInteger(productId) || productId <= 0) throw new Error('XShop product without a valid id');
      const modifiedAt = iso(payload.date_modified_gmt, new Date().toISOString());
      return tx(async client => {
        const { rows: [existing] } = await client.query(`SELECT modified_at, payload, variations, deleted FROM ${t.products} WHERE product_id = $1 FOR UPDATE`, [productId]);
        const keptVariations = variations ?? existing?.variations ?? null;
        if (existing) {
          const previous = new Date(existing.modified_at).toISOString();
          if (!force && modifiedAt < previous) return 'stale';
          if (!force && modifiedAt === previous && !existing.deleted && sameJson(existing.payload, payload) && sameJson(existing.variations, keptVariations)) return 'unchanged';
        }
        await client.query(`INSERT INTO ${t.products} (product_id, modified_at, payload, variations, deleted, updated_at) VALUES ($1, $2, $3, $4, false, now())
          ON CONFLICT (product_id) DO UPDATE SET modified_at = EXCLUDED.modified_at, payload = EXCLUDED.payload, variations = EXCLUDED.variations, deleted = false, updated_at = now(), bq_synced_at = NULL`,
          [productId, modifiedAt, JSON.stringify(payload), keptVariations ? JSON.stringify(keptVariations) : null]);
        return 'stored';
      });
    },

    async deleteProduct(productId: number): Promise<UpsertResult> {
      await init();
      const { rowCount } = await pool.query(`UPDATE ${t.products} SET deleted = true, updated_at = now(), bq_synced_at = NULL WHERE product_id = $1 AND NOT deleted`, [productId]);
      return rowCount ? 'stored' : 'unchanged';
    },

    upsertCustomer: (payload: Row, source: XShopSource, force = false) => customers.upsert(payload, source, force),
    deleteCustomer: (id: number) => customers.remove(id),
    upsertCoupon: (payload: Row, source: XShopSource, force = false) => coupons.upsert(payload, source, force),
    deleteCoupon: (id: number) => coupons.remove(id),
    loadCoupons: () => coupons.load(),
    /** Gift cards exist only in the history export (XShop has no gift-card API): kept as sent, keyed by card number. */
    async upsertGiftCard(payload: Row, source: XShopSource): Promise<UpsertResult> {
      const key = String(payload?.number ?? payload?.card_number ?? payload?.code ?? payload?.id ?? '').trim();
      if (!key) throw new Error('XShop gift card without a number');
      await init();
      const { rows: [existing] } = await pool.query(`SELECT payload FROM ${t.giftCards} WHERE card_key = $1`, [key]);
      if (existing && sameJson(existing.payload, payload)) return 'unchanged';
      await pool.query(`INSERT INTO ${t.giftCards} (card_key, payload, source, updated_at, bq_synced_at) VALUES ($1, $2, $3, now(), NULL)
        ON CONFLICT (card_key) DO UPDATE SET payload = EXCLUDED.payload, source = EXCLUDED.source, updated_at = now(), bq_synced_at = NULL`, [key, JSON.stringify(payload), source]);
      return 'stored';
    },

    /** Customers, products, coupons and gift cards changed since their last BigQuery write (deleted included). */
    async dirtyRecords(kind: RecordKind, limit = 500): Promise<{ id: string; payload: Row; variations: Row[] | null; deleted: boolean; modifiedAt: string; updatedAt: string }[]> {
      await init();
      const { table, id } = recordTables[kind];
      const { rows } = await pool.query(`SELECT ${id}::text AS id, payload, ${kind === 'products' ? 'variations' : 'NULL::jsonb AS variations'},
        ${kind === 'giftCards' ? 'false AS deleted, updated_at AS modified_at' : 'deleted, COALESCE(modified_at, updated_at) AS modified_at'}, updated_at::text AS updated_text
        FROM ${table} WHERE bq_synced_at IS NULL ORDER BY ${id} LIMIT $1`, [limit]);
      return rows.map(row => ({ id: row.id, payload: row.payload, variations: row.variations, deleted: row.deleted,
        modifiedAt: new Date(row.modified_at).toISOString(), updatedAt: String(row.updated_text) }));
    },
    async markRecordsSynced(kind: RecordKind, records: { id: string; updatedAt: string }[]) {
      if (!records.length) return;
      await init();
      const { table, id } = recordTables[kind];
      await pool.query(`UPDATE ${table} o SET bq_synced_at = now() FROM UNNEST($1::text[], $2::timestamptz[]) AS s(id, updated)
        WHERE o.${id}::text = s.id AND o.updated_at = s.updated`, [records.map(r => r.id), records.map(r => r.updatedAt)]);
    },

    async loadOrders(): Promise<StoredOrder[]> {
      await init();
      const { rows } = await pool.query(`SELECT order_id, payload, refund_details, refund_first_seen, source, received_at FROM ${t.orders} WHERE NOT deleted ORDER BY order_id`);
      return rows.map(row => ({ orderId: Number(row.order_id), payload: row.payload, refundDetails: row.refund_details, refundFirstSeen: row.refund_first_seen || {},
        source: row.source, receivedAt: new Date(row.received_at).toISOString() }));
    },
    async loadProducts(): Promise<{ payload: Row; variations: Row[] }[]> {
      await init();
      const { rows } = await pool.query(`SELECT payload, variations FROM ${t.products} WHERE NOT deleted ORDER BY product_id`);
      return rows.map(row => ({ payload: row.payload, variations: row.variations || [] }));
    },
    loadCustomers: () => customers.load(),

    /** Orders changed since they were last written to BigQuery (deleted ones included). `updatedAt` is exact (Postgres text). */
    async dirtyOrders(limit = 500): Promise<(StoredOrder & { deleted: boolean; modifiedAt: string; updatedAt: string })[]> {
      await init();
      const { rows } = await pool.query(`SELECT order_id, payload, refund_details, refund_first_seen, source, received_at, deleted, modified_at, updated_at::text AS updated_text
        FROM ${t.orders} WHERE bq_synced_at IS NULL ORDER BY order_id LIMIT $1`, [limit]);
      return rows.map(row => ({ orderId: Number(row.order_id), payload: row.payload, refundDetails: row.refund_details, refundFirstSeen: row.refund_first_seen || {},
        source: row.source, receivedAt: new Date(row.received_at).toISOString(), deleted: row.deleted,
        modifiedAt: new Date(row.modified_at).toISOString(), updatedAt: String(row.updated_text) }));
    },
    /** Marks written only if the order did not change again meanwhile. */
    async markSynced(orders: { orderId: number; updatedAt: string }[]) {
      if (!orders.length) return;
      await init();
      await pool.query(`UPDATE ${t.orders} o SET bq_synced_at = now() FROM UNNEST($1::bigint[], $2::timestamptz[]) AS s(id, updated)
        WHERE o.order_id = s.id AND o.updated_at = s.updated`, [orders.map(o => o.orderId), orders.map(o => o.updatedAt)]);
    },
    async markAllDirty() {
      await init();
      await pool.query([t.orders, t.products, t.customers, t.coupons, t.giftCards].map(table => `UPDATE ${table} SET bq_synced_at = NULL;`).join('\n'));
    },
    async counts() {
      await init();
      const { rows: [row] } = await pool.query(`SELECT COUNT(*) FILTER (WHERE NOT deleted) AS orders, COUNT(*) FILTER (WHERE bq_synced_at IS NULL) AS dirty,
        MAX(received_at) FILTER (WHERE source = 'webhook') AS last_webhook_order,
        (SELECT COUNT(*) FROM ${t.customers} WHERE NOT deleted) AS customers, (SELECT COUNT(*) FROM ${t.products} WHERE NOT deleted) AS products,
        (SELECT COUNT(*) FROM ${t.coupons} WHERE NOT deleted) AS coupons, (SELECT COUNT(*) FROM ${t.giftCards}) AS gift_cards FROM ${t.orders}`);
      return { orders: Number(row.orders), dirty: Number(row.dirty), lastWebhookOrder: row.last_webhook_order ? new Date(row.last_webhook_order).toISOString() : null,
        customers: Number(row.customers), products: Number(row.products), coupons: Number(row.coupons), giftCards: Number(row.gift_cards) };
    },
    async lastOrderReceived(): Promise<{ orderId: number; number: string; receivedAt: string; source: string } | null> {
      await init();
      const { rows: [row] } = await pool.query(`SELECT order_id, payload->>'number' AS number, received_at, source FROM ${t.orders}
        WHERE NOT deleted ORDER BY received_at DESC, order_id DESC LIMIT 1`);
      return row ? { orderId: Number(row.order_id), number: String(row.number ?? row.order_id), receivedAt: new Date(row.received_at).toISOString(), source: row.source } : null;
    },

    // --- Staff order notes (giveaway AUT/MOT details; read from the API, not in the order payload) ---
    async saveOrderNotes(orderId: number, notes: unknown[]): Promise<UpsertResult> {
      await init();
      const { rows: [existing] } = await pool.query(`SELECT notes FROM ${t.notes} WHERE order_id = $1`, [orderId]);
      if (existing && sameJson(existing.notes, notes)) {
        await pool.query(`UPDATE ${t.notes} SET fetched_at = now() WHERE order_id = $1`, [orderId]);
        return 'unchanged';
      }
      await pool.query(`INSERT INTO ${t.notes} (order_id, notes, fetched_at) VALUES ($1, $2, now())
        ON CONFLICT (order_id) DO UPDATE SET notes = EXCLUDED.notes, fetched_at = now()`, [orderId, JSON.stringify(notes)]);
      return 'stored';
    },
    async noteSnapshots() {
      await init();
      const {rows}=await pool.query<{order_id:string,notes:import('./xshopOrderNotes').XShopOrderNote[],fetched_at:Date}>(
        `SELECT order_id::text,notes,fetched_at FROM ${t.notes}`);
      return rows;
    },
    async pendingNoteOrders() {
      await init();
      const {rows}=await pool.query(`SELECT o.order_id,o.payload,o.refund_details FROM ${t.orders} o
        LEFT JOIN ${t.notes} n USING(order_id) WHERE NOT o.deleted AND (n.fetched_at IS NULL OR o.updated_at>n.fetched_at)`);
      return rows;
    },
    async loadOrderNotes(): Promise<Map<number, any[]>> {
      await init();
      const { rows } = await pool.query(`SELECT order_id, notes FROM ${t.notes}`);
      return new Map(rows.map(row => [Number(row.order_id), row.notes]));
    },

    // --- Webhook delivery log ---
    async logDelivery(entry: XShopDelivery): Promise<number> {
      await init();
      const { rows: [row] } = await pool.query(`INSERT INTO ${t.deliveries} (delivery_id, topic, resource_id, received_at, result, detail, payload, processed_at)
        VALUES ($1, $2, $3, $4, $5, $6, $7, CASE WHEN $5 = 'received' THEN NULL ELSE now() END) RETURNING id`,
        [entry.deliveryId, entry.topic, entry.resourceId, entry.receivedAt, entry.result, entry.detail ?? null, entry.payload === undefined ? null : JSON.stringify(entry.payload)]);
      return Number(row.id);
    },
    /** A delivery id already accepted (received, processed or ignored) — retries are logged as duplicates. */
    async deliverySeen(deliveryId: string): Promise<boolean> {
      await init();
      const { rowCount } = await pool.query(`SELECT 1 FROM ${t.deliveries} WHERE delivery_id = $1 AND result NOT IN ('rejected_signature', 'rejected_no_secret', 'rejected', 'duplicate') LIMIT 1`, [deliveryId]);
      return !!rowCount;
    },
    async finishDelivery(id: number, result: string, detail: string | null = null) {
      await init();
      // The payload (customer data included) is kept only until it has been processed.
      await pool.query(`UPDATE ${t.deliveries} SET result = $2, detail = $3, processed_at = now(), payload = CASE WHEN $2 = 'failed' THEN payload ELSE NULL END WHERE id = $1`, [id, result, detail]);
    },
    async unprocessedDeliveries(): Promise<{ id: number; topic: string; payload: Row; receivedAt: string }[]> {
      await init();
      const { rows } = await pool.query(`SELECT id, topic, payload, received_at FROM ${t.deliveries} WHERE result = 'received' AND payload IS NOT NULL ORDER BY id`);
      return rows.map(row => ({ id: Number(row.id), topic: row.topic, payload: row.payload, receivedAt: new Date(row.received_at).toISOString() }));
    },
    async deliveries(sinceIso: string) {
      await init();
      const { rows } = await pool.query(`SELECT delivery_id, topic, resource_id, received_at, processed_at, result, detail FROM ${t.deliveries}
        WHERE received_at >= $1 ORDER BY received_at DESC LIMIT 500`, [sinceIso]);
      return rows.map(row => ({ deliveryId: row.delivery_id, topic: row.topic, resourceId: row.resource_id, receivedAt: new Date(row.received_at).toISOString(),
        processedAt: row.processed_at ? new Date(row.processed_at).toISOString() : null, result: row.result, detail: row.detail }));
    },

    async deliveryCounts(sinceIso: string) {
      await init();
      const { rows: [row] } = await pool.query(`SELECT COUNT(*) AS total,
        COUNT(*) FILTER (WHERE result IN ('failed', 'rejected', 'rejected_signature', 'rejected_no_secret')) AS failed,
        MAX(received_at) FILTER (WHERE result NOT IN ('rejected', 'rejected_signature', 'rejected_no_secret')) AS last_accepted
        FROM ${t.deliveries} WHERE received_at >= $1`, [sinceIso]);
      return { total: Number(row.total), failed: Number(row.failed), lastAccepted: row.last_accepted ? new Date(row.last_accepted).toISOString() : null };
    },

    // --- Sync state ---
    async getState(key: string): Promise<string | null> {
      await init();
      const { rows: [row] } = await pool.query(`SELECT value FROM ${t.state} WHERE key = $1`, [key]);
      return row?.value ?? null;
    },
    async setState(key: string, value: string) {
      await init();
      await pool.query(`INSERT INTO ${t.state} (key, value, updated_at) VALUES ($1, $2, now()) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now()`, [key, value]);
    },
    async drop() {
      await pool.query(Object.values(t).map(name => `DROP TABLE IF EXISTS ${name};`).join('\n'));
      ready = null;
    },
  };
}

export type XShopStore = ReturnType<typeof createXShopStore>;
export const STORE_COMPLETE_KEY = 'store_complete_at'; // a full history is in the store (API full sync or history import)
export const BQ_SCHEMA_KEY = 'bq_schema'; // BigQuery layout the copy was last written to; a new layout rewrites everything
export const API_SYNCED_THROUGH_KEY = 'api_synced_through'; // incremental API refresh: orders modified after this
