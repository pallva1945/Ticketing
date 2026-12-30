import { experienceShirtSQL } from './xshopBirthday';
import { createReadCache } from './sectionDataStatus';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { treatmentOf } from '../src/utils/xshopTreatments';
import { resolvedFamily } from '../src/utils/merchandisingFamilies';
import type { CostData, CostLine, StockItem } from '../src/utils/merchCosts';
import { readXShopProductMap } from './xshopProductMap';

// The two XShop views are defined in scripts/xshop-cost-views.sql. Never send
// order payloads or Finance ledger data to the merchandising client.
const inventorySql = `SELECT name, id, sku, variant, product_family AS family, units,
 CAST(price AS FLOAT64) price, CAST(cost AS FLOAT64) cost
 FROM \`ticketing-migration.ticketing_migration.xshop_catalogue_costs_v1\` ORDER BY name,sku`;
const salesSql = `SELECT order_id AS orderId, FORMAT_DATE('%Y-%m',period) AS month,
 product_id AS product, product_name AS name, catalogue_name AS title, product_family AS family,
 channel, units, CAST(net_revenue AS FLOAT64) net, CAST(cost AS FLOAT64) cost, source, gift, unsplit
 FROM \`ticketing-migration.ticketing_migration.xshop_line_costs_v1\` l
 WHERE NOT (${experienceShirtSQL}) AND period BETWEEN '2026-07-01' AND LEAST(CURRENT_DATE('Europe/Rome'), DATE '2027-06-30') ORDER BY period,order_id,seq`;

export async function fetchXShopCosts(): Promise<CostData> {
  const read = async (query: string) => (await getBigQueryClient().query({ query, location: 'EU' }))[0];
  const [stock, sales, { map }, [stamp]] = await Promise.all([
    read(inventorySql),
    read(salesSql),
    readXShopProductMap(),
    read('SELECT MAX(synced_through) AS ts FROM `ticketing-migration.ticketing_migration.xshop_merch_sync`'),
  ]);
  if (!stock.length || !stamp?.ts) throw new Error('No XShop catalogue');
  const merchandise = (r: { name: string }) => treatmentOf(r.name, map) === 'merchandise';
  const inventory = (stock as StockItem[])
    .filter(merchandise)
    .map((r) => ({ ...r, family: resolvedFamily(r.family, r.name) }));
  const lines = (sales as (CostLine & { title: string })[])
    .filter((r) => r.unsplit || merchandise(r))
    .map(({ title, ...r }) => ({
      ...r,
      family: resolvedFamily(r.family, r.name),
      name: title || r.name,
      product: r.unsplit ? 'unsplit' : r.product && r.product !== '0' ? `id:${r.product}` : `name:${r.name}`,
    }));
  if (!inventory.length || !lines.length) throw new Error('Incomplete merchandising data');
  return { inventory, lines, syncedAt: stamp.ts.value };
}

// Both authorized endpoints share one in-flight request and one cached generation.
export const costsCache = createReadCache(fetchXShopCosts, Date.now, 600_000, 5_000);
