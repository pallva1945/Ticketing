import type { MerchOrder, MerchPendingOrder, MerchProduct } from '../src/types/merchandising';
import { isMerchSale, merchLineNetRevenue } from '../src/types/merchandising';
import { productFamily, resolvedFamily } from '../src/utils/merchandisingFamilies';
import { periodOf } from '../src/utils/corpVerticals';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { romeDay } from '../src/utils/fixtureEligibility';
import { isArenaOrder } from '../src/utils/merchandisingGameDay';

/**
 * Monthly XShop sales per product for the management books (`finance.xshop_sales_monthly`).
 * XShop sells more than merchandising (experiences, memberships, tickets…): each product is
 * mapped to a budget line in BigQuery, so the detail is kept. No customer data is written.
 */
export const XSHOP_MONTHLY_TABLE = 'ticketing-migration.finance.xshop_sales_monthly';
export const XSHOP_MONTHLY_FAMILY_VIEW = 'ticketing-migration.finance.xshop_sales_monthly_family';
export const XSHOP_MONTHLY_FROM = '2026-07-01';
const GAMEDAY_TABLE = `${process.env.BIGQUERY_PROJECT_ID || 'ticketing-migration'}.${process.env.BIGQUERY_DATASET_ID || 'ticketing_migration'}.${process.env.BIGQUERY_GAMEDAY_TABLE_ID || 'gameday_db'}`;
import { UNSPLIT_PRODUCT_NAME } from '../src/utils/xshopTreatments';
export { UNSPLIT_PRODUCT_NAME };

export type XShopChannel = 'online' | 'POS' | 'imported';
export type XShopRowType = 'product' | 'shipping' | 'gift_card_payment';
export const SHIPPING_FAMILY = 'Shipping';
export const GIFT_CARD_PAYMENT_FAMILY = 'Gift card payments';
export const GIFT_CARD_PAYMENT_NAME = '(paid with gift cards)';

/**
 * The original columns keep their meaning (product rows; `net_revenue` = ex VAT, shipping and fees,
 * net of refunds, in the order's month). Accounting columns were added after them:
 * - `vat`, `gross_revenue` = net_revenue + shipping_net + vat (after refunds, order month);
 * - `sales_net`/`sales_vat` before refunds and `discount_net`/`discount_vat` given (order month);
 * - `refunds_net`/`refunds_vat`: refunds in the month of the refund (already deducted from net_revenue
 *   in the order's month — do not subtract them twice);
 * - `pending_net`/`pending_vat`: orders XShop holds as pending payment, month of creation (not sales).
 * Shipping (one row per month × channel, family "Shipping") and payments by gift card (family
 * "Gift card payments") have `net_revenue` 0, so every existing sum is unchanged.
 */
export interface XShopMonthlyRow {
  period: string; // YYYY-MM-01, Europe/Rome month of the order date
  product_family: string;
  product_id: string;
  product_name: string;
  sku: string;
  units: number;
  net_revenue: number; // ex VAT, shipping and fees
  gameday_tagged_net: number;
  channel: XShopChannel;
  row_type: XShopRowType;
  gross_revenue: number;
  vat: number;
  shipping_net: number;
  sales_net: number;
  sales_vat: number;
  discount_net: number;
  discount_vat: number;
  refunds_net: number;
  refunds_vat: number;
  gift_card_paid: number;
  gift_card_unknown_orders: number;
  pending_net: number;
  pending_vat: number;
}

export const MONEY_FIELDS = ['net_revenue', 'gameday_tagged_net', 'vat', 'shipping_net', 'sales_net', 'sales_vat', 'discount_net', 'discount_vat',
  'refunds_net', 'refunds_vat', 'gift_card_paid', 'pending_net', 'pending_vat'] as const;
export type MoneyField = typeof MONEY_FIELDS[number];

const cents = (value: number) => Math.round(value * 100);

export function xshopChannel(order: { sourceName: string }): XShopChannel {
  if (order.sourceName === 'xshop-pos') return 'POS';
  if (order.sourceName === 'shopify-import') return 'imported';
  return 'online'; // web checkout, orders entered by staff (admin) and auctions
}

/** Months the feed owns: July 2026 to the current Rome month (each refresh replaces all of them). */
export function feedPeriods(now = new Date()): string[] {
  const current = periodOf(now.toISOString())!;
  const periods: string[] = [];
  for (let [y, m] = XSHOP_MONTHLY_FROM.split('-').map(Number); `${y}-${String(m).padStart(2, '0')}-01` <= current; m === 12 ? (y++, m = 1) : m++) {
    periods.push(`${y}-${String(m).padStart(2, '0')}-01`);
  }
  return periods;
}

/**
 * One order's contributions to the feed, in the order the feed meets them (refunds, then sales).
 * Each one is a line of `finance.xshop_order_lines`; the feed is their sum per month × row key.
 * No period filter here: every month is kept, the feed picks its months when it sums.
 */
export type XShopContributionKind = 'product' | 'unsplit' | 'shipping' | 'gift';
export type XShopLineType = 'product' | 'unsplit' | 'shipping' | 'gift_card' | 'refund' | 'pending';
export interface XShopContribution extends Partial<Record<MoneyField, number>> {
  order_id: string;
  seq: number; // order of contributions within the order
  pending: boolean; // pending-payment order (summed after the sales, as the feed always did)
  kind: XShopContributionKind;
  line_type: XShopLineType;
  line_index: number | null; // index in the order's line items (null for shipping / gift / unsplit)
  period: string; // YYYY-MM-01 (Rome): order month, refund month for refunds, creation month for pending
  event_at: string; // ISO: paid date, refund date or creation date
  order_day: string | null; // Rome day of the paid date: arena = POS sale on a home game day
  channel: XShopChannel;
  product_id: string;
  sku: string;
  name: string;
  units: number;
  gift_card_unknown_orders: number;
  /** Family stored with the line (rebuild from BigQuery); otherwise taken from today's catalogue. */
  product_family?: string;
}

export function orderContributions(order: MerchOrder): XShopContribution[] {
  const out: XShopContribution[] = [];
  if (order.sourceName === 'shopify_draft_order' && order.totalPrice === 0) return out; // draft giveaways never count
  const sale = isMerchSale(order);
  const channel = xshopChannel(order);
  const acc = order.accounting;
  const unsplit = order.revenueAllocation === 'unreconciled';
  const orderPeriod = periodOf(order.processedAt);
  const orderDay = romeDay(new Date(order.processedAt));
  const emit = (kind: XShopContributionKind, line_type: XShopLineType, period: string, event_at: string, index: number | null,
    values: Partial<Record<MoneyField, number>>, units = 0, gift_card_unknown_orders = 0) => {
    const item = kind === 'product' && index !== null ? order.lineItems[index] : null;
    out.push({ order_id: order.id, seq: out.length, pending: false, kind, line_type, line_index: kind === 'product' ? index : null,
      period, event_at, order_day: orderDay, channel, product_id: item?.productId ?? '', sku: item?.sku ?? '', name: item?.title ?? '',
      units, gift_card_unknown_orders, ...values });
  };
  // Refunds count in the month of the refund, whatever the month of the order.
  if (acc) {
    for (const refund of acc.refunds) {
      const period = periodOf(refund.date);
      if (!period) continue;
      refund.lines.forEach((part, index) => {
        if (!part.net && !part.vat) return;
        emit(unsplit ? 'unsplit' : 'product', 'refund', period, refund.date, index, { refunds_net: part.net, refunds_vat: part.vat });
      });
      if (refund.shippingNet || refund.shippingVat) {
        emit(unsplit ? 'unsplit' : 'shipping', 'refund', period, refund.date, null, { refunds_net: refund.shippingNet, refunds_vat: refund.shippingVat });
      }
    }
  }
  if (!orderPeriod) return out;
  const at = order.processedAt;
  if (acc) {
    // Before refunds and discounts given, in the order's month (fully refunded orders included).
    acc.lines.forEach((part, index) => emit(unsplit ? 'unsplit' : 'product', unsplit ? 'unsplit' : 'product', orderPeriod, at, index,
      { sales_net: part.net, sales_vat: part.vat, discount_net: part.discountNet, discount_vat: part.discountVat }));
    emit(unsplit ? 'unsplit' : 'shipping', unsplit ? 'unsplit' : 'shipping', orderPeriod, at, null, { sales_net: acc.shippingNet, sales_vat: acc.shippingVat });
    if (acc.giftCardPaid === null) emit('gift', 'gift_card', orderPeriod, at, null, {}, 0, 1);
    else if (acc.giftCardPaid) emit('gift', 'gift_card', orderPeriod, at, null, { gift_card_paid: acc.giftCardPaid });
  }
  if (!sale) return out;
  const refundedVat = (index: number) => acc ? acc.refunds.reduce((sum, refund) => sum + (refund.lines[index]?.vat || 0), 0) : 0;
  if (unsplit) {
    emit('unsplit', 'unsplit', orderPeriod, at, null, { net_revenue: order.unallocatedRevenue || 0, vat: order.totalTax },
      order.lineItems.reduce((sum, item) => sum + item.quantity, 0));
    return out;
  }
  order.lineItems.forEach((item, index) => {
    const net = merchLineNetRevenue(order, item);
    if (!item.quantity && !net && !acc?.lines[index]?.net) return;
    const vat = acc ? (acc.lines[index]?.vat || 0) - refundedVat(index) : item.price * item.quantity - net;
    emit('product', 'product', orderPeriod, at, index, { net_revenue: net, vat: Math.max(0, vat) }, item.quantity);
  });
  if (order.shippingRevenue || acc?.shippingNet) {
    const shippingVat = acc ? acc.shippingVat - acc.refunds.reduce((sum, refund) => sum + refund.shippingVat, 0) : 0;
    emit('shipping', 'shipping', orderPeriod, at, null, { shipping_net: order.shippingRevenue || 0, vat: Math.max(0, shippingVat) });
  }
  return out;
}

/** Orders waiting for payment: reported by month of creation, never as sales. */
export function pendingContributions(pending: MerchPendingOrder): XShopContribution[] {
  const period = periodOf(pending.createdAt);
  if (!period) return [];
  const channel = xshopChannel(pending);
  const base = { order_id: pending.id, pending: true, line_type: 'pending' as const, period, event_at: pending.createdAt, order_day: null,
    channel, units: 0, gift_card_unknown_orders: 0 };
  const out: XShopContribution[] = pending.lines.map((line, index) => ({ ...base, seq: index, kind: 'product' as const, line_index: index,
    product_id: line.productId, sku: line.sku, name: line.title, pending_net: line.net, pending_vat: line.vat }));
  if (pending.shippingNet || pending.shippingVat) {
    out.push({ ...base, seq: out.length, kind: 'shipping', line_index: null, product_id: '', sku: '', name: '',
      pending_net: pending.shippingNet, pending_vat: pending.shippingVat });
  }
  return out;
}

/**
 * The feed: one row per month × product (id + SKU) × channel, plus a shipping row and a
 * gift-card-payment row per month × channel. Contributions must come in feed order (orders by id,
 * each order's own sequence, pending orders last): a row takes its name from the first one.
 * The game-day share is applied here, from today's home game dates (XShop has no game-day tag:
 * an arena sale is a till order on a home game date, Rome). `families` gives each product's
 * family (the catalogue); products not in it are Unclassified.
 */
export function aggregateXShopMonthly(contributions: Iterable<XShopContribution>, periods: ReadonlySet<string>,
  homeGameDates: ReadonlySet<string>, catalogue: (productId: string) => { family: string; title: string }): XShopMonthlyRow[] {
  type Acc = Omit<XShopMonthlyRow, MoneyField | 'gross_revenue'> & Record<MoneyField, number>;
  const rows = new Map<string, Acc>();
  for (const c of contributions) {
    if (!periods.has(c.period)) continue;
    // Lines of deleted products have no id or SKU: keep them apart by name, or one row would carry
    // several products under the first name (and the BigQuery product mapping would mis-assign them).
    const key = c.kind === 'product' ? `${c.period}|p|${c.product_id}|${c.sku}|${c.product_id || c.sku ? '' : c.name}|${c.channel}` : `${c.period}|${c.kind}|${c.channel}`;
    let found = rows.get(key);
    if (!found) {
      const base = c.kind === 'product' ? { row_type: 'product' as const, product_family: resolvedFamily(c.product_family ?? catalogue(c.product_id).family, c.name), product_id: c.product_id, product_name: c.name || catalogue(c.product_id).title, sku: c.sku }
        : c.kind === 'unsplit' ? { row_type: 'product' as const, product_family: 'Unclassified', product_id: '', product_name: UNSPLIT_PRODUCT_NAME, sku: '' }
        : c.kind === 'shipping' ? { row_type: 'shipping' as const, product_family: SHIPPING_FAMILY, product_id: '', product_name: 'Shipping', sku: '' }
        : { row_type: 'gift_card_payment' as const, product_family: GIFT_CARD_PAYMENT_FAMILY, product_id: '', product_name: GIFT_CARD_PAYMENT_NAME, sku: '' };
      found = { period: c.period, channel: c.channel, ...base, units: 0, gift_card_unknown_orders: 0, ...Object.fromEntries(MONEY_FIELDS.map(f => [f, 0])) as Record<MoneyField, number> };
      rows.set(key, found);
    }
    found.units += c.units;
    found.gift_card_unknown_orders += c.gift_card_unknown_orders;
    for (const field of MONEY_FIELDS) if (field !== 'gameday_tagged_net') found[field] += cents(c[field] || 0);
    // Same rule as the Merchandising page's game-day view: till (POS) sale on a home game date.
    if (c.net_revenue && isArenaOrder({ sourceName: c.channel === 'POS' ? 'xshop-pos' : c.channel, processedAt: c.event_at } as MerchOrder, homeGameDates)) {
      found.gameday_tagged_net += cents(c.net_revenue);
    }
  }
  return [...rows.values()].map(acc => {
    const money = Object.fromEntries(MONEY_FIELDS.map(f => [f, acc[f] / 100])) as Record<MoneyField, number>;
    return { ...acc, ...money, gross_revenue: (acc.net_revenue + acc.shipping_net + acc.vat) / 100 };
  }).sort((a, b) => a.period.localeCompare(b.period) || a.product_family.localeCompare(b.product_family) || b.net_revenue - a.net_revenue);
}

export function summariseXShopMonthly(orders: MerchOrder[], products: MerchProduct[], homeGameDates: ReadonlySet<string>, now = new Date(),
  pendingPayment: MerchPendingOrder[] = []): XShopMonthlyRow[] {
  const catalog = new Map(products.map(product => [product.id, product]));
  return aggregateXShopMonthly([...orders.flatMap(orderContributions), ...pendingPayment.flatMap(pendingContributions)],
    new Set(feedPeriods(now)), homeGameDates, productId => ({ family: productFamily(catalog.get(productId)), title: catalog.get(productId)?.title ?? '' }));
}

export async function readHomeGameDates(): Promise<Set<string>> {
  const [rows] = await getBigQueryClient().query({
    query: `SELECT DISTINCT CAST(Data AS STRING) AS day FROM \`${GAMEDAY_TABLE}\` WHERE Data >= DATE '${XSHOP_MONTHLY_FROM}'`,
  });
  return new Set(rows.map((row: { day: string }) => row.day).filter(Boolean));
}

const DDL = `CREATE TABLE IF NOT EXISTS \`${XSHOP_MONTHLY_TABLE}\` (
  period DATE NOT NULL OPTIONS(description='First day of the month (Europe/Rome order date)'),
  product_family STRING NOT NULL OPTIONS(description='Portal product family (Apparel, Game Jerseys, Accessories, Bundles, Experiences & Services, Unclassified; Shipping and Gift card payments rows)'),
  product_id STRING NOT NULL OPTIONS(description='XShop product id (empty for an order not split by product)'),
  product_name STRING NOT NULL OPTIONS(description='Name on the order line (includes the variation)'),
  sku STRING NOT NULL,
  units INT64 NOT NULL OPTIONS(description='Units sold, net of returns'),
  net_revenue NUMERIC NOT NULL OPTIONS(description='Excluding VAT, shipping and fees, net of refunds'),
  gameday_tagged_net NUMERIC NOT NULL OPTIONS(description='Part sold at the arena: till (POS) orders on home game dates'),
  channel STRING NOT NULL OPTIONS(description='online / POS / imported'),
  refreshed_at TIMESTAMP NOT NULL
) PARTITION BY period
OPTIONS(description='XShop monthly sales per product, written by the PV portal on every XShop refresh; no customer data')`;
/** Accounting columns, added after the original ones (existing readers are unaffected). */
export const ACCOUNTING_COLUMNS: [string, string, string][] = [
  ['row_type', 'STRING', 'product / shipping / gift_card_payment'],
  ['gross_revenue', 'NUMERIC', 'Including VAT, after refunds, order month = net_revenue + shipping_net + vat'],
  ['vat', 'NUMERIC', 'VAT after refunds, order month (products and shipping)'],
  ['shipping_net', 'NUMERIC', 'Shipping charged to customers ex VAT, after refunds, order month (Shipping rows)'],
  ['sales_net', 'NUMERIC', 'Ex VAT before refunds, after discounts, order month'],
  ['sales_vat', 'NUMERIC', 'VAT before refunds, order month'],
  ['discount_net', 'NUMERIC', 'Discounts given ex VAT (coupons and till discounts), order month'],
  ['discount_vat', 'NUMERIC', 'VAT on the discounts given'],
  ['refunds_net', 'NUMERIC', 'Refunds ex VAT in the month of the refund (already deducted from net_revenue in the order month)'],
  ['refunds_vat', 'NUMERIC', 'VAT refunded, month of the refund'],
  ['gift_card_paid', 'NUMERIC', 'Amount of orders paid with gift cards incl. VAT, order month (Gift card payments rows)'],
  ['gift_card_unknown_orders', 'INT64', 'Orders paid partly with a gift card whose amount XShop does not report (imported Shopify orders)'],
  ['pending_net', 'NUMERIC', 'Orders pending payment ex VAT, month of creation (not sales)'],
  ['pending_vat', 'NUMERIC', 'VAT of orders pending payment'],
];
const ALTER = `ALTER TABLE \`${XSHOP_MONTHLY_TABLE}\`\n${ACCOUNTING_COLUMNS.map(([name, type, description]) =>
  `ADD COLUMN IF NOT EXISTS ${name} ${type} OPTIONS(description=${JSON.stringify(description)})`).join(',\n')}`;
const VIEW = `CREATE OR REPLACE VIEW \`${XSHOP_MONTHLY_FAMILY_VIEW}\` AS
SELECT period, product_family, SUM(units) AS units, SUM(net_revenue) AS net_revenue, SUM(gameday_tagged_net) AS gameday_tagged_net, MAX(refreshed_at) AS refreshed_at,
  ${ACCOUNTING_COLUMNS.filter(([name, type]) => name !== 'row_type' && type !== 'STRING').map(([name]) => `SUM(${name}) AS ${name}`).join(', ')}
FROM \`${XSHOP_MONTHLY_TABLE}\` GROUP BY period, product_family`;
let tableReady: Promise<unknown> | null = null;

/** Replaces every row of the given months in one transaction (months with no sales end up empty). */
export async function writeXShopSalesMonthly(periods: string[], rows: XShopMonthlyRow[]): Promise<void> {
  if (!periods.length) return;
  const bq = getBigQueryClient();
  tableReady ??= bq.query({ query: DDL, location: 'EU' }).then(() => bq.query({ query: ALTER, location: 'EU' }))
    .then(() => bq.query({ query: VIEW, location: 'EU' }))
    .catch(error => { tableReady = null; throw error; });
  await tableReady;
  const money = ACCOUNTING_COLUMNS.filter(([, type]) => type === 'NUMERIC').map(([name]) => name);
  const query = `BEGIN TRANSACTION;
DELETE FROM \`${XSHOP_MONTHLY_TABLE}\` WHERE period IN UNNEST(ARRAY(SELECT DATE(p) FROM UNNEST(@periods) p));
INSERT INTO \`${XSHOP_MONTHLY_TABLE}\` (period, product_family, product_id, product_name, sku, units, net_revenue, gameday_tagged_net, channel, refreshed_at,
  row_type, gift_card_unknown_orders, ${money.join(', ')})
SELECT DATE(r.period), r.family, r.product_id, r.name, r.sku, r.units, CAST(r.net AS NUMERIC), CAST(r.gameday AS NUMERIC), r.channel, CURRENT_TIMESTAMP(),
  r.row_type, r.gift_card_unknown_orders, ${money.map(name => `CAST(r.${name} AS NUMERIC)`).join(', ')} FROM UNNEST(@rows) r;
COMMIT TRANSACTION;`;
  const rowType: Record<string, string> = { period: 'STRING', family: 'STRING', product_id: 'STRING', name: 'STRING', sku: 'STRING', units: 'INT64', net: 'STRING', gameday: 'STRING', channel: 'STRING',
    row_type: 'STRING', gift_card_unknown_orders: 'INT64', ...Object.fromEntries(money.map(name => [name, 'STRING'])) };
  await bq.query({
    query, location: 'EU',
    params: { periods, rows: rows.map(row => ({ period: row.period, family: row.product_family, product_id: row.product_id, name: row.product_name,
      sku: row.sku, units: row.units, net: row.net_revenue.toFixed(2), gameday: row.gameday_tagged_net.toFixed(2), channel: row.channel,
      row_type: row.row_type, gift_card_unknown_orders: row.gift_card_unknown_orders,
      ...Object.fromEntries(money.map(name => [name, (row[name as keyof XShopMonthlyRow] as number).toFixed(2)])) })) },
    types: { periods: ['STRING'], rows: [rowType] },
  });
}

/** Runs after every committed XShop refresh; a failure is logged and never fails the refresh. */
export async function syncXShopSalesMonthly(orders: MerchOrder[], products: MerchProduct[], pendingPayment: MerchPendingOrder[] = []): Promise<XShopMonthlyRow[] | null> {
  try {
    const periods = feedPeriods();
    const rows = summariseXShopMonthly(orders, products, await readHomeGameDates(), new Date(), pendingPayment);
    await writeXShopSalesMonthly(periods, rows);
    console.log(`XShop monthly sales written to BigQuery: ${rows.length} product rows, ${periods[0]} to ${periods.at(-1)}`);
    return rows;
  } catch (error) {
    console.error('XShop monthly sales could not be written to BigQuery:', error instanceof Error ? error.message : 'unknown error');
    return null;
  }
}
