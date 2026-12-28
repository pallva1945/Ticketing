import { getBigQueryClient } from '../src/services/bigQueryService';
import type { MerchandisingData } from '../src/types/merchandising';
import { TABLES } from './xshopBigQuerySchema';
import { mapXShopOrder, mapXShopProduct } from './xshopMapping';
import { validateXShopSnapshot } from './xshopSnapshotCache';
import { buildMerchCustomers } from '../src/utils/merchandisingCustomers';

// Only advance this watermark after the API read AND warehouse upload succeeded.
// A page visit, cache rebuild or read of an old production database is not an API sync.
const watermark = 'ticketing-migration.ticketing_migration.xshop_merch_sync';
export async function markSharedSync(through: string) {
  if (!Number.isFinite(Date.parse(through))) throw new Error('Invalid XShop sync time');
  await getBigQueryClient().query({location: 'EU', params: { through }, query: `
    CREATE TABLE IF NOT EXISTS \`${watermark}\` (synced_through TIMESTAMP);
    MERGE \`${watermark}\` t USING (SELECT TIMESTAMP(@through) AS ts) s ON TRUE
    WHEN MATCHED AND s.ts > t.synced_through THEN UPDATE SET synced_through=s.ts
    WHEN NOT MATCHED THEN INSERT (synced_through) VALUES(s.ts);`});
}

// Project only sales fields from the existing underlying club tables. The finance views
// alone lack the original line tax/discount and refund references required by mapXShopOrder.
// Do not fetch customer fields, free-text notes, personalisation or entire JSON payloads.
const fields = (alias: string, names: string) => names.split(' ').map(k => `JSON_VALUE(${alias}, '$.${k}') AS ${k}`).join(', ');
const moneyLines = (path: string) => `ARRAY(SELECT AS STRUCT ${fields('x','total total_tax')} FROM UNNEST(JSON_QUERY_ARRAY(${path})) x)`;
const salesSQL = `SELECT order_id, counted, CAST(net_after_refunds AS FLOAT64) AS net,
  TO_JSON_STRING(STRUCT(${fields('payload','id number date_created_gmt date_modified_gmt date_paid_gmt status created_via currency payment_method payment_method_title total total_tax shipping_total shipping_tax')},
    prices_include_tax, ARRAY(SELECT AS STRUCT ${fields('m','key value')} FROM UNNEST(JSON_QUERY_ARRAY(meta_data)) m
      WHERE JSON_VALUE(m,'$.key') IN ('_shopify_order_number','_shopify_financial_status')) AS meta_data,
    ARRAY(SELECT AS STRUCT ${fields('x','id name sku quantity total total_tax subtotal subtotal_tax')}, JSON_QUERY(x,'$.product_id') AS product_id
      FROM UNNEST(JSON_QUERY_ARRAY(line_items)) x WITH OFFSET i ORDER BY i) AS line_items,
    ${moneyLines('shipping_lines')} AS shipping_lines, ${moneyLines('fee_lines')} AS fee_lines,
    ARRAY(SELECT AS STRUCT ${fields('r','id total')} FROM UNNEST(JSON_QUERY_ARRAY(payload,'$.refunds')) r) AS refunds
  )) AS sale,
  TO_JSON_STRING(ARRAY(SELECT AS STRUCT ${fields('r','id date_created_gmt amount total')},
    ARRAY(SELECT AS STRUCT ${fields('x','quantity total total_tax')}, ARRAY(SELECT AS STRUCT ${fields('m','key value')}
      FROM UNNEST(JSON_QUERY_ARRAY(x,'$.meta_data')) m WHERE JSON_VALUE(m,'$.key')='_refunded_item_id') AS meta_data
      FROM UNNEST(JSON_QUERY_ARRAY(r,'$.line_items')) x) AS line_items,
    ${moneyLines("r,'$.shipping_lines'")} AS shipping_lines, ${moneyLines("r,'$.fee_lines'")} AS fee_lines,
    ARRAY(SELECT AS STRUCT ${fields('x','tax_total shipping_tax_total')} FROM UNNEST(JSON_QUERY_ARRAY(r,'$.tax_lines')) x) AS tax_lines
    FROM UNNEST(JSON_QUERY_ARRAY(refunds)) r)) AS details
  FROM \`${TABLES.orders}\` ORDER BY SAFE_CAST(order_id AS INT64)`;
const productSQL = `SELECT TO_JSON_STRING(STRUCT(product_id AS id, name, status, sku, price, stock_quantity,
  categories, images, attributes, JSON_QUERY(payload,'$.brands') AS brands, variations)) AS product
  FROM \`${TABLES.products}\` WHERE NOT deleted ORDER BY product_id`;

type Row = Record<string, any>;
export function sharedSnapshot(sales: Row[], products: Row[], syncedAt: string, local?: MerchandisingData): MerchandisingData {
  if (!sales.length || !products.length || !Number.isFinite(Date.parse(syncedAt))) throw new Error('Incomplete XShop warehouse read');
  const known = new Map(local?.orders.map(o => [o.id, o]));
  const seen = new Set<string>();
  let latestOrderAt = '';
  const orders = sales.flatMap(row => {
    const raw = JSON.parse(row.sale);
    if (!raw.id || raw.id !== row.order_id || seen.has(raw.id)) throw new Error('Invalid shared order ID');
    seen.add(raw.id);
    if (raw.date_created_gmt) {
      const date = new Date(raw.date_created_gmt.replace(/Z?$/, 'Z')).toISOString();
      if (date > latestOrderAt) latestOrderAt = date;
    }
    if (!row.counted) return [];
    const order = mapXShopOrder(raw, JSON.parse(row.details));
    if (row.net == null || Math.abs(order.totalPrice - order.totalTax - row.net) > 0.005) throw new Error('Shared XShop order does not reconcile');
    // Keep existing local customer links and giveaway annotations; never transfer them via the bridge.
    const prev = known.get(order.id);
    if (prev) Object.assign(order, { customerName: prev.customerName, customerEmail: prev.customerEmail,
      tags: prev.tags, giveawayAuthorizedBy: prev.giveawayAuthorizedBy, giveawayReason: prev.giveawayReason });
    return [order];
  });
  if (!orders.length || !latestOrderAt) throw new Error('Empty shared XShop snapshot');
  const result: MerchandisingData = {
    source: 'XShop', complete: true, sharedFeed: true, latestOrderAt, syncedAt,
    lastUpdated: new Date().toISOString(), sourceOrderCount: sales.length, excludedOrderCount: sales.length-orders.length,
    orders, customers: buildMerchCustomers(local?.customers ?? [], orders), products: products.map(row => {
      const p = JSON.parse(row.product);
      return mapXShopProduct(p, p.variations ?? []);
    }),
  };
  validateXShopSnapshot(result);
  return result;
}

export async function readSharedXShop(local?: MerchandisingData) {
  const read = async (query: string) => (await getBigQueryClient().query({query, location: 'EU', useQueryCache: false}))[0];
  const [marker] = await read(`SELECT MAX(synced_through) AS ts FROM \`${watermark}\``);
  const [sales, products] = await Promise.all([read(salesSQL), read(productSQL)]);
  return sharedSnapshot(sales, products, marker?.ts?.value, local);
}
