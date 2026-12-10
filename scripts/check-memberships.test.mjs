import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { registerMembershipRoutes, normalizeMembershipRow } from '../server/membershipRoutes.ts';
import { ageOn, filterMemberships, membershipSummary, membershipsCsv, NO_FILTERS, sortMemberships } from '../src/utils/membership.ts';
import { buildFinanceRevenueRows } from '../server/financeLedger.ts';
import { parseBopsSheetData } from '../src/components/BOpsDashboard.tsx';

const row = (o) => normalizeMembershipRow({
  membership_id: 1, season: '26/27', status: 'paid', last_name: 'Rossi', name: 'Mario', holder_type: 'person',
  email: 'm@example.com', dob: '1990-12-11', pv_zone: 'Parterre', package: 'PREMIUM', sell: 'ABB', seat: '12', group: 'G1',
  membership_gross: '100.10', membership_net: 82.05, pass_price_gross: 500, buy_date: { value: '2026-09-01T10:00:00' }, ...o,
});
const rows = [
  row({}),
  row({ membership_id: 2, status: 'included_sponsorship', last_name: 'Bianchi Srl', name: '', holder_type: 'company', email: 'info@b.it', package: 'ALL INCLUSIVE', sell: 'CORP', membership_gross: 200, membership_net: 163.93, dob: null }),
  row({ membership_id: 3, last_name: 'Àlvarez', name: 'José', email: '=cmd()', pv_zone: 'Tribuna', membership_gross: null, membership_net: null }),
];

test('summary counts members, statuses and sums amounts to the cent', () => {
  const s = membershipSummary(rows);
  assert.equal(s.members, 3); assert.equal(s.paid, 2); assert.equal(s.includedSponsorship, 1);
  assert.equal(s.gross, 300.1); assert.equal(s.net, 245.98);
  assert.deepEqual(s.byHolder.map(b => [b.key, b.members]), [['Persons', 2], ['Companies', 1]]);
  assert.deepEqual(s.byZone.map(b => b.key), ['Parterre', 'Tribuna']);
});

test('age, search, filters, sort and CSV', () => {
  assert.equal(ageOn('1990-12-11', '2026-12-10'), 35);
  assert.equal(ageOn('1990-12-10', '2026-12-10'), 36);
  assert.equal(ageOn('', '2026-12-10'), null);
  assert.deepEqual(filterMemberships(rows, { ...NO_FILTERS, q: 'alvarez jose' }).map(r => r.membership_id), ['3']);
  assert.deepEqual(filterMemberships(rows, { ...NO_FILTERS, q: 'G1' }).length, 3);
  assert.deepEqual(filterMemberships(rows, { ...NO_FILTERS, holder: 'company' }).map(r => r.membership_id), ['2']);
  assert.deepEqual(sortMemberships(rows, 'membership_gross', 'desc', '2026-12-10').map(r => r.membership_id), ['2', '1', '3']);
  assert.deepEqual(sortMemberships(rows, 'age', 'asc', '2026-12-10').map(r => r.membership_id).at(-1), '2');
  const csv = membershipsCsv(rows, '2026-12-10');
  assert.match(csv, /"'=cmd\(\)"/);
  assert.equal(csv.split('\r\n').length, 4);
});

async function call(app, path) {
  const server = app.listen(0);
  try {
    const r = await fetch(`http://127.0.0.1:${server.address().port}${path}`);
    return { status: r.status, body: await r.json() };
  } finally { server.close(); }
}

test('route: CRM permission, clean unavailable code, 10-minute cache, no personal data in logs', async () => {
  const users = { a: { id: 1, status: 'active', role: 'user', access_level: 'partial' }, b: { id: 2, status: 'active', role: 'user', access_level: 'partial' } };
  const perms = { 1: ['ticketing'], 2: ['bops'] };
  let calls = 0; let fail = false; let clock = 0;
  const app = express();
  const base = {
    authenticateUser: req => (req.query.u ? { email: req.query.u } : null),
    getUserByEmail: async e => users[e] ?? null,
    getUserPermissions: async id => perms[id],
    now: () => clock,
    fetchRows: async () => { calls++; if (fail) { const e = new Error('Not found: Table membership_db Rossi'); e.code = 404; throw e; } return rows; },
  };
  registerMembershipRoutes(app, base);
  assert.equal((await call(app, '/api/bops/memberships')).status, 401);
  assert.equal((await call(app, '/api/bops/memberships?u=b')).status, 403);
  const ok = await call(app, '/api/bops/memberships?u=a');
  assert.equal(ok.status, 200); assert.equal(ok.body.rows.length, 3);
  await call(app, '/api/bops/memberships?u=a');
  assert.equal(calls, 1);
  clock = 11 * 60 * 1000; fail = true;
  const logs = []; const warn = console.warn; console.warn = m => logs.push(String(m));
  const down = await call(app, '/api/bops/memberships?u=a');
  console.warn = warn;
  assert.equal(down.status, 503); assert.equal(down.body.code, 'memberships_unavailable');
  assert.ok(!JSON.stringify(down.body).includes('Rossi'));
  assert.ok(logs.length && logs.every(l => !l.includes('Rossi') && !l.includes('@')));
});

test('ledger Membership line stays its own BOps revenue line', () => {
  const ledger = ['2026-09-01', '2026-10-01'].flatMap(period => [
    { site_tab: 'bops_rev', site_section: 'BOps', site_line: 'LBA Distribution', period, amount: 17000 },
    { site_tab: 'bops_rev', site_section: 'BOps', site_line: 'Membership', period, amount: 4124.13 },
    { site_tab: 'bops_rev', site_section: 'BOps', site_line: 'BCL Participation', period, amount: 13333.33 },
  ]);
  const parsed = parseBopsSheetData(buildFinanceRevenueRows(ledger, 'bops'));
  const m = parsed.monthlyRevenue.find(i => i.name === 'Membership');
  assert.equal(Math.round(m.values.reduce((s, v) => s + v, 0) * 100), 824826);
  assert.equal(parsed.monthlyRevenue.find(i => i.name === 'LBA Distribution').values.reduce((s, v) => s + v, 0), 34000);
});
