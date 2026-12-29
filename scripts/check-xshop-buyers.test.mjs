import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { projectBuyers, shopAttributes } from '../server/xshopBuyerFeed.ts';
import { buildMerchandisingSource } from '../src/crm/sources/merchandising.ts';
import { buildProfile, buildUnifiedDB } from '../src/crm/unified.ts';
import { resolveIdentities } from '../src/crm/identity.ts';
import { AccountDetails, PurchaseDetails, ShopHistory } from '../src/components/ShopDetails.tsx';
import { readSharedSales } from '../server/xshopShared.ts';
import { readBuyerProjection } from '../server/xshopBuyerFeed.ts';
import { readXShopProductMap } from '../server/xshopProductMap.ts';
import { scopeOrdersToTreatment } from '../src/utils/xshopTreatments.ts';
import { getMerchSeason } from '../src/types/merchandising.ts';
const order = (id) => ({
  id,
  customerName: 'Guest',
  customerEmail: '',
  processedAt: '2026-12-01T12:00:00Z',
  totalPrice: 12,
  totalTax: 2,
  financialStatus: 'paid',
  lineItems: [{ title: 'Shirt', quantity: 1 }],
});
const input = (ids) => ({ orders: ids.map(order), customers: [] });
const rows = [
  {
    order_id: '1',
    channel: 'POS',
    customer_id: '5',
    customer_email: 'a@example.invalid',
    fan_email: 'b@example.invalid',
    fan_subject: '11',
    fan_membership: 'Tier',
  },
  { order_id: '2', channel: 'POS', fan_subject: '11' },
  { order_id: '3', channel: 'POS', fan_membership: 'Tier' },
  { order_id: '4', channel: 'POS', customer_id: '5' },
  { order_id: '5', channel: 'POS', fan_membership: 'Tier' },
];
const accounts = [{ customer_id: '5', email: 'a@example.invalid', consent_marketing: '0', consent_profiling: '1' }];
test('billing, fan and account stay distinct; tiers and conflicting subjects cannot merge guests', () => {
  const p = projectBuyers(rows, accounts, [{ order_id: '1', line_index: 0, size: 'M', jersey: 'Sample #23' }]);
  const data = p.apply(input(rows.map((r) => r.order_id)));
  assert.ok(data.orders[0].customerEmail !== data.orders[0].purchase.fanEmail);
  assert.equal(data.orders[1].buyer.identity, 'fan account');
  assert.equal(data.orders[3].buyer.identity, 'account');
  assert.equal(data.customers.filter((c) => !c.email).length, 2);
  assert.equal(data.orders[0].lineItems[0].attributes.jerseyNumber, '23');
  assert.equal(shopAttributes({ variant: 'XL / Blue' }).size, 'XL');
  const conflict = projectBuyers(
    [...rows, { order_id: '6', channel: 'POS', fan_subject: '11', fan_email: 'c@example.invalid' }],
    accounts,
    [],
  );
  assert.equal(conflict.identify(rows[1]).identity, 'anonymous');
  const source = buildMerchandisingSource(data);
  assert.equal(source.anonymous.length, 2);
  assert.equal(source.transactions.length, 3);
  const db = buildUnifiedDB({ sources: [source], visible: ['merchandising'], missing: [], today: '2026-12-29' });
  const person = db.people.find((p) => p.all.merchOrders === 2);
  const profile = buildProfile(db, person.id);
  assert.equal(profile.details.shopAccounts[0].consent.marketing, false);
  assert.equal(profile.details.shopAccounts[0].consent.profiling, true);
  for (const [component, props, expected] of [
    [AccountDetails, { account: profile.details.shopAccounts[0] }, 'Marketing'],
    [PurchaseDetails, { purchase: data.orders[0].purchase, buyer: data.orders[0].buyer }, 'Fan email'],
    [ShopHistory, { visits: profile.timeline }, 'orders per active month'],
  ])
    assert.ok(renderToStaticMarkup(React.createElement(component, props)).includes(expected));
});
test('shared email and ambiguous cards never override role boundaries', () => {
  const contacts = buildMerchandisingSource({
    customers: [],
    orders: [1, 2, 3, 4].map((i) => ({
      ...order(String(i)),
      customerName: `Fixture ${i}`,
      customerEmail: 'shared@example.invalid',
    })),
  }).contacts;
  assert.equal(resolveIdentities(contacts).length, 4);
  const member = {
    ...contacts[0],
    source: 'membership',
    role: 'member',
    cardIds: ['11'],
    email: 'member@example.invalid',
  };
  const shop = { ...contacts[1], cardIds: ['11'], email: 'shop@example.invalid' };
  assert.equal(resolveIdentities([member, shop]).length, 1);
  assert.equal(
    resolveIdentities([member, shop, { ...member, ref: 'other', email: 'other@example.invalid' }]).length,
    3,
  );
});
test('live: shared buyer projection preserves every order amount, scoped month and inventory', async () => {
  const [base, p, { map }] = await Promise.all([readSharedSales(), readBuyerProjection(), readXShopProductMap()]);
  const next = p.apply(base);
  const scope = (d) => [
    ...d.orders.filter((o) => getMerchSeason(o.processedAt) !== '26/27'),
    ...scopeOrdersToTreatment(
      d.orders.filter((o) => getMerchSeason(o.processedAt) === '26/27'),
      map,
      'merchandise',
    ),
  ];
  const monthly = (d) => {
    const totals = new Map();
    for (const o of scope(d)) {
      const key = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Europe/Rome',
        year: 'numeric',
        month: '2-digit',
      }).format(new Date(o.processedAt));
      totals.set(key, (totals.get(key) || 0) + Math.round((o.totalPrice - o.totalTax) * 100));
    }
    return totals;
  };
  assert.ok(
    next.products === base.products &&
      next.orders.length === base.orders.length &&
      new Set(next.orders.map((o) => o.id)).size === base.orders.length,
  );
  assert.ok(
    next.orders.every(
      (o, i) =>
        o.totalPrice === base.orders[i].totalPrice &&
        o.totalTax === base.orders[i].totalTax &&
        o.processedAt === base.orders[i].processedAt &&
        o.sourceName === base.orders[i].sourceName,
    ),
  );
  const totals = monthly(base);
  assert.deepEqual(monthly(next), totals);
  const crm = buildMerchandisingSource({ ...next, orders: scope(next) });
  assert.equal(
    Math.round(100 * crm.totalNet),
    Math.round(100 * [...crm.transactions, ...crm.anonymous].reduce((s, r) => s + r.amountNet, 0)),
  );
  console.log(
    'Aggregate counts',
    JSON.stringify({
      months: totals.size,
      total: base.sourceOrderCount,
      recognized: base.orders.length,
      products: base.products.length,
      billing: p.rows.filter((r) => r.customer_email?.trim()).length,
      identified: p.rows.filter((r) => p.identify(r).resolved).length,
      pos: p.rows.filter((r) => r.channel === 'POS' && p.identify(r).resolved).length,
      recognizedEmail: next.orders.filter((r) => r.customerEmail).length,
      contacts: crm.contacts.length,
      linked: crm.transactions.length,
      anonymous: crm.anonymous.length,
      registered: next.customers.flatMap((c) => c.accounts || []).length,
      distinctEmails: new Set(crm.contacts.map((c) => c.email)).size,
      details: next.orders.flatMap((x) => x.lineItems).filter((x) => x.attributes).length,
    }),
  );
});
