import assert from 'node:assert/strict';
import test from 'node:test';
import { compileProductMap, treatmentOf, scopeOrdersToTreatment, netByTreatment, shippingByMonth, UNSPLIT_PRODUCT_NAME, COUNTED_ELSEWHERE } from '../src/utils/xshopTreatments.ts';
import { periodOf } from '../src/utils/corpVerticals.ts';
import { mapXShopOrder, mapPendingOrder, isPendingPaymentOrder } from '../server/xshopMapping.ts';
import { summariseXShopMonthly } from '../server/xshopSalesMonthly.ts';

// Rules have the shape of finance.xshop_product_map; the live test below reads the real table.
const map = compileProductMap([
  { ord: 99, pattern: '.*', treatment: 'merchandise' },
  { ord: 1, pattern: 'birthday', treatment: 'venue_ops' },
  { ord: 2, pattern: 'coaches', treatment: 'ebp' },
  { ord: 3, pattern: 'carta regalo|gift card', treatment: 'gift_card' },
]);
const line = (title, netRevenue, quantity = 1) => ({ productId: title, sku: '', title, quantity, price: netRevenue * 1.22 / quantity, netRevenue });
const order = (id, lines, over = {}) => {
  const net = lines.reduce((s, l) => s + l.netRevenue, 0) + (over.unallocatedRevenue || 0);
  return { id, orderNumber: id, createdAt: '2026-09-10T10:00:00Z', processedAt: '2026-09-10T10:00:00Z', totalPrice: net * 1.22 + (over.shippingRevenue || 0) * 1.22,
    totalTax: net * 0.22 + (over.shippingRevenue || 0) * 0.22, currency: 'EUR', customerName: 'Guest', customerEmail: '', itemCount: 1, paymentMethod: 'Card',
    lineItems: lines, financialStatus: 'paid', fulfillmentStatus: 'fulfilled', sourceName: 'checkout', tags: '', shippingRevenue: 0, feeRevenue: 0, ...over };
};
const orders = [
  order('1', [line('Felpa PV', 50), line('Birthday Party Gold', 200)], { shippingRevenue: 8 }),
  order('2', [line('COACHES CLUB 26/27', 100)]),
  order('3', [line('Carta Regalo 50', 40.98)]),
  order('4', [line('Sciarpa', 15)]),
  order('5', [], { revenueAllocation: 'unreconciled', unallocatedRevenue: 30 }),
];

test('first match by ord on the lower-case name, as the BigQuery view', () => {
  assert.equal(treatmentOf('Birthday Party Gold', map), 'venue_ops');
  assert.equal(treatmentOf('COACHES CLUB', map), 'ebp');
  assert.equal(treatmentOf('Felpa', map), 'merchandise');
  assert.equal(treatmentOf(UNSPLIT_PRODUCT_NAME, map), 'merchandise');
  assert.throws(() => compileProductMap([]), /empty/);
});

test('the Merchandising figure never includes a non-merchandise treatment', () => {
  const merch = scopeOrdersToTreatment(orders, map, 'merchandise');
  for (const o of merch) for (const l of o.lineItems) assert.equal(treatmentOf(l.title, map), 'merchandise', l.title);
  const net = merch.reduce((s, o) => s + o.totalPrice - o.totalTax, 0);
  assert.equal(Math.round(net * 100) / 100, 95, 'Felpa 50 + Sciarpa 15 + unsplit 30; no shipping');
  assert.ok(merch.every(o => !o.shippingRevenue && !o.feeRevenue));
  assert.deepEqual(COUNTED_ELSEWHERE.map(r => r.treatment).sort(), ['ebp', 'gameday_experience', 'gameday_hospitality', 'gift_card', 'ticket_glitch', 'venue_ops']);
});

test('the treatments partition the product total (sum of all treatments = feed total)', () => {
  const byTreatment = netByTreatment(orders, map);
  const sum = [...byTreatment.values()].reduce((s, r) => s + Math.round(r.net * 100), 0) / 100;
  const total = orders.reduce((s, o) => s + o.lineItems.reduce((a, l) => a + l.netRevenue, 0) + (o.unallocatedRevenue || 0), 0);
  assert.equal(sum, Math.round(total * 100) / 100);
  assert.deepEqual(Object.fromEntries([...byTreatment].map(([k, v]) => [k, v.net])), { merchandise: 95, venue_ops: 200, ebp: 100, gift_card: 40.98 });
  for (const treatment of byTreatment.keys()) {
    const scoped = scopeOrdersToTreatment(orders, map, treatment).reduce((s, o) => s + o.totalPrice - o.totalTax, 0);
    assert.equal(Math.round(scoped * 100) / 100, byTreatment.get(treatment).net, treatment);
  }
});

const raw = (over) => ({ id: 1, status: 'completed', currency: 'EUR', created_via: 'checkout', date_created_gmt: '2026-09-05T10:00:00', date_paid_gmt: '2026-09-05T10:00:00',
  date_modified_gmt: '2026-09-05T10:00:00', billing: { first_name: 'Mario', last_name: 'Rossi', email: 'm@x.it' }, meta_data: [], fee_lines: [], refunds: [], ...over });

test('accounting columns: discounts, shipping, refunds by refund date, gift cards, pending payment, gross identity', () => {
  const sold = raw({ id: 11, total: '128.10', total_tax: '23.10', shipping_total: '5.00', shipping_tax: '1.10',
    line_items: [{ id: 101, name: 'Felpa PV', product_id: 10, sku: 'F', quantity: 1, subtotal: '100.00', subtotal_tax: '22.00', total: '100.00', total_tax: '22.00' }] });
  const discounted = raw({ id: 12, total: '61.00', total_tax: '11.00',
    line_items: [{ id: 102, name: 'Sciarpa', product_id: 20, sku: 'S', quantity: 2, subtotal: '60.00', subtotal_tax: '13.20', total: '50.00', total_tax: '11.00' }] });
  const refunded = raw({ id: 13, total: '61.00', total_tax: '11.00', refunds: [{ id: 9, total: '-30.50' }],
    line_items: [{ id: 103, name: 'Sciarpa', product_id: 20, sku: 'S', quantity: 2, subtotal: '50.00', subtotal_tax: '11.00', total: '50.00', total_tax: '11.00' }] });
  const refundRows = [{ id: 9, date_created_gmt: '2026-10-02T09:00:00', amount: '30.50',
    line_items: [{ id: 1, total: '-25.00', total_tax: '-5.50', quantity: -1, meta_data: [{ key: '_refunded_item_id', value: '103' }] }], shipping_lines: [] }];
  const giftCard = raw({ id: 14, total: '22.00', total_tax: '11.00',
    line_items: [{ id: 104, name: 'Sciarpa', product_id: 20, sku: 'S', quantity: 2, subtotal: '50.00', subtotal_tax: '11.00', total: '50.00', total_tax: '11.00' }] });
  const pending = raw({ id: 15, status: 'pending', date_paid_gmt: null, total: '12.20', total_tax: '2.20',
    line_items: [{ id: 105, name: 'Portachiavi', product_id: 30, sku: 'P', quantity: 1, subtotal: '10.00', subtotal_tax: '2.20', total: '10.00', total_tax: '2.20' }] });
  assert.ok(isPendingPaymentOrder(pending) && !isPendingPaymentOrder(sold));
  const mapped = [mapXShopOrder(sold), mapXShopOrder(discounted), mapXShopOrder(refunded, refundRows), mapXShopOrder(giftCard)];
  assert.equal(mapped[3].accounting.giftCardPaid, 39);
  const rows = summariseXShopMonthly(mapped, [], new Set(), new Date('2026-12-09T10:00:00Z'), [mapPendingOrder(pending)]);
  const sum = (field, filter = () => true) => Math.round(rows.filter(filter).reduce((s, r) => s + r[field], 0) * 100) / 100;
  const sep = r => r.period === '2026-09-01', oct = r => r.period === '2026-10-01';
  // The gift-card order cannot be split by product (header 22 < lines 61): today it books the paid part, 11 net, unsplit.
  assert.equal(sum('net_revenue', sep), 100 + 50 + 25 + 11, 'net after refunds, order month (unchanged meaning)');
  assert.equal(sum('sales_net', r => sep(r) && r.row_type === 'product'), 250, 'before refunds');
  assert.equal(sum('discount_net', sep), 10);
  assert.equal(sum('discount_vat', sep), 2.2);
  assert.equal(sum('shipping_net'), 5);
  assert.equal(sum('refunds_net', oct), 25, 'refund in the month of the refund');
  assert.equal(sum('refunds_vat', oct), 5.5);
  assert.equal(sum('refunds_net', sep), 0);
  assert.equal(sum('gift_card_paid'), 39);
  assert.deepEqual([sum('pending_net'), sum('pending_vat')], [10, 2.2]);
  assert.equal(sum('net_revenue', r => r.row_type !== 'product'), 0, 'shipping and gift-card rows never add to net_revenue');
  for (const r of rows) assert.equal(Math.round(r.gross_revenue * 100), Math.round((r.net_revenue + r.shipping_net + r.vat) * 100), 'gross identity');
  assert.equal(sum('gross_revenue', sep), Math.round((100 + 22 + 5 + 1.1 + 50 + 11 + 25 + 5.5 + 22) * 100) / 100);
  assert.doesNotMatch(JSON.stringify(rows), /Mario|m@x\.it/);
});

test('lines without product id or SKU stay apart by name, so the mapping sees each product', () => {
  const noId = (title, net) => ({ productId: '', sku: '', title, quantity: 1, price: net * 1.22, netRevenue: net });
  const rows = summariseXShopMonthly([order('9', [noId('Portachiavi Roosters', 5.74), noId('Member Platinum Shootaround Experience', 221.33)])], [], new Set(), new Date('2026-12-09T10:00:00Z'));
  assert.deepEqual(rows.filter(r => r.row_type === 'product').map(r => [r.product_name, r.net_revenue]).sort(), [['Member Platinum Shootaround Experience', 221.33], ['Portachiavi Roosters', 5.74]]);
});

test('live BigQuery: the mapped view sums by treatment to the table, row for row', { skip: !process.env.GOOGLE_CLOUD_CREDENTIALS && 'no BigQuery credentials' }, async () => {
  const { getBigQueryClient } = await import('../src/services/bigQueryService.ts');
  const { readXShopProductMap } = await import('../server/xshopProductMap.ts');
  const bq = getBigQueryClient();
  const [[table]] = await bq.query({ location: 'EU', query: `SELECT COUNT(*) AS n, CAST(SUM(net_revenue) AS FLOAT64) AS net FROM \`ticketing-migration.finance.xshop_sales_monthly\`` });
  const [byTreatment] = await bq.query({ location: 'EU', query: `SELECT treatment, COUNT(*) AS n, CAST(SUM(net_revenue) AS FLOAT64) AS net FROM \`ticketing-migration.finance.xshop_products_mapped\` GROUP BY treatment` });
  assert.equal(byTreatment.reduce((s, r) => s + r.n, 0), table.n, 'each feed row has exactly one treatment');
  assert.equal(Math.round(byTreatment.reduce((s, r) => s + r.net * 100, 0)), Math.round(table.net * 100), 'sum of treatments = feed total');
  // The app applies the same rule as the view.
  const { map } = await readXShopProductMap();
  const [names] = await bq.query({ location: 'EU', query: `SELECT DISTINCT product_name, treatment FROM \`ticketing-migration.finance.xshop_products_mapped\`` });
  for (const row of names) assert.equal(treatmentOf(row.product_name, map), row.treatment, row.product_name);
});

test('shipping by month is the feed Shipping rows (shipping net after refunds)', () => {
  const rows = summariseXShopMonthly(orders, [], new Set(), new Date('2026-12-09T10:00:00Z'));
  const feed = rows.filter(r => r.row_type === 'shipping').reduce((s, r) => s + r.shipping_net, 0);
  assert.deepEqual(shippingByMonth(orders, periodOf), { '2026-09-01': 8 });
  assert.equal(feed, 8);
});

import { merchBooksRevenue } from '../src/utils/merchBooks.ts';
import { compareWithBooks } from '../src/utils/corpVerticals.ts';

test('live: store merchandise + shipping − arena + other books lines matches each closed month and YTD', async () => {
  const origin = process.env.REPLIT_DEV_DOMAIN ? `https://${process.env.REPLIT_DEV_DOMAIN}` : 'http://localhost:5000';
  const response = await fetch(`${origin}/api/corp/verticals`);
  assert.ok(response.ok);
  const route = await response.json();
  assert.ok(route.closedPeriods.length && route.otherMerchandiseByMonth && route.arenaMerchandiseByMonth);
  assert.deepEqual(Object.keys(route.otherMerchandiseByMonth).sort(), route.closedPeriods);
  const { getBigQueryClient } = await import('../src/services/bigQueryService.ts');
  const [rows] = await getBigQueryClient().query({ location: 'EU', params: { closed: route.closedPeriods }, query: `
    WITH store AS (
      SELECT period, net_revenue AS amount FROM \`ticketing-migration.finance.xshop_products_mapped\` WHERE treatment = 'merchandise'
      UNION ALL SELECT period, shipping_net FROM \`ticketing-migration.finance.xshop_sales_monthly\` WHERE row_type = 'shipping'
    ) SELECT CAST(period AS STRING) AS period, CAST(SUM(amount) AS FLOAT64) AS net FROM store
      WHERE CAST(period AS STRING) IN UNNEST(@closed) GROUP BY period` });
  let ytd = 0;
  for (const period of route.closedPeriods) {
    const arena = route.arenaMerchandiseByMonth[period];
    const other = route.otherMerchandiseByMonth[period];
    const books = route.rows.find(r => r.vertical === 'Merchandising' && r.period === period && r.closed_month)?.earned_revenue;
    assert.ok([arena,other,books].every(Number.isFinite), `Missing books data: ${period}`);
    const store = (rows.find(r => r.period === period)?.net ?? 0) - arena;
    const {total} = merchBooksRevenue(store, [other]);
    console.log(`${period}: store ${store.toFixed(2)} + other ${other} = ${total}; books ${books}`);
    assert.ok(compareWithBooks(books,total).matches, `${period}: page ${total} vs books ${books}`);
    ytd += Math.round(total * 100);
  }
  assert.ok(compareWithBooks(route.verticals.Merchandising.earned_to_date, ytd / 100).matches);
});
