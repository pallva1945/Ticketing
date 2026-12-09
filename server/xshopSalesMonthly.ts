import type { MerchOrder, MerchProduct } from '../src/types/merchandising';
import { isMerchSale, merchLineNetRevenue } from '../src/types/merchandising';
import { productFamily } from '../src/utils/merchandisingFamilies';
import { periodOf } from '../src/utils/corpVerticals';
import { getBigQueryClient } from '../src/services/bigQueryService';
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
export const UNSPLIT_PRODUCT_NAME = '(order total not split by product)';

export type XShopChannel = 'online' | 'POS' | 'imported';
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
}

const cents = (value: number) => Math.round(value * 100);

export function xshopChannel(order: MerchOrder): XShopChannel {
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
 * One row per month × product (id + SKU) × channel. Line net revenue already excludes VAT, shipping
 * and fees. An order whose header could not be split by product goes to one Unclassified row.
 * XShop has no game-day tag: an arena sale is a till (POS) order on a home game date (Rome).
 */
export function summariseXShopMonthly(orders: MerchOrder[], products: MerchProduct[], homeGameDates: ReadonlySet<string>, now = new Date()): XShopMonthlyRow[] {
  const periods = new Set(feedPeriods(now));
  const catalog = new Map(products.map(product => [product.id, product]));
  const rows = new Map<string, XShopMonthlyRow & { netCents: number; gamedayCents: number }>();
  const add = (key: string, base: Omit<XShopMonthlyRow, 'units' | 'net_revenue' | 'gameday_tagged_net'>, units: number, net: number, gameday: boolean) => {
    const row = rows.get(key) ?? { ...base, units: 0, net_revenue: 0, gameday_tagged_net: 0, netCents: 0, gamedayCents: 0 };
    row.units += units;
    row.netCents += cents(net);
    if (gameday) row.gamedayCents += cents(net);
    rows.set(key, row);
  };
  for (const order of orders) {
    if (!isMerchSale(order)) continue;
    const period = periodOf(order.processedAt);
    if (!period || !periods.has(period)) continue;
    const channel = xshopChannel(order);
    const gameday = isArenaOrder(order, homeGameDates); // same rule as the Merchandising page's game-day view
    if (order.revenueAllocation === 'unreconciled') {
      add(`${period}|unsplit|${channel}`, { period, product_family: 'Unclassified', product_id: '', product_name: UNSPLIT_PRODUCT_NAME, sku: '', channel },
        order.lineItems.reduce((sum, item) => sum + item.quantity, 0), order.unallocatedRevenue || 0, gameday);
      continue;
    }
    for (const item of order.lineItems) {
      if (!item.quantity && !merchLineNetRevenue(order, item)) continue;
      const product = catalog.get(item.productId);
      add(`${period}|${item.productId}|${item.sku}|${channel}`, {
        period, product_family: productFamily(product), product_id: item.productId,
        product_name: item.title || product?.title || '', sku: item.sku, channel,
      }, item.quantity, merchLineNetRevenue(order, item), gameday);
    }
  }
  return [...rows.values()].map(({ netCents, gamedayCents, ...row }) => ({ ...row, net_revenue: netCents / 100, gameday_tagged_net: gamedayCents / 100 }))
    .sort((a, b) => a.period.localeCompare(b.period) || a.product_family.localeCompare(b.product_family) || b.net_revenue - a.net_revenue);
}

export async function readHomeGameDates(): Promise<Set<string>> {
  const [rows] = await getBigQueryClient().query({
    query: `SELECT DISTINCT CAST(Data AS STRING) AS day FROM \`${GAMEDAY_TABLE}\` WHERE Data >= DATE '${XSHOP_MONTHLY_FROM}'`,
  });
  return new Set(rows.map((row: { day: string }) => row.day).filter(Boolean));
}

const DDL = `CREATE TABLE IF NOT EXISTS \`${XSHOP_MONTHLY_TABLE}\` (
  period DATE NOT NULL OPTIONS(description='First day of the month (Europe/Rome order date)'),
  product_family STRING NOT NULL OPTIONS(description='Portal product family (Apparel, Game Jerseys, Accessories, Bundles, Experiences & Services, Unclassified)'),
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
const VIEW = `CREATE OR REPLACE VIEW \`${XSHOP_MONTHLY_FAMILY_VIEW}\` AS
SELECT period, product_family, SUM(units) AS units, SUM(net_revenue) AS net_revenue, SUM(gameday_tagged_net) AS gameday_tagged_net, MAX(refreshed_at) AS refreshed_at
FROM \`${XSHOP_MONTHLY_TABLE}\` GROUP BY period, product_family`;
let tableReady: Promise<unknown> | null = null;

/** Replaces every row of the given months in one transaction (months with no sales end up empty). */
export async function writeXShopSalesMonthly(periods: string[], rows: XShopMonthlyRow[]): Promise<void> {
  if (!periods.length) return;
  const bq = getBigQueryClient();
  tableReady ??= bq.query({ query: DDL, location: 'EU' }).then(() => bq.query({ query: VIEW, location: 'EU' }))
    .catch(error => { tableReady = null; throw error; });
  await tableReady;
  const query = `BEGIN TRANSACTION;
DELETE FROM \`${XSHOP_MONTHLY_TABLE}\` WHERE period IN UNNEST(ARRAY(SELECT DATE(p) FROM UNNEST(@periods) p));
INSERT INTO \`${XSHOP_MONTHLY_TABLE}\` (period, product_family, product_id, product_name, sku, units, net_revenue, gameday_tagged_net, channel, refreshed_at)
SELECT DATE(r.period), r.family, r.product_id, r.name, r.sku, r.units, CAST(r.net AS NUMERIC), CAST(r.gameday AS NUMERIC), r.channel, CURRENT_TIMESTAMP() FROM UNNEST(@rows) r;
COMMIT TRANSACTION;`;
  const rowType = { period: 'STRING', family: 'STRING', product_id: 'STRING', name: 'STRING', sku: 'STRING', units: 'INT64', net: 'STRING', gameday: 'STRING', channel: 'STRING' };
  await bq.query({
    query, location: 'EU',
    params: { periods, rows: rows.map(row => ({ period: row.period, family: row.product_family, product_id: row.product_id, name: row.product_name,
      sku: row.sku, units: row.units, net: row.net_revenue.toFixed(2), gameday: row.gameday_tagged_net.toFixed(2), channel: row.channel })) },
    types: { periods: ['STRING'], rows: [rowType] },
  });
}

/** Runs after every committed XShop refresh; a failure is logged and never fails the refresh. */
export async function syncXShopSalesMonthly(orders: MerchOrder[], products: MerchProduct[]): Promise<XShopMonthlyRow[] | null> {
  try {
    const periods = feedPeriods();
    const rows = summariseXShopMonthly(orders, products, await readHomeGameDates());
    await writeXShopSalesMonthly(periods, rows);
    console.log(`XShop monthly sales written to BigQuery: ${rows.length} product rows, ${periods[0]} to ${periods.at(-1)}`);
    return rows;
  } catch (error) {
    console.error('XShop monthly sales could not be written to BigQuery:', error instanceof Error ? error.message : 'unknown error');
    return null;
  }
}
