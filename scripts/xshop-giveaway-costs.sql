-- EU. Bootstrap only: edit the live reference table, never replace its curated rules on rerun.
CREATE TABLE IF NOT EXISTS `ticketing-migration.ticketing_migration.xshop_reference_costs` AS
SELECT priority, pattern, CAST(unit_cost AS NUMERIC) unit_cost, note FROM UNNEST([
 STRUCT(10 AS priority, r'^(giveaway - t-shirt (bianco|rosso|librizzi|assui|nero)|t-shirt celebrativa 80°)' AS pattern, '8.80' AS unit_cost, 'T-shirt 25/26' AS note),
 (20, r'^polo travel bianca', '30.00', 'Stima debole: prezzo netto e margine medio Apparel. Confermare il costo.'),
 (30, r'^t shirt staff nera', '14.00', 'T SHIRT STAFF ROSSA'),
 (40, r'^(giveaway - )?[123]\^ canotta', '26.40', 'Canotta 25/26'),
 (50, r'^giveaway - sciarpa( 80 biancorossa)?', '7.60', 'Sciarpa'),
 (60, r'^ball - pallone', '6.50', 'Mini Ball'),
 (70, r'^giveaway - cappellino macron outlet', '8.50', 'Cappellino Macron outlet'),
 (80, r'^giveaway - portachiavi roosters', '1.35', 'Portachiavi Roosters'),
 (90, r'^(tazza 80°|giveaway - tazza nera)', '2.00', 'Tazza'),
 (100, r'^(borraccia nera|giveaway - borraccia)', '9.00', 'Borraccia'),
 (110, r'^giveaway - felpa nera', '25.00', 'Felpa nera'),
 (120, r'^giveaway - polo', '12.30', 'Polo'),
 (130, r'^magnete', '2.10', 'Magnete'), (140, r'^penna', '1.50', 'Penna'),
 (150, r'^portafoglio', '6.00', 'Portafoglio'),
 (160, r'^(articolo personalizzato|personalizzazione)', '10.00', 'Personalizzazione')
]);

-- Preserve the original view for existing consumers. Classify exceptions before pricing.
CREATE OR REPLACE VIEW `ticketing-migration.ticketing_migration.xshop_line_costs_v2` AS
WITH baskets AS (
 SELECT order_id, LOGICAL_OR(REGEXP_CONTAINS(LOWER(product_name),r'birthday|compleanno')) birthday
 FROM `ticketing-migration.ticketing_migration.xshop_order_lines` GROUP BY order_id
), annotations AS (
 SELECT order_id, EXISTS(SELECT 1 FROM UNNEST(staff_notes) note WHERE REGEXP_CONTAINS(LOWER(note),r'birthday|compleanno')) birthday,
   (SELECT UPPER(TRIM(REGEXP_EXTRACT(note,r'(?i)^\s*DIP\s*:\s*(.+)$'))) FROM UNNEST(staff_notes) note WITH OFFSET pos
    WHERE REGEXP_CONTAINS(note,r'(?i)^\s*DIP\s*:') ORDER BY pos DESC LIMIT 1) department
 FROM `ticketing-migration.ticketing_migration.xshop_order_notes`
), classified AS (
 SELECT l.*, CASE
  WHEN NOT l.gift THEN 'sale'
  WHEN l.order_id='9057' AND REGEXP_CONTAINS(LOWER(o.coupon_codes),r'(^|,\s*)test01(\s*,|$)') THEN 'test'
  WHEN l.order_id='3723' AND STARTS_WITH(LOWER(l.product_name),'vb - scud hd pv 7x5') THEN 'internal'
  WHEN STARTS_WITH(LOWER(l.product_name),'carta regalo digitale') THEN 'gift_card'
  WHEN STARTS_WITH(LOWER(l.product_name),'pre-game warm up silver') THEN 'experience'
  WHEN (b.birthday OR n.birthday) AND REGEXP_CONTAINS(LOWER(l.product_name),r'canott|jersey|maglia|shirt|divisa') THEN 'experience'
  ELSE 'merchandise' END AS kind,
  IF(n.department IN ('MARKETING','BOARD','TEAM OPS','SPONSOR','SPONSORSHIP','ALTRO','TICKETING','MERCHANDISING','COMMERCIALE','MEDIA','CORPORATE'), n.department,NULL) department,
  SAFE_CAST(JSON_VALUE(o.line_items[t.line_index],'$.subtotal') AS NUMERIC) subtotal
 FROM `ticketing-migration.ticketing_migration.xshop_line_costs_v1` l
 JOIN `ticketing-migration.ticketing_migration.xshop_orders` o USING(order_id)
 JOIN `ticketing-migration.ticketing_migration.xshop_order_lines` t USING(order_id,seq)
 LEFT JOIN baskets b USING(order_id) LEFT JOIN annotations n USING(order_id)
), priced AS (
 SELECT c.*,r.unit_cost,r.note
 FROM classified c LEFT JOIN `ticketing-migration.ticketing_migration.xshop_reference_costs` r
 ON c.kind='merchandise' AND c.cost IS NULL AND c.source='missing' AND r.unit_cost>0
 AND REGEXP_CONTAINS(LOWER(TRIM(c.product_name)),r.pattern)
 QUALIFY ROW_NUMBER() OVER(PARTITION BY order_id,seq ORDER BY r.priority,r.pattern,r.unit_cost)=1
)
SELECT * EXCEPT(unit_cost,note,subtotal,department) REPLACE(
 kind='merchandise' AS gift, IF(unit_cost IS NULL,source,'reference') AS source,
 COALESCE(cost,ROUND(unit_cost*units,2)) AS cost),
 note reference_note, IF(kind='gift_card',COALESCE(NULLIF(subtotal,0),SAFE_CAST(REGEXP_EXTRACT(product_name,r'€\s*(\d+)') AS NUMERIC)*units),NULL) nominal,
 IF(kind='merchandise',department,NULL) department
FROM priced;
