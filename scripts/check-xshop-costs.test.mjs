import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { summarize, stockTotals } from '../src/utils/merchCosts.ts';
import { SalesCosts } from '../src/components/merchCosts/SalesCosts.tsx';
import { StockCosts } from '../src/components/merchCosts/StockCosts.tsx';
import { fetchXShopCosts } from '../server/xshopCosts.ts';
import { getBigQueryClient } from '../src/services/bigQueryService.ts';
import { readSharedXShop } from '../server/xshopShared.ts';
import { readXShopProductMap } from '../server/xshopProductMap.ts';
import { scopeOrdersToTreatment } from '../src/utils/xshopTreatments.ts';
import { buildMerchFamilyRevenue } from '../src/utils/merchandisingFamilies.ts';
const line = {
  name: 'Shirt',
  month: '2026-12',
  product: 'id:1',
  units: 3,
  net: 60,
  cost: 36,
  source: 'recorded',
  gift: false,
};
test('margin excludes unknown sales and gift costs, even on a paid order', () => {
  const [s] = summarize([
    line,
    { ...line, cost: 40, source: 'estimated' },
    { ...line, cost: null, source: 'missing' },
    { ...line, gift: true, net: 0 },
  ]);
  assert.deepEqual([s.net, s.units, s.cost, s.margin, s.gifts, s.giftRecorded], [18000, 9, 7600, 4400, 3, 3600]);
  assert.equal(s.rate, 4400 / 12000);
  const [missing] = summarize([{ ...line, cost: null, source: 'missing' }]);
  assert.deepEqual([missing.cost, missing.margin, missing.rate], [null, null, null]);
});
test('stock excludes negative, untracked and unpriced units from potential margin', () => {
  const row = { name: 'Shirt', units: 3, cost: 12, price: 40 };
  const r = stockTotals([
    row,
    { ...row, cost: null },
    { ...row, units: null },
    { ...row, units: -1 },
    { ...row, price: null },
  ]);
  assert.deepEqual(
    [r.units, r.missingUnits, r.cost, r.retail, r.potential, r.untracked, r.negative.length, r.unpriced],
    [9, 3, 7200, 24000, 8400, 1, 1, 3],
  );
});
test('live views: no duplicated lines, historical line cost is prorated once and fallback is variant before parent', async () => {
  const [[result]] = await getBigQueryClient().query({
    location: 'EU',
    query: `WITH checks AS (
 SELECT l.order_id,l.seq,l.source,l.cost,l.units,l.unsplit,
 SAFE_CAST(JSON_VALUE(o.line_items[raw.line_index],'$.quantity') AS INT64) orig,
 SAFE_CAST(JSON_VALUE(o.line_items[raw.line_index],'$.cost_of_goods_sold.value') AS NUMERIC) historical,
 SAFE_CAST(JSON_VALUE(v,'$.cost_of_goods_sold.total_value') AS NUMERIC) child,
 SAFE_CAST(JSON_VALUE(p.payload,'$.cost_of_goods_sold.total_value') AS NUMERIC) parent
 FROM ticketing_migration.xshop_line_costs_v1 l JOIN ticketing_migration.xshop_order_lines raw USING(order_id,seq) JOIN ticketing_migration.xshop_orders o USING(order_id)
 LEFT JOIN ticketing_migration.xshop_products p ON p.product_id=l.product_id AND NOT p.deleted
 LEFT JOIN UNNEST(JSON_QUERY_ARRAY(p.variations)) v ON JSON_VALUE(v,'$.id')=l.variation_id
 WHERE l.period>='2026-07-01')
 SELECT COUNT(*)-COUNT(DISTINCT STRUCT_ID) duplicates,COUNTIF(cost IS DISTINCT FROM CASE
 WHEN units<=0 OR unsplit THEN NULL WHEN historical>0 AND orig>=units THEN ROUND(historical*units/orig,2)
 WHEN child>0 THEN ROUND(child*units,2) WHEN parent>0 THEN ROUND(parent*units,2) END) bad
 FROM (SELECT *,FORMAT('%s:%d',order_id,seq) STRUCT_ID FROM checks)`,
  });
  assert.deepEqual(result, { duplicates: 0, bad: 0 });
});
test('live: shared cost totals match page net sales, grouped totals, no personal fields and render both reports', async () => {
  const [{ inventory, lines }, s, { map }] = await Promise.all([
    fetchXShopCosts(),
    readSharedXShop(),
    readXShopProductMap(),
  ]);
  const orders = scopeOrdersToTreatment(
    s.orders.filter((o) => o.processedAt >= '2026-06-30T22:00:00Z'),
    map,
    'merchandise',
  );
  const ids = new Set(orders.map((o) => o.id));
  assert.ok(lines.every((r) => ids.has(r.orderId) && (r.cost == null) === (r.source === 'missing')));
  for (const r of [...lines, ...inventory])
    assert.ok(!Object.keys(r).some((k) => /customer|email|address|phone|buyer/i.test(k)));
  const [total] = summarize(lines);
  assert.equal(total.net / 100, buildMerchFamilyRevenue(orders, s.products).total);
  for (const k of ['month', 'family', 'channel', 'product']) {
    const groups = summarize(lines, (r) => r[k]);
    for (const col of ['net', 'margin', 'cost', 'actualCost', 'estimateCost', 'missing', 'gifts'])
      assert.equal(
        groups.reduce((n, g) => n + (g[col] || 0), 0),
        total[col],
      );
  }
  const sales = renderToStaticMarkup(React.createElement(SalesCosts, { lines, it: false }));
  const stock = renderToStaticMarkup(React.createElement(StockCosts, { items: inventory, it: false }));
  assert.match(sales, /Estimated \(current cost\)/);
  assert.match(sales, /Product margins/);
  assert.match(stock, /Errors: negative stock/);
  assert.doesNotMatch(sales + stock, /NaN|Infinity/);
});
