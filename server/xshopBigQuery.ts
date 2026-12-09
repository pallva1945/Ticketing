import { createHmac } from 'node:crypto';
import type { MerchandisingData, MerchOrder, MerchPendingOrder } from '../src/types/merchandising';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { productFamily } from '../src/utils/merchandisingFamilies';
import { periodOf } from '../src/utils/corpVerticals';
import { isArenaOrder } from '../src/utils/merchandisingGameDay';
import { normalizeXShopPayment } from './xshopMapping';
import {
  MONEY_FIELDS, aggregateXShopMonthly, feedPeriods, orderContributions, pendingContributions, readHomeGameDates,
  writeXShopSalesMonthly, xshopChannel, type XShopContribution, type XShopMonthlyRow,
} from './xshopSalesMonthly';
import type { XShopStore } from './xshopStore';

/**
 * PII-free XShop tables in BigQuery, shared by the workspace and the published app (each writes the
 * orders it has; the version with the latest XShop modified date wins):
 * - `finance.xshop_orders`: one row per order (every status), latest version only;
 * - `finance.xshop_order_lines`: the order's lines as the books count them (product, shipping,
 *   gift-card, refunds dated by refund, pending), plus fee and coupon lines for information.
 * `finance.xshop_sales_monthly` is rebuilt from the lines. No names, emails, addresses or phones:
 * customers are a keyed hash of the email.
 */
type Row = Record<string, any>;
export const XSHOP_ORDERS_TABLE = 'ticketing-migration.finance.xshop_orders';
export const XSHOP_LINES_TABLE = 'ticketing-migration.finance.xshop_order_lines';
const CHUNK = 200;

const ORDERS_DDL = `CREATE TABLE IF NOT EXISTS \`${XSHOP_ORDERS_TABLE}\` (
  order_id STRING NOT NULL, order_number STRING, status STRING NOT NULL OPTIONS(description='XShop status (completed, processing, refunded, pending, on-hold, cancelled, failed…)'),
  financial_status STRING OPTIONS(description='paid / partially_refunded / refunded for orders counted as sales; NULL otherwise'),
  counted BOOL NOT NULL OPTIONS(description='Counted as a sale by the portal and the books'), pending_payment BOOL NOT NULL,
  created_rome DATETIME, modified_rome DATETIME, paid_rome DATETIME OPTIONS(description='Europe/Rome; the books use the paid date (created when missing)'),
  modified_at TIMESTAMP NOT NULL OPTIONS(description='XShop date_modified (UTC); the latest version wins'),
  channel STRING NOT NULL OPTIONS(description='online / POS / imported'), created_via STRING, payment_method STRING, payment_method_title STRING, currency STRING,
  total NUMERIC OPTIONS(description='Order total incl. VAT before refunds'), total_tax NUMERIC, discount_total NUMERIC, discount_tax NUMERIC,
  shipping_net NUMERIC, shipping_vat NUMERIC, fees_net NUMERIC, refunded NUMERIC OPTIONS(description='Refunded incl. VAT (all refunds)'),
  net_after_refunds NUMERIC OPTIONS(description='Ex VAT after refunds, products + shipping + fees (counted orders)'),
  gift_card_paid NUMERIC OPTIONS(description='Paid with gift cards incl. VAT; NULL when XShop does not report the amount'),
  gameday BOOL OPTIONS(description='Till (POS) sale on a home game date (Rome) when written'),
  item_count INT64, customer_hash STRING OPTIONS(description='Keyed hash of the lower-case billing email (no personal data)'),
  source STRING OPTIONS(description='webhook / import / api'), written_at TIMESTAMP NOT NULL
) PARTITION BY TIMESTAMP_TRUNC(modified_at, MONTH)
OPTIONS(description='XShop orders (one row per order, latest version), written by the PV portal; no customer data')`;

const LINES_DDL = `CREATE TABLE IF NOT EXISTS \`${XSHOP_LINES_TABLE}\` (
  order_id STRING NOT NULL, seq INT64 NOT NULL OPTIONS(description='Order of the line within the order'),
  line_type STRING NOT NULL OPTIONS(description='product / unsplit / shipping / gift_card / refund / pending / fee / coupon'),
  kind STRING NOT NULL OPTIONS(description='Feed row it adds to: product / unsplit / shipping / gift; info = fee and coupon lines (not in the feed)'),
  line_index INT64 OPTIONS(description='Index of the order line item'),
  period DATE NOT NULL OPTIONS(description='Rome month: order paid month; refund month for refunds; creation month for pending'),
  event_at TIMESTAMP NOT NULL, event_rome DATETIME NOT NULL, channel STRING NOT NULL,
  product_id STRING, sku STRING, product_name STRING, product_family STRING, coupon_code STRING,
  units INT64 NOT NULL, gift_card_unknown_orders INT64 NOT NULL, pending BOOL NOT NULL,
  net_revenue NUMERIC OPTIONS(description='Ex VAT net of refunds, order month (product / unsplit rows)'), vat NUMERIC, shipping_net NUMERIC,
  sales_net NUMERIC OPTIONS(description='Before refunds, after discounts'), sales_vat NUMERIC, discount_net NUMERIC, discount_vat NUMERIC,
  refunds_net NUMERIC OPTIONS(description='Refund ex VAT, month of the refund'), refunds_vat NUMERIC, gift_card_paid NUMERIC, pending_net NUMERIC, pending_vat NUMERIC,
  modified_at TIMESTAMP NOT NULL, written_at TIMESTAMP NOT NULL
) PARTITION BY period CLUSTER BY order_id
OPTIONS(description='XShop order lines as the books count them, written by the PV portal; no customer data')`;

const LINE_MONEY = MONEY_FIELDS.filter(field => field !== 'gameday_tagged_net');
const ORDER_MONEY = ['total', 'total_tax', 'discount_total', 'discount_tax', 'shipping_net', 'shipping_vat', 'fees_net', 'refunded', 'net_after_refunds', 'gift_card_paid'];
const num = (value: unknown) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const fixed = (value: number | null | undefined) => value === null || value === undefined ? '' : (Math.round(value * 100) / 100).toFixed(2);
const gmt = (value: unknown) => typeof value === 'string' && value ? new Date(value.endsWith('Z') ? value : `${value}Z`).toISOString() : '';

export function customerHash(email: unknown): string {
  const value = String(email || '').trim().toLowerCase();
  const key = process.env.SESSION_SECRET;
  if (!value || !key) return '';
  return createHmac('sha256', key).update(`xshop-customer:${value}`).digest('hex').slice(0, 32);
}

export interface XShopBigQueryOrder {
  order: Row; lines: Row[];
}

/** One order's BigQuery rows. `mapped`/`pending` are the portal's own reading of the order (or null). */
export function bigQueryRows(payload: Row, source: string, modifiedAt: string, mapped: MerchOrder | null, pending: MerchPendingOrder | null,
  homeGameDates: ReadonlySet<string>, catalogue: (productId: string) => { family: string; title: string }): XShopBigQueryOrder {
  const contributions: XShopContribution[] = mapped ? orderContributions(mapped) : pending ? pendingContributions(pending) : [];
  const channel = xshopChannel({ sourceName: String(payload.created_via || 'woocommerce') });
  const period = mapped ? periodOf(mapped.processedAt) : null;
  const lines: Row[] = contributions.map(c => ({
    ...c, product_family: c.kind === 'product' ? c.product_family ?? catalogue(c.product_id).family : '',
    name: c.name || (c.kind === 'product' ? catalogue(c.product_id).title : ''), coupon_code: '',
  }));
  if (mapped && period) {
    // Information only (not in the feed): fees and the coupons behind the discounts.
    for (const fee of payload.fee_lines || []) {
      lines.push({ seq: lines.length, kind: 'info', line_type: 'fee', line_index: null, period, event_at: mapped.processedAt, channel,
        product_id: '', sku: '', name: String(fee.name || ''), product_family: '', coupon_code: '', units: 0, gift_card_unknown_orders: 0, pending: false,
        sales_net: num(fee.total), sales_vat: num(fee.total_tax) });
    }
    for (const coupon of payload.coupon_lines || []) {
      lines.push({ seq: lines.length, kind: 'info', line_type: 'coupon', line_index: null, period, event_at: mapped.processedAt, channel,
        product_id: '', sku: '', name: '', product_family: '', coupon_code: String(coupon.code || ''), units: 0, gift_card_unknown_orders: 0, pending: false,
        discount_net: num(coupon.discount), discount_vat: num(coupon.discount_tax) });
    }
  }
  const refunded = (payload.refunds || []).reduce((sum: number, refund: Row) => sum + Math.abs(num(refund.total)), 0);
  return {
    order: {
      order_id: String(payload.id), order_number: String(payload.number ?? payload.id), status: String(payload.status || ''),
      financial_status: mapped?.financialStatus ?? '', counted: !!mapped, pending_payment: !!pending,
      created: gmt(payload.date_created_gmt), modified: gmt(payload.date_modified_gmt), paid: gmt(payload.date_paid_gmt), modified_at: modifiedAt,
      channel, created_via: String(payload.created_via || ''), payment_method: normalizeXShopPayment(String(payload.payment_method || payload.payment_method_title || '')),
      payment_method_title: String(payload.payment_method_title || ''), currency: String(payload.currency || ''),
      total: fixed(num(payload.total)), total_tax: fixed(num(payload.total_tax)), discount_total: fixed(num(payload.discount_total)), discount_tax: fixed(num(payload.discount_tax)),
      shipping_net: fixed(mapped?.accounting?.shippingNet ?? num(payload.shipping_total)), shipping_vat: fixed(mapped?.accounting?.shippingVat ?? num(payload.shipping_tax)),
      fees_net: fixed((payload.fee_lines || []).reduce((sum: number, fee: Row) => sum + num(fee.total), 0)), refunded: fixed(refunded),
      net_after_refunds: mapped ? fixed(mapped.totalPrice - mapped.totalTax) : '',
      gift_card_paid: mapped?.accounting ? fixed(mapped.accounting.giftCardPaid) : '',
      gameday: !!mapped && isArenaOrder(mapped, homeGameDates), item_count: mapped?.itemCount ?? 0,
      customer_hash: customerHash(payload.billing?.email), source,
    },
    lines: lines.map(line => ({
      order_id: String(payload.id), seq: line.seq, line_type: line.line_type, kind: line.kind, line_index: line.line_index ?? -1,
      period: line.period, event_at: new Date(line.event_at).toISOString(), channel: line.channel, product_id: line.product_id, sku: line.sku,
      product_name: line.name, product_family: line.product_family, coupon_code: line.coupon_code, units: Math.round(line.units),
      gift_card_unknown_orders: line.gift_card_unknown_orders, pending: !!line.pending, modified_at: modifiedAt,
      ...Object.fromEntries(LINE_MONEY.map(field => [field, fixed(line[field] || 0)])),
    })),
  };
}

let tablesReady: Promise<unknown> | null = null;
function ensureTables() {
  const bq = getBigQueryClient();
  return tablesReady ??= Promise.all([bq.query({ query: ORDERS_DDL, location: 'EU' }), bq.query({ query: LINES_DDL, location: 'EU' })])
    .catch(error => { tablesReady = null; throw error; });
}

const ORDER_TYPES: Record<string, string> = {
  order_id: 'STRING', order_number: 'STRING', status: 'STRING', financial_status: 'STRING', counted: 'BOOL', pending_payment: 'BOOL',
  created: 'STRING', modified: 'STRING', paid: 'STRING', modified_at: 'STRING', channel: 'STRING', created_via: 'STRING', payment_method: 'STRING',
  payment_method_title: 'STRING', currency: 'STRING', gameday: 'BOOL', item_count: 'INT64', customer_hash: 'STRING', source: 'STRING',
  ...Object.fromEntries(ORDER_MONEY.map(name => [name, 'STRING'])),
};
const LINE_TYPES: Record<string, string> = {
  order_id: 'STRING', seq: 'INT64', line_type: 'STRING', kind: 'STRING', line_index: 'INT64', period: 'STRING', event_at: 'STRING', channel: 'STRING',
  product_id: 'STRING', sku: 'STRING', product_name: 'STRING', product_family: 'STRING', coupon_code: 'STRING', units: 'INT64',
  gift_card_unknown_orders: 'INT64', pending: 'BOOL', modified_at: 'STRING', ...Object.fromEntries(LINE_MONEY.map(name => [name, 'STRING'])),
};
const rome = (column: string) => `DATETIME(TIMESTAMP(NULLIF(${column}, '')), 'Europe/Rome')`;
const numeric = (column: string) => `CAST(NULLIF(${column}, '') AS NUMERIC)`;

/**
 * Replaces the rows of these orders in one transaction, only where our version is at least as new
 * as the one in BigQuery (the other environment may have written a newer one). Deleted orders lose
 * their rows. Returns the order ids that were written or deleted.
 */
export async function writeXShopOrders(batch: { orderId: string; modifiedAt: string; deleted: boolean; rows: XShopBigQueryOrder | null }[]) {
  if (!batch.length) return;
  await ensureTables();
  const bq = getBigQueryClient();
  const winners = `(SELECT i.id FROM UNNEST(@incoming) i LEFT JOIN \`${XSHOP_ORDERS_TABLE}\` o ON o.order_id = i.id
    WHERE o.order_id IS NULL OR o.modified_at <= TIMESTAMP(i.modified_at))`;
  const query = `BEGIN TRANSACTION;
CREATE TEMP TABLE winners AS ${winners};
DELETE FROM \`${XSHOP_ORDERS_TABLE}\` WHERE order_id IN (SELECT id FROM winners);
DELETE FROM \`${XSHOP_LINES_TABLE}\` WHERE order_id IN (SELECT id FROM winners);
INSERT INTO \`${XSHOP_ORDERS_TABLE}\` (order_id, order_number, status, financial_status, counted, pending_payment, created_rome, modified_rome, paid_rome,
  modified_at, channel, created_via, payment_method, payment_method_title, currency, ${ORDER_MONEY.join(', ')}, gameday, item_count, customer_hash, source, written_at)
SELECT r.order_id, r.order_number, r.status, NULLIF(r.financial_status, ''), r.counted, r.pending_payment, ${rome('r.created')}, ${rome('r.modified')}, ${rome('r.paid')},
  TIMESTAMP(r.modified_at), r.channel, r.created_via, r.payment_method, r.payment_method_title, r.currency, ${ORDER_MONEY.map(name => numeric(`r.${name}`)).join(', ')},
  r.gameday, r.item_count, NULLIF(r.customer_hash, ''), r.source, CURRENT_TIMESTAMP()
FROM UNNEST(@orders) r WHERE r.order_id IN (SELECT id FROM winners);
INSERT INTO \`${XSHOP_LINES_TABLE}\` (order_id, seq, line_type, kind, line_index, period, event_at, event_rome, channel, product_id, sku, product_name, product_family,
  coupon_code, units, gift_card_unknown_orders, pending, ${LINE_MONEY.join(', ')}, modified_at, written_at)
SELECT l.order_id, l.seq, l.line_type, l.kind, NULLIF(l.line_index, -1), DATE(l.period), TIMESTAMP(l.event_at), ${rome('l.event_at')}, l.channel, l.product_id, l.sku,
  l.product_name, NULLIF(l.product_family, ''), NULLIF(l.coupon_code, ''), l.units, l.gift_card_unknown_orders, l.pending, ${LINE_MONEY.map(name => numeric(`l.${name}`)).join(', ')},
  TIMESTAMP(l.modified_at), CURRENT_TIMESTAMP()
FROM UNNEST(@lines) l WHERE l.order_id IN (SELECT id FROM winners);
COMMIT TRANSACTION;`;
  const orders = batch.flatMap(item => item.rows ? [item.rows.order] : []);
  const lines = batch.flatMap(item => item.rows ? item.rows.lines : []);
  for (let attempt = 0; ; attempt++) {
    try {
      await bq.query({
        query, location: 'EU',
        params: { incoming: batch.map(item => ({ id: item.orderId, modified_at: item.modifiedAt })), orders, lines },
        types: { incoming: [{ id: 'STRING', modified_at: 'STRING' }], orders: [ORDER_TYPES], lines: [LINE_TYPES] },
      });
      return;
    } catch (error) {
      // The other environment may be writing the same tables: retry concurrent-update aborts.
      if (attempt >= 4 || !/concurrent update|serialize access|aborted/i.test(error instanceof Error ? error.message : '')) throw error;
      await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1) + Math.random() * 1000));
    }
  }
}

/** The books feed rebuilt from `finance.xshop_order_lines` (same rows and columns as before). */
export async function feedFromOrderLines(now = new Date(), homeGameDates?: ReadonlySet<string>): Promise<{ periods: string[]; rows: XShopMonthlyRow[] }> {
  await ensureTables();
  const periods = feedPeriods(now);
  const [lines] = await getBigQueryClient().query({
    location: 'EU',
    query: `SELECT order_id, seq, pending, kind, line_type, line_index, CAST(period AS STRING) AS period, FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', event_at) AS event_at,
      channel, product_id, sku, product_name, product_family, units, gift_card_unknown_orders, ${LINE_MONEY.map(name => `CAST(${name} AS FLOAT64) AS ${name}`).join(', ')}
      FROM \`${XSHOP_LINES_TABLE}\` WHERE kind != 'info' AND period IN UNNEST(ARRAY(SELECT DATE(p) FROM UNNEST(@periods) p))
      ORDER BY pending, SAFE_CAST(order_id AS INT64), order_id, seq`,
    params: { periods }, types: { periods: ['STRING'] },
  });
  const contributions: XShopContribution[] = lines.map((line: Row) => ({
    ...line, name: line.product_name ?? '', product_id: line.product_id ?? '', sku: line.sku ?? '', order_day: null,
    product_family: line.kind === 'product' ? line.product_family ?? 'Unclassified' : undefined,
  }) as XShopContribution);
  const rows = aggregateXShopMonthly(contributions, new Set(periods), homeGameDates ?? await readHomeGameDates(),
    () => ({ family: 'Unclassified', title: '' }));
  return { periods, rows };
}

/**
 * After each committed snapshot: orders changed since their last write go to BigQuery, then the
 * books feed is rebuilt from the lines. Failures are logged; the orders stay pending for next time.
 */
export async function syncXShopBigQuery(store: XShopStore, snapshot: MerchandisingData): Promise<void> {
  try {
    const homeGameDates = await readHomeGameDates();
    const mapped = new Map(snapshot.orders.map(order => [order.id, order]));
    const pending = new Map((snapshot.pendingPayment ?? []).map(order => [order.id, order]));
    const products = new Map(snapshot.products.map(product => [product.id, product]));
    const catalogue = (id: string) => ({ family: productFamily(products.get(id)), title: products.get(id)?.title ?? '' });
    let written = 0;
    for (;;) {
      const dirty = await store.dirtyOrders(CHUNK);
      if (!dirty.length) break;
      await writeXShopOrders(dirty.map(order => ({
        orderId: String(order.orderId), deleted: order.deleted,
        modifiedAt: order.deleted ? new Date().toISOString() : order.modifiedAt,
        rows: order.deleted ? null : bigQueryRows(order.payload, order.source, order.modifiedAt, mapped.get(String(order.orderId)) ?? null,
          pending.get(String(order.orderId)) ?? null, homeGameDates, catalogue),
      })));
      await store.markSynced(dirty);
      written += dirty.length;
      if (dirty.length < CHUNK) break;
    }
    const { periods, rows } = await feedFromOrderLines(new Date(), homeGameDates);
    await writeXShopSalesMonthly(periods, rows);
    console.log(`XShop BigQuery: ${written} orders written; monthly feed rebuilt from the order lines (${rows.length} rows, ${periods[0]} to ${periods.at(-1)})`);
  } catch (error) {
    console.error('XShop BigQuery tables could not be written:', error instanceof Error ? error.message.slice(0, 300) : 'unknown error');
  }
}

/** Data status: totals by month from our tables next to the feed. */
export async function monthlyControl(): Promise<{ period: string; orders: number; linesNet: number; feedNet: number; linesShipping: number; feedShipping: number; linesRefunds: number; feedRefunds: number }[]> {
  await ensureTables();
  const [rows] = await getBigQueryClient().query({
    location: 'EU',
    query: `WITH l AS (
        SELECT period, COUNT(DISTINCT IF(line_type IN ('product', 'unsplit') AND net_revenue IS NOT NULL, order_id, NULL)) AS orders,
          SUM(IF(kind != 'info', net_revenue, 0)) AS net, SUM(IF(kind != 'info', shipping_net, 0)) AS shipping, SUM(IF(kind != 'info', refunds_net, 0)) AS refunds
        FROM \`${XSHOP_LINES_TABLE}\` WHERE period >= DATE '2026-07-01' GROUP BY period),
      f AS (SELECT period, SUM(net_revenue) AS net, SUM(shipping_net) AS shipping, SUM(refunds_net) AS refunds
        FROM \`ticketing-migration.finance.xshop_sales_monthly\` GROUP BY period)
      SELECT CAST(COALESCE(l.period, f.period) AS STRING) AS period, IFNULL(l.orders, 0) AS orders,
        CAST(IFNULL(l.net, 0) AS FLOAT64) AS linesNet, CAST(IFNULL(f.net, 0) AS FLOAT64) AS feedNet,
        CAST(IFNULL(l.shipping, 0) AS FLOAT64) AS linesShipping, CAST(IFNULL(f.shipping, 0) AS FLOAT64) AS feedShipping,
        CAST(IFNULL(l.refunds, 0) AS FLOAT64) AS linesRefunds, CAST(IFNULL(f.refunds, 0) AS FLOAT64) AS feedRefunds
      FROM l FULL JOIN f ON l.period = f.period WHERE COALESCE(l.period, f.period) <= CURRENT_DATE('Europe/Rome') ORDER BY period`,
  });
  return rows.map((row: Row) => ({ ...row, orders: Number(row.orders) }) as Awaited<ReturnType<typeof monthlyControl>>[number]);
}
