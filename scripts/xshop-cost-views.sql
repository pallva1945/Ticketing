-- Run in ticketing-migration, EU. Product and line amounts in EUR, excluding VAT.
-- XShop retail prices include standard Italian VAT; purchase costs are net.
CREATE OR REPLACE VIEW `ticketing-migration.ticketing_migration.xshop_catalogue_costs_v1` AS
WITH expanded AS (
 SELECT product_id, name, product_family, tax_status, tax_class, payload,
   v, ARRAY_LENGTH(JSON_QUERY_ARRAY(variations)) > 0 AS variable
 FROM `ticketing-migration.ticketing_migration.xshop_products`,
 UNNEST(IF(ARRAY_LENGTH(JSON_QUERY_ARRAY(variations))>0, JSON_QUERY_ARRAY(variations), [payload])) v
 WHERE NOT deleted
), prices AS (
 SELECT product_id, name, product_family, JSON_VALUE(v,'$.id') AS id,
   JSON_VALUE(v,'$.sku') AS sku,
   IF(variable, ARRAY_TO_STRING(ARRAY(SELECT JSON_VALUE(a,'$.option') FROM UNNEST(JSON_QUERY_ARRAY(v,'$.attributes')) a), ' / '), '') AS variant,
   SAFE_CAST(JSON_VALUE(v,'$.stock_quantity') AS INT64) AS units,
   SAFE_CAST(JSON_VALUE(v,'$.price') AS NUMERIC) / CASE WHEN tax_status='none' THEN 1 WHEN tax_status='taxable' AND COALESCE(tax_class,'')='' THEN NUMERIC '1.22' END AS price,
   SAFE_CAST(JSON_VALUE(payload,'$.cost_of_goods_sold.total_value') AS NUMERIC) AS parent_cost,
   SAFE_CAST(JSON_VALUE(v,'$.cost_of_goods_sold.total_value') AS NUMERIC) AS variant_cost
 FROM expanded
)
SELECT * EXCEPT(variant_cost), CASE WHEN variant_cost>0 THEN variant_cost WHEN parent_cost>0 THEN parent_cost END AS cost
FROM prices;

CREATE OR REPLACE VIEW `ticketing-migration.ticketing_migration.xshop_line_costs_v1` AS
WITH parents AS (
 SELECT product_id, ANY_VALUE(name) AS name, MAX(parent_cost) AS parent_cost
 FROM `ticketing-migration.ticketing_migration.xshop_catalogue_costs_v1` GROUP BY product_id
), raw_lines AS (
 SELECT l.order_id, l.seq, l.period, l.product_id, l.product_name, l.variation_id, l.product_family,
   l.line_type='unsplit' AS unsplit, l.units, l.net_revenue,
   CASE WHEN o.created_via='xshop-pos' THEN IF(g.day IS NULL,'shop','arena')
     WHEN o.created_via IN ('admin','dsgn_asta') THEN 'staff'
     WHEN o.created_via='shopify-import' THEN 'imported'
     WHEN o.created_via='checkout' THEN 'online' ELSE 'other' END AS channel,
   SAFE_CAST(JSON_VALUE(o.line_items[l.line_index],'$.quantity') AS INT64) AS original,
   SAFE_CAST(JSON_VALUE(o.line_items[l.line_index],'$.cost_of_goods_sold.value') AS NUMERIC) AS recorded,
   p.name AS catalogue_name, COALESCE(v.cost,IF(p.parent_cost>0,p.parent_cost,NULL)) AS current_cost
 FROM `ticketing-migration.ticketing_migration.xshop_order_lines` l
 JOIN `ticketing-migration.ticketing_migration.xshop_orders` o USING(order_id)
 LEFT JOIN parents p ON p.product_id=l.product_id
 LEFT JOIN `ticketing-migration.ticketing_migration.xshop_catalogue_costs_v1` v ON v.product_id=l.product_id AND v.id=l.variation_id
 LEFT JOIN (SELECT DISTINCT DATE(Data) AS day FROM `ticketing-migration.ticketing_migration.gameday_db`) g ON g.day=DATE(l.event_rome)
 WHERE o.counted AND NOT l.pending AND l.line_type IN ('product','unsplit') AND (l.units>0 OR l.net_revenue!=0)
), classified AS (
 SELECT *, CASE WHEN unsplit OR units<=0 THEN 'missing'
   WHEN recorded>0 AND original>=units THEN 'recorded'
   WHEN current_cost>0 THEN 'estimated' ELSE 'missing' END AS source
 FROM raw_lines
)
SELECT * EXCEPT(recorded,original,current_cost), net_revenue=0 AND NOT unsplit AS gift,
 ROUND(CASE source WHEN 'recorded' THEN recorded*units/original WHEN 'estimated' THEN current_cost*units END,2) AS cost
FROM classified;
