import { getBigQueryClient } from '../src/services/bigQueryService';
import { compileProductMap, type XShopProductMap, type XShopProductMapRule } from '../src/utils/xshopTreatments';

/** Luis's product split (regex → treatment), kept in BigQuery; never stored in the app. 10-minute cache. */
export const XSHOP_PRODUCT_MAP_TABLE = 'ticketing-migration.finance.xshop_product_map';
const TTL_MS = 10 * 60 * 1000;
let cached: { at: number; rules: XShopProductMapRule[]; map: XShopProductMap } | null = null;
let pending: Promise<{ rules: XShopProductMapRule[]; map: XShopProductMap }> | null = null;

export async function readXShopProductMap(): Promise<{ rules: XShopProductMapRule[]; map: XShopProductMap }> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached;
  pending ??= (async () => {
    const [rows] = await getBigQueryClient().query({ location: 'EU',
      query: `SELECT ord, pattern, treatment FROM \`${XSHOP_PRODUCT_MAP_TABLE}\` ORDER BY ord` });
    const rules = rows.map((row: XShopProductMapRule) => ({ ord: Number(row.ord), pattern: String(row.pattern), treatment: String(row.treatment) }));
    const map = compileProductMap(rules);
    cached = { at: Date.now(), rules, map };
    return cached;
  })().finally(() => { pending = null; });
  return pending;
}
