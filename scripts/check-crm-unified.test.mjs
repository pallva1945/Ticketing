import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { resolveIdentities } from '../src/crm/identity.ts';
import { buildUnifiedDB, buildSummary, buildProfile, filterPeople, csvCell } from '../src/crm/unified.ts';
import { buildTicketingSource, ticketRowRevenue } from '../src/crm/sources/ticketing.ts';
import { buildMerchandisingSource } from '../src/crm/sources/merchandising.ts';
import { buildMembershipSource } from '../src/crm/sources/membership.ts';
import { buildMerchCustomers } from '../src/utils/merchandisingCustomers.ts';
import { membershipSummary } from '../src/utils/membership.ts';
import { normalizeMembershipRow } from '../server/membershipRoutes.ts';
import { registerCRMUnifiedRoutes, crmVisibleSources } from '../server/crmUnifiedRoutes.ts';

/* Synthetic data only: no real customer appears in this file. */

const contact = (o) => ({ source: 'ticketing', ref: Math.random().toString(36), role: 'buyer', firstName: '', lastName: '', email: '', phone: '',
  dob: '', gender: '', province: '', city: '', isCompany: false, ...o });

test('identity: same email or same name + birth date links; companies and shared emails stay apart', () => {
  const cs = [
    contact({ ref: 'a', firstName: 'Mario', lastName: 'Rossi', email: 'MARIO@x.it ' }),
    contact({ source: 'merchandising', ref: 'b', role: 'customer', firstName: 'Mario', lastName: 'Rossi', email: 'mario@x.it' }),
    contact({ source: 'membership', ref: 'c', role: 'member', firstName: 'Mário', lastName: 'ROSSI', dob: '1980-01-02' }),
    contact({ ref: 'd', firstName: 'Mario', lastName: 'Rossi', dob: '1980-01-02', email: 'mario@x.it' }),
    contact({ ref: 'e', lastName: 'Rossi Srl', isCompany: true, email: 'mario@x.it' }),
    // Five different names on one email: shared, nobody merges through it.
    ...['Anna', 'Luca', 'Sara', 'Paolo', 'Elena'].map((n, i) => contact({ ref: `s${i}`, firstName: n, lastName: 'Bianchi', email: 'family@x.it' })),
    // No email and no birth date: grouped by name only within one source, flagged.
    contact({ ref: 'l1', firstName: 'Gino', lastName: 'Verdi' }),
    contact({ source: 'merchandising', ref: 'l2', role: 'customer', firstName: 'Gino', lastName: 'Verdi' }),
  ];
  const ids = resolveIdentities(cs);
  const groupOf = (ref) => ids.find(i => i.members.some(m => cs[m].ref === ref));
  assert.equal(groupOf('a'), groupOf('b'));
  assert.equal(groupOf('a'), groupOf('c'), 'linked through d (email + name + dob)');
  assert.notEqual(groupOf('a'), groupOf('e'));
  assert.equal(groupOf('e').type, 'company');
  assert.equal(new Set(['s0', 's1', 's2', 's3', 's4'].map(r => groupOf(r).id)).size, 5);
  assert.ok(groupOf('s0').flags.includes('shared_email'));
  assert.notEqual(groupOf('l1'), groupOf('l2'));
  assert.ok(groupOf('l1').flags.includes('low_confidence'));
  // Stable ids across runs.
  assert.deepEqual(resolveIdentities(cs).map(i => i.id), ids.map(i => i.id));
});

const ticketRows = [
  { last_name: 'Rossi', name: 'Mario', email: 'mario@x.it', dob: '1980-01-02', sell: 'TIX', price: '25,50', quantity: 2, event: 'LBA', buy_date: '2026-10-01 18:00:00', Gm_Date_time: '2026-10-05 20:30:00', season: '26/27' },
  { last_name: 'Rossi', name: 'Mario', email: 'mario@x.it', dob: '1980-01-02', sell: 'ABB', price: 400, abb_mp_price_gm: 20, event: 'Abbonamento 26/27', buy_date: '2026-07-10', season: '26/27',
    user_last_name: 'Rossi', user_name: 'Luca', user_dob: '2010-03-03' },
  { last_name: 'Acme', name: '', group: 'Acme', sell: 'CORP', price: 100, event: 'LBA', buy_date: '2026-10-01', season: '26/27' },
  { last_name: 'Neri', name: 'Paola', email: 'paola@x.it', sell: 'TIX', price: 15, event: 'LBA', buy_date: '2025-11-01', season: '25/26' },
];
const order = (o) => ({ id: String(Math.random()), orderNumber: '1', createdAt: '2026-10-02', processedAt: '2026-10-02T10:00:00', totalPrice: 61, totalTax: 11,
  currency: 'EUR', customerName: 'Mario Rossi', customerEmail: 'mario@x.it', itemCount: 1, paymentMethod: 'card', lineItems: [{ title: 'Jersey', quantity: 1, price: 61 }],
  financialStatus: 'paid', fulfillmentStatus: '', sourceName: 'web', tags: '', ...o });
const orders = [
  order({}),
  order({ customerEmail: '', customerName: 'Guest', totalPrice: 12.2, totalTax: 2.2 }),
  order({ customerEmail: 'paola@x.it', customerName: 'Paola Neri', financialStatus: 'refunded' }),
  order({ customerEmail: 'new@x.it', customerName: 'Nuovo Cliente', totalPrice: 30.5, totalTax: 5.5 }),
];
const memberRows = [
  normalizeMembershipRow({ membership_id: 1, season: '26/27', status: 'paid', last_name: 'Rossi', name: 'Luca', dob: '2010-03-03', holder_type: 'person',
    buyer_last_name: 'Rossi', buyer_name: 'Mario', buyer_email: 'mario@x.it', package: 'PREMIUM', membership_gross: 122, membership_net: 100, buy_date: '2026-09-01' }),
  normalizeMembershipRow({ membership_id: 2, season: '26/27', status: 'included_sponsorship', last_name: 'Acme', holder_type: 'company', package: 'CORP', membership_gross: 61, membership_net: 50 }),
];

const sources = () => [
  buildTicketingSource(ticketRows),
  buildMerchandisingSource({ orders, customers: [] }),
  buildMembershipSource(memberRows),
];
const db = (visible = ['ticketing', 'merchandising', 'membership']) => buildUnifiedDB({
  sources: sources().filter(s => visible.includes(s.source)), visible, missing: [], today: '2026-12-12',
});

test('per-source totals equal the existing pages', () => {
  const [tix, merch, member] = sources();
  // Ticketing: the CRM page revenue rule (ticketRowRevenue, same as /api/crm/bigquery stats).
  assert.equal(Math.round(tix.totalNet * 100) / 100, Math.round(ticketRows.reduce((s, r) => s + ticketRowRevenue(r), 0) * 100) / 100);
  assert.equal(Math.round(tix.totalNet * 100), 5100 + 2000 + 10000 + 1500);
  // Merchandising: the Customers tab (identified customers) + anonymous guest sales.
  const customersTab = buildMerchCustomers([], orders).filter(c => c.id.startsWith('email:')).reduce((s, c) => s + c.totalSpent, 0);
  const guests = merch.anonymous.reduce((s, a) => s + a.amountNet, 0);
  assert.equal(Math.round(merch.totalNet * 100), Math.round((customersTab + guests) * 100));
  assert.equal(Math.round(merch.totalNet * 100), 5000 + 1000 + 2500);
  // Membership: the members section's net total.
  assert.equal(member.totalNet, membershipSummary(memberRows).net);
  // Unified: every euro once.
  const d = db();
  const spent = d.people.reduce((s, p) => s + p.all.totalSpend, 0) + d.anonymous.reduce((s, a) => s + a.amountNet, 0);
  assert.equal(Math.round(spent * 100), Math.round((tix.totalNet + merch.totalNet + member.totalNet) * 100));
});

test('unified views: buyer gets ticket spend, holder gets use, member gets membership, guests are not people', () => {
  const d = db();
  const rows = filterPeople(d, { type: 'all' });
  const mario = rows.find(r => r.name === 'Mario Rossi');
  assert.deepEqual(mario.sources, ['ticketing', 'merchandising', 'membership']);
  assert.equal(mario.ticketingSpend, 71);
  assert.equal(mario.merchSpend, 50);
  assert.equal(mario.membershipSpend, 0, 'the payer is not the member');
  const luca = rows.find(r => r.name === 'Luca Rossi');
  assert.equal(luca.ticketingSpend, 0);
  assert.ok(luca.ticketsUsed >= 1);
  assert.equal(luca.membershipSpend, 100);
  assert.ok(!rows.some(r => r.name === 'Guest'));
  assert.equal(rows.find(r => r.type === 'company').name, 'Acme');
  // Season filter + segment.
  assert.ok(filterPeople(d, { season: '25/26' }).every(r => r.name === 'Paola Neri'));
  assert.deepEqual(filterPeople(d, { segment: 'lapsed' }).map(r => r.name), ['Paola Neri']);
  assert.deepEqual(filterPeople(d, { combo: 'merchandising' }).map(r => r.name), ['Nuovo Cliente']);
  const summary = buildSummary(d, '', []);
  assert.equal(summary.kpis.companies, 1);
  assert.equal(summary.kpis.anonymousMerch.sales, 1);
  assert.ok(buildProfile(d, mario.id).timeline.length >= 3);
  assert.equal(csvCell('=SUM(A1)'), "'=SUM(A1)");
});

test('a user who sees only Merchandising gets no ticketing contact details', () => {
  const d = db(['merchandising']);
  const mario = filterPeople(d, { type: 'all' }).find(r => r.name === 'Mario Rossi');
  assert.deepEqual(mario.sources, ['merchandising']);
  assert.equal(mario.ticketingSpend, 0);
  assert.equal(buildProfile(d, mario.id).details.phones.length, 0);
  assert.ok(!filterPeople(d, { type: 'all' }).some(r => r.name === 'Paola Neri' && r.age !== null));
});

test('permission matrix: admin, full, ticketing, merchandising, none', async () => {
  const users = {
    admin: { id: 1, role: 'admin', access_level: 'partial', status: 'active' },
    full: { id: 2, role: 'user', access_level: 'full', status: 'active' },
    tix: { id: 3, role: 'user', access_level: 'partial', status: 'active' },
    merch: { id: 4, role: 'user', access_level: 'partial', status: 'active' },
    none: { id: 5, role: 'user', access_level: 'partial', status: 'active' },
    expired: { id: 6, role: 'admin', access_level: 'full', status: 'active', expires_at: '2020-01-01' },
  };
  const perms = { 3: ['ticketing'], 4: ['merchandising'], 5: ['revenue', 'bops'] };
  const deps = { authenticateUser: req => (req.u ? { email: req.u } : null), getUserByEmail: async e => users[e], getUserPermissions: async id => perms[id] || [] };
  const check = (u) => crmVisibleSources({ u }, deps);
  assert.deepEqual(await check('admin'), ['ticketing', 'merchandising', 'membership']);
  assert.deepEqual(await check('full'), ['ticketing', 'merchandising', 'membership']);
  assert.deepEqual(await check('tix'), ['ticketing', 'membership']);
  assert.deepEqual(await check('merch'), ['merchandising']);
  assert.equal(await check('none'), 403);
  assert.equal(await check('expired'), 403);
  assert.equal(await check(''), 401);

  // Routes: answers, the database is built only from visible sources, no-store.
  let loads = [];
  const app = express();
  registerCRMUnifiedRoutes(app, {
    authenticateUser: req => (req.query.u ? { email: String(req.query.u) } : null),
    getUserByEmail: deps.getUserByEmail, getUserPermissions: deps.getUserPermissions,
    loaders: Object.fromEntries(sources().map(s => [s.source, async () => { loads.push(s.source); return s; }])),
  });
  const server = app.listen(0);
  const get = async (path) => {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: r.status, cache: r.headers.get('cache-control'), text: await r.text() };
  };
  try {
    assert.equal((await get('/api/crm/unified/summary')).status, 401);
    assert.equal((await get('/api/crm/unified/people?u=none')).status, 403);
    const merch = await get('/api/crm/unified/people?u=merch&type=all');
    assert.equal(merch.status, 200);
    assert.equal(merch.cache, 'private, no-store');
    assert.deepEqual(loads, ['merchandising']);
    assert.ok(!merch.text.includes('paola@x.it') || JSON.parse(merch.text).rows.every(r => !r.sources.includes('ticketing')));
    const tix = JSON.parse((await get('/api/crm/unified/access?u=tix')).text);
    assert.deepEqual(tix.sources, ['ticketing', 'membership']);
    const csv = await get('/api/crm/unified/export.csv?u=admin&type=all');
    assert.equal(csv.status, 200);
    assert.match(csv.text, /^\uFEFF?id,name,type/);
    assert.equal((await get('/api/crm/unified/person/nope?u=admin')).status, 404);
  } finally { server.close(); }
});
