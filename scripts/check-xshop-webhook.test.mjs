import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import { createHmac } from 'node:crypto';
import express from 'express';
import { pool } from '../server/db.ts';
import { createXShopStore } from '../server/xshopStore.ts';
import { registerXShopWebhook, xshopSignatureValid, createRateLimit } from '../server/xshopWebhook.ts';
import { buildSnapshotFromStore } from '../server/xshopSync.ts';
import { importXShopRecords, classifyXShopRecord } from '../server/xshopImport.ts';
import { bigQueryRows, customerRow, couponRow, productRow, redactXShop } from '../server/xshopBigQuery.ts';
import { FINANCE_ORDER_VIEW_COLUMNS, FINANCE_LINE_VIEW_COLUMNS, ORDER_COLS } from '../server/xshopBigQuerySchema.ts';
import { aggregateXShopMonthly, summariseXShopMonthly, feedPeriods } from '../server/xshopSalesMonthly.ts';

// Real Postgres, throw-away tables (dropped at the end); no BigQuery or XShop calls.
const SECRET = 'test-secret-not-real';
const store = createXShopStore(pool, `xshop_check_${process.pid}_`);
let server, base, secret = SECRET, changes = 0;
before(async () => {
  await store.init();
  const app = express();
  registerXShopWebhook(app, store, () => { changes++; }, () => secret);
  await new Promise(resolve => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api/xshop/webhook`;
});
after(async () => {
  server?.close();
  await store.drop();
  await pool.end();
});

const sign = body => createHmac('sha256', SECRET).update(body).digest('base64');
const settle = () => new Promise(resolve => setTimeout(resolve, 300));
async function deliver(topic, payload, { deliveryId = String(Math.random()), signature } = {}) {
  const body = JSON.stringify(payload);
  const response = await fetch(base, { method: 'POST', body, headers: {
    'content-type': 'application/json', 'x-wc-webhook-topic': topic, 'x-wc-webhook-delivery-id': deliveryId,
    'x-wc-webhook-signature': signature ?? sign(body) } });
  await settle();
  return response.status;
}
const order = over => ({
  id: 9001, number: '9001', status: 'completed', currency: 'EUR', created_via: 'checkout', payment_method: 'xpay',
  date_created_gmt: '2026-10-05T10:00:00', date_paid_gmt: '2026-10-05T10:00:00', date_modified_gmt: '2026-10-05T10:00:00',
  total: '134.20', total_tax: '24.20', shipping_total: '10.00', shipping_tax: '2.20', discount_total: '0', discount_tax: '0',
  billing: { first_name: 'Mario', last_name: 'Rossi', email: 'Mario@Example.it', phone: '333' },
  line_items: [{ id: 1, product_id: 10, sku: 'F-L', name: 'Felpa PV - L', quantity: 2, subtotal: '100.00', subtotal_tax: '22.00', total: '100.00', total_tax: '22.00' }],
  shipping_lines: [], fee_lines: [], coupon_lines: [], refunds: [], meta_data: [], ...over,
});
const deliveries = async () => (await pool.query(`SELECT delivery_id, result, detail, payload IS NOT NULL AS has_payload FROM ${store.tables.deliveries} ORDER BY id`)).rows;

test('signature: good is processed; bad, missing and no secret are refused and logged', async () => {
  const body = Buffer.from('{"id":1}');
  assert.equal(xshopSignatureValid(body, sign(body), SECRET), true);
  assert.equal(xshopSignatureValid(body, sign(Buffer.from('{"id":2}')), SECRET), false);
  assert.equal(xshopSignatureValid(body, undefined, SECRET), false);

  assert.equal(await deliver('order.created', order(), { deliveryId: 'd-good' }), 200);
  assert.equal(await deliver('order.created', order(), { deliveryId: 'd-bad', signature: 'AAAA' }), 401);
  assert.equal(await deliver('order.created', order(), { deliveryId: 'd-none', signature: '' }), 401);
  secret = undefined;
  assert.equal(await deliver('order.created', order(), { deliveryId: 'd-nosecret' }), 503);
  secret = SECRET;
  const log = Object.fromEntries((await deliveries()).map(row => [row.delivery_id, row]));
  assert.equal(log['d-good'].result, 'processed');
  assert.equal(log['d-good'].detail, 'stored');
  assert.equal(log['d-good'].has_payload, false, 'payload (customer data) dropped once processed');
  assert.equal(log['d-bad'].result, 'rejected_signature');
  assert.equal(log['d-none'].result, 'rejected_signature');
  assert.equal(log['d-nosecret'].result, 'rejected_no_secret');
  assert.equal((await store.loadOrders()).length, 1);
  assert.equal(changes, 1);
});

test('WooCommerce ping is answered without storing anything', async () => {
  const response = await fetch(base, { method: 'POST', body: 'webhook_id=42', headers: { 'content-type': 'application/x-www-form-urlencoded' } });
  assert.equal(response.status, 200);
  assert.equal((await deliveries()).at(-1).result, 'ping');
});

test('idempotency: same delivery id, same order version and older versions change nothing', async () => {
  const before = changes;
  assert.equal(await deliver('order.updated', order(), { deliveryId: 'd-good' }), 200); // retry of the same delivery
  assert.equal((await deliveries()).at(-1).result, 'duplicate');
  assert.equal(await deliver('order.updated', order(), { deliveryId: 'd-same-version' }), 200);
  assert.equal((await deliveries()).at(-1).detail, 'unchanged');
  assert.equal(await deliver('order.updated', order({ status: 'processing', date_modified_gmt: '2026-10-04T10:00:00' }), { deliveryId: 'd-older' }), 200);
  assert.equal((await deliveries()).at(-1).detail, 'stale');
  assert.equal(changes, before);
  assert.equal((await store.loadOrders())[0].payload.status, 'completed');
});

test('refunds inside a webhook order: amount-only, dated when first seen, counted once in the refund month', async () => {
  const refunded = order({ date_modified_gmt: '2026-11-03T09:00:00', refunds: [{ id: 77, reason: '', total: '-61.00' }] });
  assert.equal(await deliver('order.updated', refunded, { deliveryId: 'd-refund' }), 200);
  // A later update keeps the refund's first-seen date.
  assert.equal(await deliver('order.updated', { ...refunded, date_modified_gmt: '2026-11-04T09:00:00', customer_note: 'x' }, { deliveryId: 'd-refund-2' }), 200);
  const [stored] = await store.loadOrders();
  const firstSeen = stored.refundFirstSeen['77'];
  assert.ok(firstSeen && firstSeen < new Date().toISOString());
  const snapshot = await buildSnapshotFromStore(store);
  const [mapped] = snapshot.orders;
  assert.equal(mapped.financialStatus, 'partially_refunded');
  assert.equal(Math.round((mapped.totalPrice) * 100) / 100, 73.2);
  assert.equal(mapped.accounting.refunds.length, 1);
  assert.equal(mapped.accounting.refunds[0].date, firstSeen);
  const now = new Date(firstSeen);
  const rows = summariseXShopMonthly(snapshot.orders, snapshot.products, new Set(), now, snapshot.pendingPayment);
  const refundsNet = rows.reduce((sum, row) => sum + row.refunds_net + 0, 0);
  const refundsVat = rows.reduce((sum, row) => sum + row.refunds_vat, 0);
  assert.equal(Math.round((refundsNet + refundsVat) * 100) / 100, 61, 'the refund appears once, in its own month');
  assert.equal(rows.find(row => row.period === '2026-10-01' && row.row_type === 'product').net_revenue, 54.55, 'order month is net of the refund (split over line and shipping)');
  assert.equal(rows.find(row => row.period === '2026-10-01' && row.row_type === 'shipping').shipping_net, 5.45);
});

test('order.deleted removes the order; order.restored brings it back', async () => {
  assert.equal(await deliver('order.deleted', { id: 9001 }, { deliveryId: 'd-del' }), 200);
  assert.equal((await store.loadOrders()).length, 0);
  assert.equal(await deliver('order.updated', order({ date_modified_gmt: '2026-11-01T00:00:00' }), { deliveryId: 'd-late-old' }), 200);
  assert.equal((await store.loadOrders()).length, 0, 'an older update cannot undelete');
  assert.equal(await deliver('order.restored', order({ date_modified_gmt: '2026-11-01T00:00:00' }), { deliveryId: 'd-restore' }), 200);
  assert.equal((await store.loadOrders()).length, 1);
});

test('club BigQuery rows keep customer data, drop payment secrets; finance views carry no personal data; lines add up to the feed', async () => {
  const snapshot = await buildSnapshotFromStore(store);
  const [stored] = await store.loadOrders();
  const payload = { ...stored.payload, customer_id: 55, order_key: 'wc_order_SECRETKEY', payment_url: 'https://pay/SECRET',
    meta_data: [{ key: '_ypts_points', value: '12' }, { key: '_xpay_alias', value: 'CARDALIAS' }, { key: '_xpay_scadenza_pan', value: '2912' }] };
  const { order: row, lines } = bigQueryRows(payload, stored.source, '2026-11-01T00:00:00.000Z', snapshot.orders[0], null, new Set(), () => ({ family: 'Apparel', title: '' }));
  assert.equal(row.customer_id, 55);
  assert.equal(row.customer_email, 'Mario@Example.it');
  assert.equal(row.customer_last_name, 'Rossi');
  assert.equal(row.loyalty_points, '12.00');
  const text = JSON.stringify({ row, lines });
  for (const secret of ['SECRETKEY', 'pay/SECRET', 'CARDALIAS', '2912']) assert.ok(!text.includes(secret), secret);
  assert.match(row.customer_hash, /^[0-9a-f]{32}$/);
  const personal = ['customer_id', 'customer_email', 'customer_first_name', 'customer_last_name', 'customer_phone', 'customer_company', 'billing_vat_number',
    'billing', 'shipping', 'billing_city', 'billing_postcode', 'customer_note', 'customer_ip_address', 'customer_user_agent', 'meta_data', 'payload', 'line_items', 'refunds', 'fan_membership'];
  for (const column of [...FINANCE_ORDER_VIEW_COLUMNS, ...FINANCE_LINE_VIEW_COLUMNS]) assert.ok(!personal.includes(column), `finance view exposes ${column}`);
  for (const column of FINANCE_ORDER_VIEW_COLUMNS) assert.ok(ORDER_COLS.some(col => col.name === column), `finance view column ${column} exists`);
  const periods = new Set(feedPeriods(new Date('2026-12-09T10:00:00Z')));
  const contributions = lines.filter(line => line.kind !== 'info').map(line => ({ ...line, name: line.product_name, order_day: null,
    ...Object.fromEntries(Object.entries(line).filter(([key]) => /net|vat|paid/.test(key) && key !== 'pending').map(([key, value]) => [key, Number(value)])) }));
  const fromLines = aggregateXShopMonthly(contributions, periods, new Set(), () => ({ family: 'Apparel', title: '' }));
  const direct = summariseXShopMonthly(snapshot.orders, [{ id: '10', title: 'Felpa', productType: 'Apparel', vendor: '', status: 'publish', totalInventory: 0, variants: [], images: [] }],
    new Set(), new Date('2026-12-09T10:00:00Z'), snapshot.pendingPayment);
  assert.deepEqual(fromLines, direct);
});

test('history import is idempotent, never overwrites a newer webhook version and keeps exported refund dates', async () => {
  const exported = [
    order({ id: 9001, status: 'processing', date_modified_gmt: '2026-10-05T10:00:00' }), // older than the webhook version
    order({ id: 9002, number: '9002', refunds: [{ id: 88, total: '-12.20', date_created_gmt: '2026-10-20T08:00:00', line_items: [], shipping_lines: [], amount: '12.20' }] }),
    { id: 'x' },
  ];
  const first = await importXShopRecords(store, { orders: exported });
  assert.deepEqual([first.stored, first.stale, first.invalid], [1, 1, 1]);
  const second = await importXShopRecords(store, { orders: exported });
  assert.deepEqual([second.stored, second.unchanged, second.stale], [0, 1, 1]);
  const snapshot = await buildSnapshotFromStore(store);
  assert.equal(snapshot.orders.find(o => o.id === '9001').financialStatus, 'paid');
  assert.equal(snapshot.orders.find(o => o.id === '9002').accounting.refunds[0].date, '2026-10-20T08:00:00.000Z');
});

const customer = over => ({ id: 501, email: 'anna@example.it', first_name: 'Anna', last_name: 'Bianchi', role: 'customer', username: 'anna',
  date_created_gmt: '2026-01-02T10:00:00', date_modified_gmt: '2026-10-01T10:00:00', billing: { phone: '3401234', city: 'Varese' }, shipping: {},
  is_paying_customer: true, meta_data: [{ key: 'xshop_sso_consenso_comunicazione', value: '1' }, { key: 'xshop_sso_access_token', value: 'TOKEN123' },
    { key: 'xshop_sso_refresh_token', value: 'REFRESH123' }, { key: 'xshop_sso_last_claims', value: { sub: 'CLAIMS1' } }, { key: 'xshop_sso_birthdate', value: '1990-05-01' }], ...over });
const coupon = over => ({ id: 701, code: 'pv10', discount_type: 'percent', amount: '10.00', date_created_gmt: '2026-09-01T10:00:00',
  date_modified_gmt: '2026-09-01T10:00:00', usage_count: 3, meta_data: [], ...over });

test('customer and coupon webhooks: latest wins, deletes are tombstones', async () => {
  assert.equal(await deliver('customer.created', customer(), { deliveryId: 'c-1' }), 200);
  assert.equal(await deliver('customer.updated', customer({ last_name: 'Old', date_modified_gmt: '2026-09-01T10:00:00' }), { deliveryId: 'c-old' }), 200);
  assert.equal((await deliveries()).at(-1).detail, 'stale');
  assert.equal((await store.loadCustomers())[0].last_name, 'Bianchi');
  assert.equal(await deliver('coupon.created', coupon(), { deliveryId: 'k-1' }), 200);
  assert.equal(await deliver('coupon.updated', coupon({ usage_count: 4, date_modified_gmt: '2026-09-02T10:00:00' }), { deliveryId: 'k-2' }), 200);
  assert.equal((await store.loadCoupons())[0].usage_count, 4);
  const dirty = await store.dirtyRecords('customers');
  assert.equal(dirty.length, 1);
  const row = customerRow(dirty[0].payload, dirty[0].deleted, dirty[0].modifiedAt);
  assert.equal(row.email, 'anna@example.it');
  assert.equal(row.consent_marketing, '1');
  assert.equal(row.birthdate, '1990-05-01');
  assert.ok(!JSON.stringify(row).includes('TOKEN123') && !JSON.stringify(row).includes('REFRESH123') && !JSON.stringify(row).includes('CLAIMS1'), 'login tokens never leave Postgres');
  await store.markRecordsSynced('customers', dirty);
  assert.equal((await store.dirtyRecords('customers')).length, 0);
  assert.equal(await deliver('customer.deleted', { id: 501 }, { deliveryId: 'c-del' }), 200);
  assert.equal(await deliver('coupon.deleted', { id: 701 }, { deliveryId: 'k-del' }), 200);
  assert.equal((await store.loadCustomers()).length, 0);
  assert.equal((await store.loadCoupons()).length, 0);
  const [deleted] = await store.dirtyRecords('customers');
  assert.equal(deleted.deleted, true);
  assert.equal(couponRow(coupon(), false, '2026-09-01T10:00:00.000Z').code, 'pv10');
  const log = (await pool.query(`SELECT payload IS NOT NULL AS has_payload FROM ${store.tables.deliveries} WHERE delivery_id LIKE 'c-%'`)).rows;
  assert.ok(log.every(row => !row.has_payload), 'customer payloads dropped from the delivery log');
});

test('history import recognises orders, customers, products, coupons and gift cards in one WooCommerce v3 list', async () => {
  const product = { id: 801, name: 'Felpa', type: 'variable', sku: 'F', price: '50', permalink: 'x', date_modified_gmt: '2026-09-01T10:00:00',
    categories: [{ name: 'Apparel' }], tags: [{ name: 'new' }], images: [], variations: [802],
    variations_detail: [{ id: 802, sku: 'F-L', price: '50', stock_quantity: 3, attributes: [{ option: 'L' }] }] };
  const records = [customer({ id: 502, date_modified_gmt: '2026-11-01T10:00:00' }), coupon({ id: 702 }), product,
    { number: 'GC-1', balance: '20.00', amount: '50.00', expiration_date: '2027-12-31' }, { foo: 1 }];
  assert.deepEqual(records.map(classifyXShopRecord), ['customers', 'coupons', 'products', 'giftCards', null]);
  const summary = await importXShopRecords(store, { records });
  assert.deepEqual(summary.byKind, { orders: 0, customers: 1, products: 1, coupons: 1, giftCards: 1 });
  assert.equal(summary.invalid, 1);
  assert.equal((await importXShopRecords(store, { records })).stored, 0, 'idempotent');
  const [stored] = (await store.dirtyRecords('products')).filter(row => row.id === '801');
  const row = productRow(stored.payload, stored.variations, false, stored.modifiedAt);
  assert.equal(row.variations[0].sku, 'F-L');
  assert.equal(row.category_names, 'Apparel');
  assert.deepEqual(redactXShop({ a: 1, password: 'x', meta_data: [{ key: 'my_token', value: 'y' }, { key: 'ok', value: 'z' }] }), { a: 1, meta_data: [{ key: 'ok', value: 'z' }] });
});

test('rate limit and size limit on the route', async () => {
  let time = 0;
  const limit = createRateLimit({ windowMs: 1000, max: 2 }, () => time);
  const res = { statusCode: 200, setHeader() {}, status(code) { this.statusCode = code; return this; }, json() { return this; } };
  let passed = 0;
  for (let i = 0; i < 3; i++) limit({ ip: '1.2.3.4' }, res, () => passed++);
  assert.equal(passed, 2);
  assert.equal(res.statusCode, 429);
  time = 1000;
  limit({ ip: '1.2.3.4' }, res, () => passed++);
  assert.equal(passed, 3);
  const big = JSON.stringify({ id: 1, pad: 'x'.repeat(2.1 * 1024 * 1024) });
  const response = await fetch(base, { method: 'POST', body: big, headers: { 'content-type': 'application/json', 'x-wc-webhook-topic': 'order.updated', 'x-wc-webhook-signature': sign(big) } });
  assert.equal(response.status, 413);
});

test('giveaway details come from staff order notes (AUT = who authorised, MOT/DET = why)', async () => {
  const { parseGiveawayNotes, staffNotes, wantsGiveawayNotes } = await import('../server/xshopOrderNotes.ts');
  const notes = staffNotes([
    { id: 1, date_created_gmt: '2026-12-03T20:00:00', author: 'Staff', customer_note: false, note: 'AUT: MZ' },
    { id: 2, date_created_gmt: '2026-12-03T20:01:00', author: 'Staff', customer_note: false, note: 'MOT: SP, ASSESSORE' },
    { id: 3, date_created_gmt: '2026-12-03T20:02:00', author: 'Staff', customer_note: false, note: "Lo stato dell'ordine è cambiato da In attesa a Completato." },
    { id: 4, date_created_gmt: '2026-12-03T20:03:00', author: 'XShop', customer_note: false, note: 'Livelli del magazzino ridotti' },
    { id: 5, date_created_gmt: '2026-12-03T20:04:00', author: 'Staff', customer_note: true, note: 'Grazie!' },
  ]);
  assert.deepEqual(notes.map(n => n.text), ['AUT: MZ', 'MOT: SP, ASSESSORE']);
  assert.deepEqual(parseGiveawayNotes(notes), { authorizedBy: 'MZ', reason: 'SP, ASSESSORE' });
  const one = staffNotes([{ id: 1, note: 'Aut Marco Rossi det cena sponsor', customer_note: false }]);
  assert.deepEqual(parseGiveawayNotes(one), { authorizedBy: 'Marco Rossi', reason: 'cena sponsor' });
  assert.deepEqual(parseGiveawayNotes(staffNotes([{ id: 1, note: 'Birthday VS BC Roma' }])), { authorizedBy: null, reason: 'Birthday VS BC Roma' });
  assert.equal(wantsGiveawayNotes({ total: '0.00', created_via: 'admin', line_items: [{}] }), true);
  assert.equal(wantsGiveawayNotes({ total: '0.00', created_via: 'shopify-import', line_items: [{}] }), false);
  assert.equal(wantsGiveawayNotes({ total: '10.00', created_via: 'admin', line_items: [{}] }), false);
});
