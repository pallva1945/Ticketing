import { getBigQueryClient } from '../src/services/bigQueryService';
import { treatmentOf, type XShopProductMap } from '../src/utils/xshopTreatments';
import { readXShopProductMap } from './xshopProductMap';
import { TABLES } from './xshopBigQuerySchema';

// Only non-personal fields. Use the same variation-over-parent priority as the inventory UI.
const inventorySql = `WITH catalogue AS (
 SELECT name, v FROM \`${TABLES.products}\`, UNNEST(IF(ARRAY_LENGTH(JSON_QUERY_ARRAY(variations))>0,JSON_QUERY_ARRAY(variations),[payload])) v WHERE NOT deleted
) SELECT name, JSON_VALUE(v,'$.sku') sku, JSON_VALUE(v,'$.id') id,
 ARRAY_TO_STRING(ARRAY(SELECT JSON_VALUE(a,'$.option') FROM UNNEST(JSON_QUERY_ARRAY(v,'$.attributes')) a), ' / ') variant,
 SAFE_CAST(JSON_VALUE(v,'$.stock_quantity') AS INT64) units,
 SAFE_CAST(JSON_VALUE(v,'$.price') AS FLOAT64) price,
 SAFE_CAST(JSON_VALUE(v,'$.cost_of_goods_sold.total_value') AS FLOAT64) cost FROM catalogue ORDER BY name,sku`;

// Use the portal's net quantity (after item returns). Never add the separate
// before-refund accounting lines or count the same order item twice.
const salesSql = `SELECT FORMAT_DATE('%Y-%m',l.period) AS month, l.product_name AS name,l.units,
 l.line_type='unsplit' AS unsplit, o.total=0 AND o.refunded=0 AS giveaway,
 SAFE_CAST(JSON_VALUE(o.line_items[l.line_index],'$.quantity') AS INT64) AS original,
 SAFE_CAST(JSON_VALUE(o.line_items[l.line_index],'$.cost_of_goods_sold.value') AS FLOAT64) AS cost
 FROM \`${TABLES.lines}\` l JOIN \`${TABLES.orders}\` o USING(order_id)
 WHERE o.counted AND NOT l.pending AND l.line_type IN ('product','unsplit') AND l.units>0
 AND l.period BETWEEN DATE_TRUNC(DATE_SUB(CURRENT_DATE('Europe/Rome'), INTERVAL 6 MONTH), YEAR)+INTERVAL 6 MONTH AND CURRENT_DATE('Europe/Rome')`;

type Stock = {name:string; id:string; sku:string; variant:string; units:number|null; price:number|null; cost:number|null};
type Sale = {month:string; name:string; units:number; original:number|null; giveaway:boolean; unsplit:boolean; cost:number|null};
const cents = (value:number) => Math.round(value*100);
export function costReport(stock:Stock[], sales:Sale[], map:XShopProductMap) {
  const merchandise = (name:string) => treatmentOf(name,map)==='merchandise';
  const inventory = stock.filter(s=>merchandise(s.name)).map(s=>({...s,cost:s.cost && s.cost>0?s.cost:null}));
  const months = new Map<string,{month:string; sold:number; covered:number; cost:number; gifts:number; giftCost:number; giftCovered:number; unresolved:number}>();
  for (const s of sales) {
    if (!s.unsplit && !merchandise(s.name)) continue;
    const row = months.get(s.month) ?? {month:s.month,sold:0,covered:0,cost:0,gifts:0,giftCost:0,giftCovered:0,unresolved:0};
    months.set(s.month,row);
    if (s.unsplit) {row.unresolved+=s.units;continue;}
    row[s.giveaway?'gifts':'sold']+=s.units;
    // Woo sends the whole line cost, not a unit price. Zero/absent is unverified.
    if (!s.original || s.original<s.units || !s.cost || s.cost<=0) continue;
    row[s.giveaway?'giftCovered':'covered']+=s.units;
    row[s.giveaway?'giftCost':'cost']+=cents(s.cost*s.units/s.original);
  }
  const positive = inventory.filter(s=>s.units!=null && s.units>0);
  return {inventory, units:positive.reduce((sum,r)=>sum+r.units!,0),
    missing:positive.reduce((sum,r)=>sum+(r.cost==null?r.units!:0),0),
    value:positive.reduce((sum,r)=>sum+cents((r.cost??0)*r.units!),0)/100,
    negative:inventory.filter(r=>r.units!=null && r.units<0).length,
    untracked:inventory.filter(r=>r.units==null).length,
    months:[...months.values()].sort((a,b)=>a.month.localeCompare(b.month)).map(r=>({...r,cost:r.cost/100,giftCost:r.giftCost/100}))};
}
export async function fetchXShopCosts() {
  const read = async (query:string)=>(await getBigQueryClient().query({query,location:'EU'}))[0];
  const [stock,sales,{map},[stamp]]=await Promise.all([read(inventorySql),read(salesSql),readXShopProductMap(),
    read('SELECT MAX(synced_through) AS ts FROM `ticketing-migration.ticketing_migration.xshop_merch_sync`')]);
  if (!stock.length || !stamp?.ts) throw new Error('No XShop catalogue');
  return {...costReport(stock as Stock[],sales as Sale[],map),syncedAt:stamp.ts.value};
}
