import assert from 'node:assert/strict';
import test from 'node:test';
import { summariseXShopMonthly, feedPeriods, UNSPLIT_PRODUCT_NAME } from '../server/xshopSalesMonthly.ts';
import { createXShopSnapshotCache } from '../server/xshopSnapshotCache.ts';

const order = (over) => ({ id: '1', orderNumber: '1', createdAt: over.processedAt, totalPrice: 0, totalTax: 0, currency: 'EUR', customerName: 'Guest',
  customerEmail: '', itemCount: 1, paymentMethod: 'Card', lineItems: [], financialStatus: 'paid', fulfillmentStatus: 'fulfilled',
  sourceName: 'checkout', tags: '', shippingRevenue: 0, feeRevenue: 0, ...over });

const line = (productId, sku, title, quantity, netRevenue) => ({ productId, sku, title, quantity, price: 0, netRevenue });
const products = [
  { id: '10', title: 'Felpa PV', productType: 'Apparel', vendor: '', status: 'publish', totalInventory: 0, variants: [], images: [] },
  { id: '20', title: 'Birthday Party', productType: 'Experiences & Services', vendor: '', status: 'publish', totalInventory: 0, variants: [], images: [] },
];

test('one row per month × product × channel; net ex VAT/shipping/fees; arena = POS on home game dates; no customer data', () => {
  const orders = [
    order({ processedAt: '2026-07-31T22:30:00Z', customerName: 'Mario Rossi', customerEmail: 'm@x.it', totalPrice: 132, totalTax: 22, shippingRevenue: 10,
      lineItems: [line('10', 'F-L', 'Felpa PV - L', 2, 100)] }), // 1 Aug in Rome
    order({ processedAt: '2026-09-19T18:00:00Z', sourceName: 'xshop-pos', lineItems: [line('10', 'F-L', 'Felpa PV - L', 1, 50), line('20', 'BP', 'Birthday Party', 1, 200)] }),
    order({ processedAt: '2026-09-20T10:00:00Z', sourceName: 'xshop-pos', lineItems: [line('10', 'F-L', 'Felpa PV - L', 1, 50)] }),
    order({ processedAt: '2026-09-19T12:00:00Z', sourceName: 'checkout', lineItems: [line('10', 'F-L', 'Felpa PV - L', 1, 50)] }),
    order({ processedAt: '2026-09-21T12:00:00Z', sourceName: 'shopify-import', revenueAllocation: 'unreconciled', unallocatedRevenue: 30, lineItems: [line('99', '', 'Old', 1, 0)] }),
    order({ processedAt: '2026-09-19T12:00:00Z', financialStatus: 'refunded', lineItems: [line('10', 'F-L', 'Felpa PV - L', 1, 50)] }),
    order({ processedAt: '2026-06-30T10:00:00Z', lineItems: [line('10', 'F-L', 'Felpa PV - L', 1, 50)] }), // 2025/26
  ];
  const rows = summariseXShopMonthly(orders, products, new Set(['2026-09-19']), new Date('2026-12-09T10:00:00Z'));
  assert.deepEqual(feedPeriods(new Date('2026-12-09T10:00:00Z')), ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01', '2026-12-01']);
  const key = r => `${r.period}|${r.row_type === 'product' ? r.product_id : r.row_type}|${r.channel}`;
  const byKey = Object.fromEntries(rows.map(r => [key(r), r]));
  const original = r => ({ period: r.period, product_family: r.product_family, product_id: r.product_id, product_name: r.product_name, sku: r.sku, units: r.units, net_revenue: r.net_revenue, gameday_tagged_net: r.gameday_tagged_net, channel: r.channel });
  assert.deepEqual(original(byKey['2026-08-01|10|online']), { period: '2026-08-01', product_family: 'Apparel', product_id: '10', product_name: 'Felpa PV - L', sku: 'F-L', units: 2, net_revenue: 100, gameday_tagged_net: 0, channel: 'online' });
  assert.deepEqual([byKey['2026-08-01|shipping|online'].product_family, byKey['2026-08-01|shipping|online'].net_revenue, byKey['2026-08-01|shipping|online'].shipping_net], ['Shipping', 0, 10]);
  assert.deepEqual([byKey['2026-09-01|10|POS'].units, byKey['2026-09-01|10|POS'].net_revenue, byKey['2026-09-01|10|POS'].gameday_tagged_net], [2, 100, 50]);
  assert.equal(byKey['2026-09-01|20|POS'].product_family, 'Experiences & Services');
  assert.equal(byKey['2026-09-01|20|POS'].gameday_tagged_net, 200);
  assert.equal(byKey['2026-09-01|10|online'].gameday_tagged_net, 0, 'online orders on a game day are not arena sales');
  assert.deepEqual([byKey['2026-09-01||imported'].product_name, byKey['2026-09-01||imported'].product_family, byKey['2026-09-01||imported'].net_revenue], [UNSPLIT_PRODUCT_NAME, 'Unclassified', 30]);
  assert.equal(rows.filter(r => r.row_type === 'product').length, 5);
  assert.equal(rows.filter(r => r.row_type === 'product').reduce((s, r) => s + r.net_revenue, 0), 480, 'product rows carry all net revenue');
  assert.ok(rows.filter(r => r.row_type !== 'product').every(r => r.net_revenue === 0 && r.gameday_tagged_net === 0), 'new rows never change existing sums');
  assert.doesNotMatch(JSON.stringify(rows), /Mario|m@x\.it/);
  const ORIGINAL = ['channel', 'gameday_tagged_net', 'net_revenue', 'period', 'product_family', 'product_id', 'product_name', 'sku', 'units'];
  for (const r of rows) for (const k of ORIGINAL) assert.ok(k in r, k);
});

test('every committed refresh (scheduled or button) runs the monthly write; a failed refresh does not', async () => {
  const snapshot = { orders: [], products: [], customers: [], lastUpdated: new Date().toISOString(), source: 'XShop', complete: true, sourceOrderCount: 0, excludedOrderCount: 0 };
  let state = { data: null, revision: null, lease: null, retryAfter: 0 };
  const store = {
    readState: async () => state,
    acquire: async (owner) => { state = { ...state, lease: { owner, expiresAt: Date.now() + 60000 } }; return state; },
    renew: async () => true,
    commit: async (owner, data) => { state = { data, revision: owner, lease: null, retryAfter: 0 }; return true; },
    release: async () => {},
  };
  let fail = false;
  const written = [];
  const cache = createXShopSnapshotCache(async () => { if (fail) throw new Error('x'); return snapshot; }, store, Date.now, 5,
    { leaseTtlMs: 60000, heartbeatMs: 30000, followPollMs: 5 }, 10000, async data => { written.push(data); });
  await cache.load(true, true);
  assert.equal(written.length, 1);
  fail = true;
  await cache.load(true, true);
  assert.equal(written.length, 1);
});
