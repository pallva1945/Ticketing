import {runContext} from './xshopRun';
import { createHmac } from 'node:crypto';
import type { MerchandisingData, MerchOrder, MerchPendingOrder } from '../src/types/merchandising';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { markSharedSync } from './xshopShared';
import { productFamily } from '../src/utils/merchandisingFamilies';
import { periodOf } from '../src/utils/corpVerticals';
import { isArenaOrder } from '../src/utils/merchandisingGameDay';
import { refundsFor } from './xshopSync';
import { isPendingPaymentOrder, isRecognizedOrder, mapPendingOrder, mapXShopOrder, mapXShopProduct, normalizeXShopPayment } from './xshopMapping';
import {
  aggregateXShopMonthly, feedPeriods, orderContributions, pendingContributions, readHomeGameDates,
  writeXShopSalesMonthly, xshopChannel, type XShopContribution, type XShopMonthlyRow,
} from './xshopSalesMonthly';
import { BQ_SCHEMA_KEY, type RecordKind, type XShopStore } from './xshopStore';
import {
  BQ_SCHEMA_VERSION, COUPON_COLS, CUSTOMER_COLS, FINANCE_LINE_VIEW_COLUMNS, FINANCE_ORDER_VIEW_COLUMNS, GIFT_CARD_RECORD_COLS, LINE_COLS, LINE_MONEY,
  ORDER_COLS, PRODUCT_COLS, TABLES, FB_TABLES, createTableSql, paramTypes, selectExprs, selectSql, toParam, type Col,
} from './xshopBigQuerySchema';

/**
 * XShop in BigQuery. Club dataset `ticketing_migration` (all data, customers included):
 * `xshop_orders` (one row per order, latest version), `xshop_order_lines` (lines as the books count
 * them, plus fee/coupon info lines), `xshop_customers` (accounts + guests, with totals),
 * `xshop_products`, `xshop_coupons`, `xshop_gift_card_records` (export) and the view
 * `xshop_gift_cards`. `finance.xshop_orders` / `finance.xshop_order_lines` are views over the club
 * tables without personal data; `finance.xshop_sales_monthly` is rebuilt from the lines.
 * The workspace and the published app share these tables: the latest XShop modified date wins.
 * Login tokens and card/payment secrets are removed before anything leaves Postgres.
 */
type Row = Record<string, any>;
export const XSHOP_ORDERS_TABLE = TABLES.orders;
export const XSHOP_LINES_TABLE = TABLES.lines;
const CHUNK = 100;

const num = (value: unknown) => { const n = Number(value); return Number.isFinite(n) ? n : 0; };
const fixed = (value: number | null | undefined) => value === null || value === undefined ? '' : (Math.round(value * 100) / 100).toFixed(2);
const money = (value: unknown) => value === null || value === undefined || value === '' || !Number.isFinite(Number(value)) ? '' : fixed(Number(value));
const gmt = (value: unknown) => {
  if (typeof value !== 'string' || !value) return '';
  const date = new Date(value.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(value) ? value : `${value}Z`);
  return Number.isFinite(date.getTime()) ? date.toISOString() : '';
};
const metaValue = (row: Row, key: string) => {
  const value = (Array.isArray(row?.meta_data) ? row.meta_data : []).find((m: Row) => m?.key === key)?.value;
  return value === undefined || value === null ? '' : typeof value === 'object' ? JSON.stringify(value) : String(value);
};
const names = (list: unknown) => Array.isArray(list) ? list.map((item: Row) => item?.name).filter(Boolean).join(', ') : '';

/** Secrets never leave Postgres: login tokens, passwords, card aliases/contracts, payment links and order keys. */
const SECRET_META = /token|claims|password|passwd|secret|_xpay_alias|_xpay_num_contratto|_xpay_scadenza_pan|payment_redirect_data|session_key/i;
const SECRET_FIELDS = new Set(['order_key', 'cart_hash', 'payment_url', '_links', 'password']);
export function redactXShop<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.filter(item => !(item && typeof item === 'object' && typeof (item as Row).key === 'string' && SECRET_META.test((item as Row).key)))
      .map(item => redactXShop(item)) as T;
  }
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value as Row).filter(([key]) => !SECRET_FIELDS.has(key) && !SECRET_META.test(key))
      .map(([key, item]) => [key, redactXShop(item)])) as T;
  }
  return value;
}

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
export function bigQueryRows(rawPayload: Row, source: string, modifiedAt: string, mapped: MerchOrder | null, pending: MerchPendingOrder | null,
  homeGameDates: ReadonlySet<string>, catalogue: (productId: string) => { family: string; title: string }, refunds: Row[] = []): XShopBigQueryOrder {
  const payload = redactXShop(rawPayload);
  const items: Row[] = Array.isArray(payload.line_items) ? payload.line_items : [];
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
  const billing: Row = payload.billing || {}, shipping: Row = payload.shipping || {};
  const created = gmt(payload.date_created_gmt), paid = gmt(payload.date_paid_gmt), modified = gmt(payload.date_modified_gmt);
  return {
    order: {
      order_id: String(payload.id), order_number: String(payload.number ?? payload.id), status: String(payload.status || ''),
      financial_status: mapped?.financialStatus ?? '', counted: !!mapped, pending_payment: !!pending,
      created_at: created, created_rome: created, modified_rome: modified, paid_at: paid, paid_rome: paid, completed_at: gmt(payload.date_completed_gmt),
      modified_at: modifiedAt, channel, created_via: String(payload.created_via || ''),
      payment_method: normalizeXShopPayment(String(payload.payment_method || payload.payment_method_title || '')),
      payment_method_id: payload.payment_method, payment_method_title: payload.payment_method_title, transaction_id: payload.transaction_id,
      currency: payload.currency, prices_include_tax: payload.prices_include_tax,
      total: money(payload.total), total_tax: money(payload.total_tax), cart_tax: money(payload.cart_tax),
      discount_total: money(payload.discount_total), discount_tax: money(payload.discount_tax),
      shipping_net: fixed(mapped?.accounting?.shippingNet ?? num(payload.shipping_total)), shipping_vat: fixed(mapped?.accounting?.shippingVat ?? num(payload.shipping_tax)),
      fees_net: fixed((payload.fee_lines || []).reduce((sum: number, fee: Row) => sum + num(fee.total), 0)), refunded: fixed(refunded),
      net_after_refunds: mapped ? fixed(mapped.totalPrice - mapped.totalTax) : '',
      gift_card_paid: mapped?.accounting ? fixed(mapped.accounting.giftCardPaid) : '',
      gameday: !!mapped && isArenaOrder(mapped, homeGameDates), item_count: mapped?.itemCount ?? items.reduce((sum, item) => sum + num(item.quantity), 0),
      customer_id: payload.customer_id ?? '', customer_email: String(billing.email || '').trim(), customer_first_name: billing.first_name,
      customer_last_name: billing.last_name, customer_phone: billing.phone, customer_company: billing.company,
      billing_vat_number: metaValue(payload, '_billing_vat_number') || billing.vat_number || '',
      billing_city: billing.city, billing_postcode: billing.postcode, billing_country: billing.country, shipping_city: shipping.city, shipping_country: shipping.country,
      billing, shipping, customer_note: payload.customer_note, customer_ip_address: payload.customer_ip_address, customer_user_agent: payload.customer_user_agent,
      coupon_codes: (payload.coupon_lines || []).map((line: Row) => line.code).filter(Boolean).join(', '),
      loyalty_points: money(metaValue(payload, '_ypts_points')), loyalty_status: metaValue(payload, '_ypts_status'),
      pos_register: metaValue(payload, '_xpos_register'), pos_cashier: metaValue(payload, '_xpos_cashier'), pos_session: metaValue(payload, '_xpos_session'),
      fan_membership: metaValue(payload, '_xpos_fan_membership'), fan_season: metaValue(payload, '_xpos_fan_season'), fan_season_level: metaValue(payload, '_xpos_fan_season_level'),
      tracking_carrier: metaValue(payload, '_dsgn_track_carrier'), tracking_number: metaValue(payload, '_dsgn_track_number'), tracking_url: metaValue(payload, '_dsgn_track_url'),
      fiscal_document_number: metaValue(payload, '_xfisc_document_number'), fiscal_document_date: metaValue(payload, '_xfisc_document_date'), fiscal_status: metaValue(payload, '_xfisc_status'),
      imported_order_number: metaValue(payload, '_shopify_order_number'), attribution_source: metaValue(payload, '_wc_order_attribution_source_type'),
      meta_data: payload.meta_data ?? [], line_items: items, shipping_lines: payload.shipping_lines ?? [], fee_lines: payload.fee_lines ?? [],
      coupon_lines: payload.coupon_lines ?? [], tax_lines: payload.tax_lines ?? [], refunds: refunds.length ? redactXShop(refunds) : payload.refunds ?? [],
      payload, customer_hash: customerHash(billing.email), source,
    },
    lines: lines.map(line => {
      const item = line.line_index !== null && line.line_index !== undefined ? items[line.line_index] : null;
      return {
        order_id: String(payload.id), seq: line.seq, line_type: line.line_type, kind: line.kind, line_index: line.line_index ?? '',
        period: line.period, event_at: new Date(line.event_at).toISOString(), event_rome: new Date(line.event_at).toISOString(), channel: line.channel,
        product_id: line.product_id, variation_id: item?.variation_id ? String(item.variation_id) : '', sku: line.sku, product_name: line.name,
        product_family: line.product_family, coupon_code: line.coupon_code, units: Math.round(line.units),
        gift_card_unknown_orders: line.gift_card_unknown_orders, pending: !!line.pending, line_meta: item && line.kind !== 'info' ? item.meta_data ?? [] : null,
        modified_at: modifiedAt, ...Object.fromEntries(LINE_MONEY.map(field => [field, fixed(line[field] || 0)])),
      };
    }),
  };
}

export function customerRow(raw: Row, deleted: boolean, modifiedAt: string, source = 'api'): Row {
  const row = redactXShop(raw);
  const billing: Row = row.billing || {}, shipping: Row = row.shipping || {};
  const lastActive = Number(metaValue(row, 'wc_last_active'));
  return {
    customer_key: `id:${row.id}`, customer_type: 'registered', customer_id: row.id, email: String(row.email || '').trim(), first_name: row.first_name,
    last_name: row.last_name, username: row.username, role: row.role, phone: billing.phone || metaValue(row, 'telefono'), company: billing.company || metaValue(row, 'ragione_sociale'),
    vat_number: metaValue(row, 'billing_vat_number') || metaValue(row, 'piva'), birthdate: metaValue(row, 'xshop_sso_birthdate'),
    billing_address_1: billing.address_1, billing_address_2: billing.address_2, billing_city: billing.city, billing_postcode: billing.postcode, billing_state: billing.state,
    billing_country: billing.country, shipping_address_1: shipping.address_1, shipping_city: shipping.city, shipping_postcode: shipping.postcode, shipping_country: shipping.country,
    billing, shipping, registered_at: gmt(row.date_created_gmt), is_paying_customer: row.is_paying_customer,
    last_active_at: lastActive > 0 ? new Date(lastActive * 1000).toISOString() : '',
    consent_privacy: metaValue(row, 'xshop_sso_consenso_data_privacy'), consent_privacy_read: metaValue(row, 'xshop_sso_consenso_privacy_letta'),
    consent_terms: metaValue(row, 'xshop_sso_consenso_cond_generali'), consent_marketing: metaValue(row, 'xshop_sso_consenso_comunicazione'),
    consent_profiling: metaValue(row, 'xshop_sso_consenso_profilazione'), consent_third_parties: metaValue(row, 'xshop_sso_consenso_cessione_terzi'),
    email_verified: metaValue(row, 'xshop_sso_email_verified'), fan_levels: metaValue(row, 'xpos_fan_levels'),
    deleted, modified_at: modifiedAt, meta_data: row.meta_data ?? [], payload: row, source,
  };
}

export function productRow(raw: Row, variationRows: Row[] | null, deleted: boolean, modifiedAt: string): Row {
  const row = redactXShop(raw);
  const variations = redactXShop(variationRows ?? []);
  return {
    product_id: String(row.id), name: row.name, slug: row.slug, permalink: row.permalink, type: row.type, status: row.status,
    product_family: productFamily(mapXShopProduct(raw, variationRows ?? [])), sku: row.sku, price: money(row.price), regular_price: money(row.regular_price),
    sale_price: money(row.sale_price), on_sale: row.on_sale, sale_from: gmt(row.date_on_sale_from_gmt), sale_to: gmt(row.date_on_sale_to_gmt),
    total_sales: row.total_sales, featured: row.featured, catalog_visibility: row.catalog_visibility, virtual: row.virtual, downloadable: row.downloadable,
    tax_status: row.tax_status, tax_class: row.tax_class, manage_stock: row.manage_stock === true || row.manage_stock === false ? row.manage_stock : '',
    stock_quantity: row.stock_quantity, stock_status: row.stock_status, backorders: row.backorders,
    category_names: names(row.categories), tag_names: names(row.tags), categories: row.categories ?? [], tags: row.tags ?? [], images: row.images ?? [],
    attributes: row.attributes ?? [], default_attributes: row.default_attributes ?? [], variation_count: Array.isArray(row.variations) ? row.variations.length : variations.length,
    variations, description: row.description, short_description: row.short_description, weight: row.weight, dimensions: row.dimensions ?? null,
    parent_id: row.parent_id ? String(row.parent_id) : '', created_at: gmt(row.date_created_gmt), modified_at: modifiedAt, deleted,
    meta_data: row.meta_data ?? [], payload: row,
  };
}

export function couponRow(raw: Row, deleted: boolean, modifiedAt: string, source = 'api'): Row {
  const row = redactXShop(raw);
  return {
    coupon_id: String(row.id), code: row.code, discount_type: row.discount_type, amount: money(row.amount), description: row.description,
    created_at: gmt(row.date_created_gmt), expires_at: gmt(row.date_expires_gmt), usage_count: row.usage_count, usage_limit: row.usage_limit,
    usage_limit_per_user: row.usage_limit_per_user, limit_usage_to_x_items: row.limit_usage_to_x_items, individual_use: row.individual_use,
    free_shipping: row.free_shipping, exclude_sale_items: row.exclude_sale_items, minimum_amount: money(row.minimum_amount), maximum_amount: money(row.maximum_amount),
    product_ids: row.product_ids ?? [], excluded_product_ids: row.excluded_product_ids ?? [], product_categories: row.product_categories ?? [],
    excluded_product_categories: row.excluded_product_categories ?? [], email_restrictions: row.email_restrictions ?? [], used_by: row.used_by ?? [],
    modified_at: modifiedAt, deleted, meta_data: row.meta_data ?? [], payload: row, source,
  };
}

export function giftCardRow(key: string, raw: Row, modifiedAt: string): Row {
  const row = redactXShop(raw);
  const active = row.active ?? row.is_active;
  return {
    card_key: key, card_number: String(row.number ?? row.card_number ?? row.code ?? ''), initial_amount: money(row.initial_amount ?? row.amount ?? row.original_amount),
    balance: money(row.balance ?? row.remaining_balance), active: active === undefined || active === null ? '' : active === true || active === 1 || active === '1' || active === 'yes',
    created_at: gmt(row.create_date ?? row.date_created_gmt ?? row.date_created), expires_at: gmt(row.expiration_date ?? row.date_expires_gmt ?? row.expires_at),
    recipient_email: row.recipient_email ?? row.email ?? '', order_id: row.order_id ? String(row.order_id) : '', payload: row, modified_at: modifiedAt,
  };
}

// ---------- Tables and views ----------
const VIEW_GIFT_CARDS = `CREATE OR REPLACE VIEW \`${TABLES.giftCards}\`
OPTIONS(description='XShop gift cards: issued (gift-card products sold), redeemed (paid with a gift card) and exported cards with their balance') AS
SELECT 'issued' AS event, CAST(NULL AS STRING) AS card_number, l.order_id, o.order_number, l.event_at, l.event_rome,
  l.sales_net + l.sales_vat AS amount, CAST(NULL AS NUMERIC) AS balance, o.customer_id, o.customer_email, l.product_name, l.line_meta
FROM \`${TABLES.lines}\` l JOIN \`${TABLES.orders}\` o USING (order_id)
WHERE l.line_type = 'product' AND REGEXP_CONTAINS(LOWER(l.product_name), r'carta regalo|gift.?card') AND NOT REGEXP_CONTAINS(LOWER(l.product_name), r'sacchetto')
UNION ALL
SELECT 'redeemed', NULL, order_id, order_number, COALESCE(paid_at, created_at), COALESCE(paid_rome, created_rome), gift_card_paid, NULL, customer_id, customer_email,
  IF(gift_card_paid IS NULL, 'amount not reported (imported order)', NULL), NULL
FROM \`${TABLES.orders}\` WHERE counted AND (gift_card_paid > 0 OR gift_card_paid IS NULL)
UNION ALL
SELECT 'card', card_number, order_id, NULL, created_at, DATETIME(created_at, 'Europe/Rome'), initial_amount, balance, NULL, recipient_email, NULL, NULL
FROM \`${TABLES.giftCardRecords}\``;
const financeView = (view: string, table: string, columns: string[], description: string) =>
  `CREATE OR REPLACE VIEW \`${view}\` OPTIONS(description='${description}') AS SELECT ${columns.join(', ')} FROM \`${table}\``;

async function objectType(table: string): Promise<string | null> {
  const [, dataset, name] = table.split('.');
  try {
    const [metadata] = await getBigQueryClient().dataset(dataset).table(name).getMetadata();
    return metadata.type ?? null;
  } catch (error) {
    if ((error as { code?: number }).code === 404) return null;
    throw error;
  }
}

let tablesReady: Promise<unknown> | null = null;
export function ensureXShopTables() {
  return tablesReady ??= (async () => {
    const bq = getBigQueryClient();
    // The first views pointed the club dataset at finance; the club dataset now holds the real tables.
    for (const table of [TABLES.orders, TABLES.lines]) {
      if (await objectType(table) === 'VIEW') await bq.query({ query: `DROP VIEW \`${table}\``, location: 'EU' });
    }
    await bq.query({ location: 'EU', query: [
      createTableSql(TABLES.orders, ORDER_COLS, 'PARTITION BY TIMESTAMP_TRUNC(modified_at, MONTH) CLUSTER BY order_id', 'XShop orders, one row per order (latest version), everything XShop sends incl. customer data; written by the PV portal'),
      createTableSql(TABLES.lines, LINE_COLS, 'PARTITION BY period CLUSTER BY order_id', 'XShop order lines as the books count them (plus fee/coupon info lines); written by the PV portal'),
      createTableSql(TABLES.customers, CUSTOMER_COLS, 'CLUSTER BY customer_key', 'XShop customers: accounts and guests (by email), with order totals; written by the PV portal'),
      createTableSql(TABLES.products, PRODUCT_COLS, 'CLUSTER BY product_id', 'XShop products with variations, prices, stock, categories, tags and images; written by the PV portal'),
      createTableSql(TABLES.coupons, COUPON_COLS, 'CLUSTER BY coupon_id', 'XShop coupons; written by the PV portal'),
      createTableSql(TABLES.giftCardRecords, GIFT_CARD_RECORD_COLS, 'CLUSTER BY card_key', 'XShop gift cards from the history export (XShop has no gift-card API); written by the PV portal'),
    ].join('\n') });
    await bq.query({ query: VIEW_GIFT_CARDS, location: 'EU' });
    // finance: the same order tables without personal data. Replaces the earlier finance tables (written only by this app).
    for (const [view, table, columns] of [[TABLES.financeOrders, TABLES.orders, FINANCE_ORDER_VIEW_COLUMNS], [TABLES.financeLines, TABLES.lines, FINANCE_LINE_VIEW_COLUMNS]] as const) {
      if (await objectType(view) === 'TABLE') await bq.query({ query: `DROP TABLE \`${view}\``, location: 'EU' });
      await bq.query({ query: financeView(view, table, [...columns], `XShop ${table.endsWith('lines') ? 'order lines' : 'orders'} without personal data (view over ${table.split('.').slice(1).join('.')})`), location: 'EU' });
    }
  })().catch(error => { tablesReady = null; throw error; });
}

async function runWithRetry(query: string, params: Row, types: Row) {
  for (let attempt = 0; ; attempt++) {
    try {
      await getBigQueryClient().query({ query, location: 'EU', params, types });
      return;
    } catch (error) {
      // The other environment may be writing the same tables: retry concurrent-update aborts.
      if (attempt >= 4 || !/concurrent update|serialize access|aborted/i.test(error instanceof Error ? error.message : '')) throw error;
      await new Promise(resolve => setTimeout(resolve, 2000 * (attempt + 1) + Math.random() * 1000));
    }
  }
}

// Provisioning, order writes and customer totals must always use the same destination.
// The F&B tables are provisioned separately; never run merchandising/finance DDL for them.
type Destination = { tables: typeof FB_TABLES; ensure: () => Promise<unknown>; run: typeof runWithRetry };
const merchTarget: Destination = { tables: TABLES, ensure: ensureXShopTables, run: runWithRetry };

/**
 * Replaces the rows of these orders in one transaction, only where our version is at least as new
 * as the one in BigQuery (the other environment may have written a newer one). Deleted orders lose
 * their rows.
 */
export async function writeXShopOrders(batch: { orderId: string; modifiedAt: string; deleted: boolean; rows: XShopBigQueryOrder | null }[], target = merchTarget) {
  if (!batch.length) return;
  await target.ensure();
  const winners = `(SELECT i.id FROM UNNEST(@incoming) i LEFT JOIN \`${target.tables.orders}\` o ON o.order_id = i.id
    WHERE o.order_id IS NULL OR o.modified_at <= TIMESTAMP(i.modified_at))`;
  const writtenAt = { written_at: 'CURRENT_TIMESTAMP()' };
  const query = `BEGIN TRANSACTION;
CREATE TEMP TABLE winners AS ${winners};
DELETE FROM \`${target.tables.orders}\` WHERE order_id IN (SELECT id FROM winners);
DELETE FROM \`${target.tables.lines}\` WHERE order_id IN (SELECT id FROM winners);
INSERT INTO \`${target.tables.orders}\` (${ORDER_COLS.map(col => col.name).join(', ')})
SELECT ${selectSql(ORDER_COLS, 'r', writtenAt)} FROM UNNEST(@orders) r WHERE r.order_id IN (SELECT id FROM winners);
INSERT INTO \`${target.tables.lines}\` (${LINE_COLS.map(col => col.name).join(', ')})
SELECT ${selectSql(LINE_COLS, 'l', writtenAt)} FROM UNNEST(@lines) l WHERE l.order_id IN (SELECT id FROM winners);
COMMIT TRANSACTION;`;
  await target.run(query, {
    incoming: batch.map(item => ({ id: item.orderId, modified_at: item.modifiedAt })),
    orders: batch.flatMap(item => item.rows ? [toParam(ORDER_COLS, item.rows.order)] : []),
    lines: batch.flatMap(item => item.rows ? item.rows.lines.map(line => toParam(LINE_COLS, line)) : []),
  }, { incoming: [{ id: 'STRING', modified_at: 'STRING' }], orders: [paramTypes(ORDER_COLS)], lines: [paramTypes(LINE_COLS)] });
}

/** Upsert by key where ours is at least as new (customers keep their order totals, set separately). */
async function mergeRecords(table: string, cols: Col[], key: string, rows: Row[], keep: string[] = [], target = merchTarget) {
  if (!rows.length) return;
  await target.ensure();
  const written = cols.filter(col => !keep.includes(col.name));
  const select = selectExprs(written, 'r', { written_at: 'CURRENT_TIMESTAMP()' });
  const aliased = written.map((col, index) => `${select[index]} AS ${col.name}`);
  const query = `MERGE \`${table}\` t USING (SELECT ${aliased.join(', ')} FROM UNNEST(@rows) r) s ON t.${key} = s.${key}
WHEN MATCHED AND (t.modified_at IS NULL OR s.modified_at IS NULL OR t.modified_at <= s.modified_at) THEN UPDATE SET ${written.filter(col => col.name !== key).map(col => `${col.name} = s.${col.name}`).join(', ')}
WHEN NOT MATCHED THEN INSERT (${written.map(col => col.name).join(', ')}) VALUES (${written.map(col => `s.${col.name}`).join(', ')})`;
  await target.run(query, { rows: rows.map(row => toParam(cols, row)) }, { rows: [paramTypes(cols)] });
}

const CUSTOMER_TOTALS = ['loyalty_points', 'total_orders', 'total_spent', 'total_spent_net', 'first_order_at', 'last_order_at', 'last_order_id'];

/**
 * Customer totals and guests, from the orders table (the shared source, so both environments agree).
 * The same email unifies an account and its guest orders; orders without an email stay unattributed.
 */
export async function refreshXShopCustomerTotals(target = merchTarget) {
  await target.ensure();
  const query = `BEGIN TRANSACTION;
CREATE TEMP TABLE accounts AS SELECT LOWER(email) AS email, MIN(customer_key) AS customer_key FROM \`${target.tables.customers}\`
  WHERE customer_type = 'registered' AND NOT deleted AND IFNULL(email, '') != '' GROUP BY 1;
CREATE TEMP TABLE agg AS
WITH o AS (
  SELECT o.*, COALESCE(IF(o.customer_id > 0, CONCAT('id:', CAST(o.customer_id AS STRING)), NULL), a.customer_key,
    IF(IFNULL(o.customer_email, '') != '', CONCAT('guest:', LOWER(o.customer_email)), NULL)) AS customer_key
  FROM \`${target.tables.orders}\` o LEFT JOIN accounts a ON a.email = LOWER(o.customer_email))
SELECT customer_key, COUNTIF(counted) AS total_orders, SUM(IF(counted, total - IFNULL(refunded, 0), 0)) AS total_spent,
  SUM(IF(counted, net_after_refunds, 0)) AS total_spent_net, SUM(IF(counted, IFNULL(loyalty_points, 0), 0)) AS loyalty_points,
  MIN(IF(counted, COALESCE(paid_at, created_at), NULL)) AS first_order_at, MAX(IF(counted, COALESCE(paid_at, created_at), NULL)) AS last_order_at,
  ARRAY_AGG(IF(counted, order_id, NULL) IGNORE NULLS ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 1)[SAFE_OFFSET(0)] AS last_order_id,
  ARRAY_AGG(STRUCT(customer_email, customer_first_name, customer_last_name, customer_phone, customer_company, billing_vat_number, billing, shipping)
    ORDER BY COALESCE(paid_at, created_at) DESC LIMIT 1)[OFFSET(0)] AS latest
FROM o WHERE customer_key IS NOT NULL GROUP BY customer_key;
UPDATE \`${target.tables.customers}\` c SET total_orders = IFNULL(a.total_orders, 0), total_spent = IFNULL(a.total_spent, 0), total_spent_net = IFNULL(a.total_spent_net, 0),
  loyalty_points = IFNULL(a.loyalty_points, 0), first_order_at = a.first_order_at, last_order_at = a.last_order_at, last_order_id = a.last_order_id
FROM (SELECT c2.customer_key, agg.* EXCEPT (customer_key) FROM \`${target.tables.customers}\` c2 LEFT JOIN agg USING (customer_key) WHERE c2.customer_type = 'registered') a
WHERE c.customer_key = a.customer_key;
DELETE FROM \`${target.tables.customers}\` WHERE customer_type = 'guest' AND customer_key NOT IN (SELECT customer_key FROM agg WHERE STARTS_WITH(customer_key, 'guest:'));
MERGE \`${target.tables.customers}\` t USING (SELECT * FROM agg WHERE STARTS_WITH(customer_key, 'guest:')) s ON t.customer_key = s.customer_key
WHEN MATCHED THEN UPDATE SET email = s.latest.customer_email, first_name = s.latest.customer_first_name, last_name = s.latest.customer_last_name,
  phone = s.latest.customer_phone, company = s.latest.customer_company, vat_number = s.latest.billing_vat_number, billing = s.latest.billing, shipping = s.latest.shipping,
  billing_address_1 = JSON_VALUE(s.latest.billing, '$.address_1'), billing_address_2 = JSON_VALUE(s.latest.billing, '$.address_2'), billing_city = JSON_VALUE(s.latest.billing, '$.city'),
  billing_postcode = JSON_VALUE(s.latest.billing, '$.postcode'), billing_state = JSON_VALUE(s.latest.billing, '$.state'), billing_country = JSON_VALUE(s.latest.billing, '$.country'),
  shipping_address_1 = JSON_VALUE(s.latest.shipping, '$.address_1'), shipping_city = JSON_VALUE(s.latest.shipping, '$.city'),
  shipping_postcode = JSON_VALUE(s.latest.shipping, '$.postcode'), shipping_country = JSON_VALUE(s.latest.shipping, '$.country'),
  total_orders = s.total_orders, total_spent = s.total_spent, total_spent_net = s.total_spent_net, loyalty_points = s.loyalty_points,
  first_order_at = s.first_order_at, last_order_at = s.last_order_at, last_order_id = s.last_order_id, written_at = CURRENT_TIMESTAMP()
WHEN NOT MATCHED THEN INSERT (customer_key, customer_type, email, first_name, last_name, phone, company, vat_number, billing, shipping,
  billing_address_1, billing_address_2, billing_city, billing_postcode, billing_state, billing_country, shipping_address_1, shipping_city, shipping_postcode, shipping_country,
  total_orders, total_spent, total_spent_net, loyalty_points, first_order_at, last_order_at, last_order_id, deleted, source, written_at)
VALUES (s.customer_key, 'guest', s.latest.customer_email, s.latest.customer_first_name, s.latest.customer_last_name, s.latest.customer_phone, s.latest.customer_company,
  s.latest.billing_vat_number, s.latest.billing, s.latest.shipping,
  JSON_VALUE(s.latest.billing, '$.address_1'), JSON_VALUE(s.latest.billing, '$.address_2'), JSON_VALUE(s.latest.billing, '$.city'), JSON_VALUE(s.latest.billing, '$.postcode'),
  JSON_VALUE(s.latest.billing, '$.state'), JSON_VALUE(s.latest.billing, '$.country'), JSON_VALUE(s.latest.shipping, '$.address_1'), JSON_VALUE(s.latest.shipping, '$.city'),
  JSON_VALUE(s.latest.shipping, '$.postcode'), JSON_VALUE(s.latest.shipping, '$.country'),
  s.total_orders, s.total_spent, s.total_spent_net, s.loyalty_points, s.first_order_at, s.last_order_at, s.last_order_id, false, 'orders', CURRENT_TIMESTAMP());
COMMIT TRANSACTION;`;
  await target.run(query, {}, {});
}

/** The books feed rebuilt from the order lines (same rows and columns as before). */
export async function feedFromOrderLines(now = new Date(), homeGameDates?: ReadonlySet<string>): Promise<{ periods: string[]; rows: XShopMonthlyRow[] }> {
  await ensureXShopTables();
  const periods = feedPeriods(now);
  const [lines] = await getBigQueryClient().query({
    location: 'EU',
    query: `SELECT order_id, seq, pending, kind, line_type, line_index, CAST(period AS STRING) AS period, FORMAT_TIMESTAMP('%Y-%m-%dT%H:%M:%E3SZ', event_at) AS event_at,
      channel, product_id, sku, product_name, product_family, units, gift_card_unknown_orders, ${LINE_MONEY.map(name => `CAST(${name} AS FLOAT64) AS ${name}`).join(', ')}
      FROM \`${TABLES.lines}\` WHERE kind != 'info' AND period IN UNNEST(ARRAY(SELECT DATE(p) FROM UNNEST(@periods) p))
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

const RECORDS: { kind: RecordKind; table: string; cols: Col[]; key: string; keep?: string[]; row: (record: Awaited<ReturnType<XShopStore['dirtyRecords']>>[number]) => Row }[] = [
  { kind: 'customers', table: TABLES.customers, cols: CUSTOMER_COLS, key: 'customer_key', keep: CUSTOMER_TOTALS,
    row: record => customerRow(record.payload, record.deleted, record.modifiedAt) },
  { kind: 'products', table: TABLES.products, cols: PRODUCT_COLS, key: 'product_id', row: record => productRow(record.payload, record.variations, record.deleted, record.modifiedAt) },
  { kind: 'coupons', table: TABLES.coupons, cols: COUPON_COLS, key: 'coupon_id', row: record => couponRow(record.payload, record.deleted, record.modifiedAt) },
  { kind: 'giftCards', table: TABLES.giftCardRecords, cols: GIFT_CARD_RECORD_COLS, key: 'card_key', row: record => giftCardRow(record.id, record.payload, record.modifiedAt) },
];

type DirtyOrder = Awaited<ReturnType<XShopStore['dirtyOrders']>>[number];
async function flushStore(store: XShopStore, target: Destination, mapOrder: (order: DirtyOrder) => XShopBigQueryOrder) {
  const written: Record<string, number> = { orders: 0 };
  for (;;) {
    const dirty = await store.dirtyOrders(CHUNK);
    if (!dirty.length) break;
    await writeXShopOrders(dirty.map(order => ({
      orderId: String(order.orderId), deleted: order.deleted,
      modifiedAt: order.deleted ? new Date().toISOString() : order.modifiedAt,
      rows: order.deleted ? null : mapOrder(order),
    })), target);
    await store.markSynced(dirty);
    written.orders += dirty.length;
    if (dirty.length < CHUNK) break;
  }
  for (const spec of RECORDS) {
    const table = spec.kind === 'customers' || spec.kind === 'products' ? target.tables[spec.kind]
      : target === merchTarget ? spec.table : null;
    if (!table) continue;
    written[spec.kind] = 0;
    for (;;) {
      const dirty = await store.dirtyRecords(spec.kind, 200);
      if (!dirty.length) break;
      await mergeRecords(table, spec.cols, spec.key, dirty.map(spec.row), spec.keep, target);
      await store.markRecordsSynced(spec.kind, dirty);
      written[spec.kind] += dirty.length;
      if (dirty.length < 200) break;
    }
  }
  await refreshXShopCustomerTotals(target);
  return written;
}

/** No merchandising snapshot, family map, finance views, monthly feed or CRM consumer. */
export async function syncFBToBigQuery(store: XShopStore, run = runWithRetry) {
  const target: Destination = { tables: FB_TABLES, ensure: async () => {}, run };
  const noGameTags = new Set<string>();
  return flushStore(store, target, order => {
    const raw = order.payload;
    const mapped = isRecognizedOrder(raw) ? mapXShopOrder(raw, refundsFor(order)) : null;
    const pending = isPendingPaymentOrder(raw) ? mapPendingOrder(raw) : null;
    return bigQueryRows(raw, order.source, order.modifiedAt, mapped, pending, noGameTags,
      () => ({ family: '', title: '' }), order.refundDetails ?? []);
  });
}

/**
 * After each committed snapshot: everything changed since its last write goes to BigQuery
 * (orders, customers, products, coupons, gift cards), customer totals are refreshed and the books
 * feed is rebuilt from the lines. Failures are logged; the records stay pending for next time.
 */
export async function syncXShopBigQuery(store: XShopStore, snapshot: MerchandisingData): Promise<void> {
  try {
    if (await store.getState(BQ_SCHEMA_KEY) !== BQ_SCHEMA_VERSION) {
      await store.markAllDirty(); // new layout: write everything again
      await store.setState(BQ_SCHEMA_KEY, BQ_SCHEMA_VERSION);
    }
    const homeGameDates = await readHomeGameDates();
    const mapped = new Map(snapshot.orders.map(order => [order.id, order]));
    const pending = new Map((snapshot.pendingPayment ?? []).map(order => [order.id, order]));
    const products = new Map(snapshot.products.map(product => [product.id, product]));
    const catalogue = (id: string) => ({ family: productFamily(products.get(id)), title: products.get(id)?.title ?? '' });
    const written = await flushStore(store, merchTarget, order => bigQueryRows(order.payload, order.source, order.modifiedAt,
      mapped.get(String(order.orderId)) ?? null, pending.get(String(order.orderId)) ?? null, homeGameDates, catalogue, order.refundDetails ?? []));
    const { periods, rows } = await feedFromOrderLines(new Date(), homeGameDates);
    await writeXShopSalesMonthly(periods, rows);
    if (snapshot.syncedAt && snapshot.syncedAt !== await store.getState('shared_synced_through')) {
      await markSharedSync(snapshot.syncedAt);
      await store.setState('shared_synced_through', snapshot.syncedAt);
    }
    const run=runContext.getStore(); if(run)run.warehouse=true;
    console.log(`XShop BigQuery: ${Object.entries(written).map(([kind, count]) => `${count} ${kind}`).join(', ')} written; customer totals refreshed; monthly feed rebuilt from the order lines (${rows.length} rows, ${periods[0]} to ${periods.at(-1)})`);
  } catch (error) {
    const run=runContext.getStore(); if(run)run.warehouse=false;
    console.error('XShop BigQuery sync failed; shared sync time not advanced.');
  }
}

/** Data status: totals by month from our tables next to the feed. */
export async function monthlyControl(): Promise<{ period: string; orders: number; linesNet: number; feedNet: number; linesShipping: number; feedShipping: number; linesRefunds: number; feedRefunds: number }[]> {
  await ensureXShopTables();
  const [rows] = await getBigQueryClient().query({
    location: 'EU',
    query: `WITH l AS (
        SELECT period, COUNT(DISTINCT IF(line_type IN ('product', 'unsplit') AND net_revenue IS NOT NULL, order_id, NULL)) AS orders,
          SUM(IF(kind != 'info', net_revenue, 0)) AS net, SUM(IF(kind != 'info', shipping_net, 0)) AS shipping, SUM(IF(kind != 'info', refunds_net, 0)) AS refunds
        FROM \`${TABLES.lines}\` WHERE period >= DATE '2026-07-01' GROUP BY period),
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
