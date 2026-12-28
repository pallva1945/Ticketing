-- The scheduled sheet import still owns gameday_db. Never write back to it.
CREATE OR REPLACE VIEW `ticketing-migration.ticketing_migration.gameday_xshop_v1` AS
WITH mapped AS (
 SELECT DATE(l.event_rome) AS day,l.net_revenue,m.treatment
 FROM `ticketing-migration.ticketing_migration.xshop_order_lines` l
 JOIN `ticketing-migration.ticketing_migration.xshop_orders` o USING(order_id)
 JOIN `ticketing-migration.finance.xshop_product_map` m
 ON REGEXP_CONTAINS(LOWER(IF(l.line_type='unsplit','(order total not split by product)',l.product_name)),m.pattern)
 WHERE o.counted AND o.created_via='xshop-pos' AND NOT l.pending
 AND l.line_type IN ('product','unsplit') AND l.period >= '2026-07-01'
 QUALIFY ROW_NUMBER() OVER(PARTITION BY l.order_id,l.seq ORDER BY m.ord)=1
), sales AS (
 SELECT day, CAST(SUM(net_revenue) AS FLOAT64) AS net FROM mapped WHERE treatment='merchandise' GROUP BY day
), games AS (
 SELECT g.*, Data BETWEEN '2026-07-01' AND CURRENT_DATE('Europe/Rome') AS use_pos,
 COUNT(DISTINCT Game_ID) OVER(PARTITION BY Data) AS fixtures,
 COALESCE(net,0) AS merch
 FROM `ticketing-migration.ticketing_migration.gameday_db` g LEFT JOIN sales ON day=g.Data
), amounts AS (
 SELECT *, ROUND(COALESCE(Total,0)-COALESCE(Merch_eur,0)+merch,2) AS adjusted FROM games
)
SELECT * EXCEPT(use_pos,fixtures,merch,adjusted) REPLACE(
 IF(use_pos,IF(fixtures>1 AND merch<>0,ERROR('Multiple fixtures on one POS date'),merch),Merch_eur) AS Merch_eur,
 IF(use_pos,adjusted,Total) AS Total,
 IF(use_pos,SAFE_DIVIDE(merch,Total_num),Merch_Avg) AS Merch_Avg,
 IF(use_pos,SAFE_DIVIDE(merch,adjusted),Merch_pct) AS Merch_pct,
 IF(use_pos,SAFE_DIVIDE(Tix_eur,adjusted),Tix_pct) AS Tix_pct,
 IF(use_pos,SAFE_DIVIDE(Hospitality_eur,adjusted),Hospitality_pct) AS Hospitality_pct,
 IF(use_pos,SAFE_DIVIDE(Park_eur,adjusted),Park_pct) AS Park_pct,
 IF(use_pos,SAFE_DIVIDE(F_B_eur,adjusted),F_B_pct) AS F_B_pct,
 IF(use_pos,SAFE_DIVIDE(Sponsorship,adjusted),Sponsorship_pct) AS Sponsorship_pct,
 IF(use_pos,SAFE_DIVIDE(TV,adjusted),TV_pct) AS TV_pct,
 IF(use_pos,SAFE_DIVIDE(Exp_eur,adjusted),Exp_pct) AS Exp_pct)
FROM amounts;
