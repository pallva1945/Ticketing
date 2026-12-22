import { buildHospitalitySource } from '../src/crm/sources/hospitality.ts';
import { hospitalitySummary, servicePeople } from '../src/crm/hospitality.ts';
import { loadCRMHospitality, loadAccountServices } from '../server/crmHospitality.ts';
import { loadHospitality, summarizeHospitality } from '../server/hospitalityRoutes.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { resolveIdentities, findSharedEmails } from '../src/crm/identity.ts';
import { toIsoDateTime, normalizeProvince, normalizeCity, isPlaceholder } from '../src/crm/normalize.ts';
import { buildUnifiedDB, buildSummary, buildProfile, filterPeople, csvCell } from '../src/crm/unified.ts';
import { buildTicketingSource, ticketRowRevenue } from '../src/crm/sources/ticketing.ts';
import { buildMerchandisingSource } from '../src/crm/sources/merchandising.ts';
import { buildMembershipSource } from '../src/crm/sources/membership.ts';
import { buildMerchCustomers } from '../src/utils/merchandisingCustomers.ts';
import { membershipSummary } from '../src/utils/membership.ts';
import { normalizeMembershipRow } from '../server/membershipRoutes.ts';
import { registerCRMUnifiedRoutes, crmVisibleSources } from '../server/crmUnifiedRoutes.ts';

import { loadCRMSponsors } from '../server/crmSponsors.ts';
import { buildSponsorshipSource } from '../src/crm/sources/sponsorship.ts';
import { buildSchoolCupSource } from '../src/crm/sources/schoolCup.ts';
import { schoolCupSummary, membershipRoster } from '../src/crm/programs.ts';
import { loadMembershipList, loadSchoolCup } from '../server/crmProgramFeeds.ts';
import { getBigQueryClient } from '../src/services/bigQueryService.ts';
import { registerMembershipRoutes } from '../server/membershipRoutes.ts';

/* Synthetic fixtures. The live check below reports aggregate counts only. */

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

const program = [
  { row_id: 1, name: 'Luca', last_name: 'Rossi', dob: '2010-03-03', tier: 'plus_39' },
  { row_id: 2, name: 'Test', last_name: 'Member', email: 'only@example.org', tier: 'base' },
];
const school = [
  { row_id: 1, name: 'Student', email: 'student@example.org', school: 'Example School', attended_pv: false, edition: '26/27' },
  { row_id: 2, name: 'Mario', last_name: 'Rossi', email: 'mario@x.it', school: 'EXAMPLE school', attended_pv: true, edition: '26/27' },
];
const sponsorFixture = () => buildSponsorshipSource({
  accounts:['partner','candidate'].map(sponsor_key=>({sponsor_key,sponsor_name:`Brand ${sponsor_key}`,value_2627:543210,value_to_date:987654,active_2627:true,season_list:'26/27'})),
  domains:[{sponsor_key:'partner',domain:'x.it'}],
  companies:[{company_key:'acme',company_name:'Private ticket firm',ticket_rows:12,net_total:500}],
  links:[{sponsor_key:'partner',company_key:'acme',method:'name',status:'linked'},
    {sponsor_key:'candidate',company_key:'acme',method:'domain',status:'review'}],
  counts:[{sponsor_key:'partner',employees:1,users:1,buyers:1,members:1,shoppers:1}],
},[{sponsor_key:'candidate',email:'MARIO@x.it',name:'Mario',last_name:'Rossi',last_season:'26/27'},
   {sponsor_key:'partner',name:'SponsorOnly',email:'contact@example.invalid',last_season:'26/27'}]);
const extended = () => [...sources().slice(0, 2), buildMembershipSource(memberRows, program), buildSchoolCupSource(school)];

test('tiers enrich existing members, contacts add no sales, school grouping uses unified identities', () => {
  const sources = extended();
  const d = buildUnifiedDB({ sources, visible: sources.map(s => s.source), missing: [], today: '2026-12-15' });
  const a = membershipRoster(d, 'plus_39', '', 1);
  assert.equal(a.total, 1);
  assert.equal(a.overlap, 1);
  assert.equal(a.listOnly, 1);
  assert.equal(a.rows[0].membershipSpend, 100);
  const only = filterPeople(d, { q: 'only@example.org' })[0];
  assert.equal(only.membership.tier, 'base');
  assert.equal(only.totalSpend, 0);
  assert.equal(buildProfile(d, only.id).timeline.length, 0);
  const stats = schoolCupSummary(d);
  assert.deepEqual([stats.students, stats.yes, stats.no, stats.linked], [2, 1, 1, 1]);
  assert.deepEqual(stats.schools.map(s => s.count), [2]);
  assert.equal(filterPeople(d, { season: '26/27', sources: ['schoolCup'] }).length, 2);
  assert.equal(buildSummary(d, '', []).spendBySourceCount[3].people, 1);
  for (const r of buildSummary(d, '', []).bySource) assert.equal(r.total, r.sourceTotal);
});

test('EU CRM source counts and unchanged BOps revenue (read only)', async () => {
  const [list, students, snapshot, [[counts]]] = await Promise.all([
    loadMembershipList(true), loadSchoolCup(true), registerMembershipRoutes(express()).load(true),
    getBigQueryClient().query({ location: 'EU', query: `SELECT
      (SELECT COUNT(*) FROM \`ticketing-migration.crm.src_membership_list\`) AS members,
      (SELECT COUNT(*) FROM \`ticketing-migration.crm.src_school_cup\`) AS students` }),
  ]);
  const membership = buildMembershipSource(snapshot.rows, list), cup = buildSchoolCupSource(students);
  assert.equal(membership.contacts.filter(c => c.program).length, counts.members);
  assert.equal(cup.contacts.length, counts.students);
  assert.ok(counts.members > 0 && counts.students > 0);
  assert.equal(cup.transactions.length, 0);
  assert.equal(cup.totalNet, 0);
  const net = membershipSummary(snapshot.rows).net;
  assert.equal(membership.totalNet, net);
  const d = buildUnifiedDB({ sources: [membership, cup], visible: ['membership', 'schoolCup'], missing: [], today: new Date().toISOString().slice(0,10) });
  const summary = buildSummary(d, '', []);
  assert.equal(summary.bySource.find(r => r.source === 'membership').total, Math.round(net * 100) / 100);
  assert.equal(schoolCupSummary(d).records, counts.students);
  assert.equal(membershipRoster(d, '', '', 1).listRows, counts.members);
  console.log(`Membership list: ${counts.members}, BOps: ${snapshot.rows.length}, School Cup: ${counts.students}; BOps net reconciled`);
});

test('permission matrix: admin, full, ticketing, merchandising, none', async () => {
  const users = {
    admin: { id: 1, role: 'admin', access_level: 'partial', status: 'active' },
    full: { id: 2, role: 'user', access_level: 'full', status: 'active' },
    tix: { id: 3, role: 'user', access_level: 'partial', status: 'active' },
    merch: { id: 4, role: 'user', access_level: 'partial', status: 'active' },
    none: { id: 5, role: 'user', access_level: 'partial', status: 'active' },
    game: {id:8,role:'user',access_level:'partial',status:'active'},
    sponsor: { id: 7, role: 'user', access_level:'partial', status:'active' },
    expired: { id: 6, role: 'admin', access_level: 'full', status: 'active', expires_at: '2020-01-01' },
  };
  const perms = { 3: ['ticketing'], 4: ['merchandising'], 5: ['revenue', 'bops'], 7:['sponsorship'], 8:['gameday'] };
  const deps = { authenticateUser: req => (req.u ? { email: req.u } : null), getUserByEmail: async e => users[e], getUserPermissions: async id => perms[id] || [] };
  const check = (u) => crmVisibleSources({ u }, deps);
  assert.deepEqual(await check('admin'), ['ticketing', 'merchandising', 'membership', 'schoolCup', 'sponsorship','hospitality']);
  assert.deepEqual(await check('full'), ['ticketing', 'merchandising', 'membership', 'schoolCup', 'sponsorship','hospitality']);
  assert.deepEqual(await check('tix'), ['ticketing', 'membership']);
  assert.deepEqual(await check('merch'), ['merchandising']);
  assert.deepEqual(await check('sponsor'),['sponsorship']);
  assert.deepEqual(await check('game'),['hospitality']);
  assert.equal(await check('none'), 403);
  assert.equal(await check('expired'), 403);
  assert.equal(await check(''), 401);

  // Routes: answers, the database is built only from visible sources, no-store.
  let loads = [];
  const app = express();
  registerCRMUnifiedRoutes(app, {
    authenticateUser: req => (req.query.u ? { email: String(req.query.u) } : null),
    getUserByEmail: deps.getUserByEmail, getUserPermissions: deps.getUserPermissions,
    loadAccountServices: async()=>[{account_key:'partner',account_name:'Brand partner',n_services:3}],
    loaders: Object.fromEntries([...extended(),sponsorFixture(),hospitalityFixture()].map(s => [s.source, async () => { loads.push(s.source); return s; }])),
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
    assert.match(csv.text,/sponsor_company,sponsor_relation/);
    assert.match(csv.text,/Brand partner/);
    assert.equal((await get('/api/crm/unified/sponsors?u=tix')).status,403);
    assert.doesNotMatch((await get('/api/crm/unified/export.csv?u=tix')).text,/sponsor_relation|Brand partner|SponsorOnly/);
    const adminList = JSON.parse((await get('/api/crm/unified/sponsors?u=admin')).text);
    assert.equal(adminList.reviews.length,1);
    assert.equal(adminList.rows[1].linkedCount,0);
    for (const path of ['sponsors?','sponsors?company=partner&','summary?','people?','export.csv?']) {
      const restricted = await get('/api/crm/unified/'+path+'u=sponsor');
      assert.equal(restricted.status,200);
      assert.doesNotMatch(restricted.text,/Private ticket firm|paola@x.it|student@example.org|Example School|only@example.org/);
    }
    const staff = JSON.parse((await get('/api/crm/unified/sponsors?company=partner&u=sponsor')).text);
    assert.equal(staff.users.length,0);
    assert.ok(staff.contacts.some(c=>c.email==='contact@example.invalid'));
    const matches = JSON.parse((await get('/api/crm/unified/people?u=admin&sponsor=candidate&relation=sponsor_contact')).text);
    assert.equal(matches.total,1);
    const profile = JSON.parse((await get('/api/crm/unified/person/'+matches.rows[0].id+'?u=admin')).text);
    assert.equal(profile.person.sponsors.length,2);
    assert.doesNotMatch(JSON.stringify(profile),/543210|987654/);
    assert.doesNotMatch(csv.text, /student@example.org/);
    assert.match(csv.text, /mario@x.it/);
    assert.doesNotMatch((await get('/api/crm/unified/export.csv?u=full&includeSchoolCup=1')).text, /student@example.org/);
    assert.match((await get('/api/crm/unified/export.csv?u=admin&includeSchoolCup=1')).text, /student@example.org/);
    assert.equal((await get('/api/crm/unified/schoolCup?u=tix')).status, 403);
    assert.equal((await get('/api/crm/unified/membership?u=merch')).status, 403);
    assert.equal(JSON.parse((await get('/api/crm/unified/membership?u=tix&tier=base')).text).total, 1);
    assert.doesNotMatch((await get('/api/crm/unified/people?u=tix')).text, /schoolCup|Example School|student@example.org/i);
    assert.equal(JSON.parse((await get('/api/crm/unified/schoolCup?u=full')).text).students, 2);
    const host = await get('/api/crm/unified/hospitality?u=game');
    assert.equal(host.status,200);
    assert.equal(host.cache,'private, no-store');
    assert.equal(JSON.parse(host.text).buyers,null);
    for(const who of ['sponsor','tix','merch']) {
      assert.equal((await get('/api/crm/unified/hospitality?u='+who)).status,403);
      for(const path of ['people','summary','export.csv']) assert.doesNotMatch((await get('/api/crm/unified/'+path+'?u='+who)).text,/GuestOnly|privateguest|Test suite/);
    }
    for (const who of ['sponsor','tix','game']) assert.equal((await get('/api/crm/unified/companies?company=partner&u='+who)).status,403);
    const details=JSON.parse((await get('/api/crm/unified/companies?company=partner&u=admin')).text);
    assert.equal(details.guests.length,1);
    assert.equal(details.contacts.length,1);
    const id=details.guests[0].id;
    assert.equal((await get('/api/crm/unified/person/'+id+'?u=tix')).status,404);
    for (const path of ['people','summary','export.csv','person/'+id]) {
      const only=await get('/api/crm/unified/'+path+'?u=game');
      assert.equal(only.status,200);
      assert.doesNotMatch(only.text,/Private ticket firm|student@example.org|contact@example.invalid|Brand partner|mario@x.it|paola@x.it/);
    }
    assert.equal((await get('/api/crm/unified/companies?u=full')).status,200);
    const loadsBefore=loads.filter(s=>s==='hospitality').length;
    await get('/api/crm/unified/hospitality?u=game');
    assert.equal(loads.filter(s=>s==='hospitality').length,loadsBefore);
    await get('/api/crm/unified/hospitality?u=game&refresh=1');
    assert.equal(loads.filter(s=>s==='hospitality').length,loadsBefore+1);
    perms[8]=[];
    assert.equal((await get('/api/crm/unified/hospitality?u=game')).status,403);
    const loaded = () => loads.filter(s => s === 'schoolCup').length;
    assert.equal(loaded(), 1);
    await get('/api/crm/unified/schoolCup?u=full&refresh=1');
    assert.equal(loaded(), 2);
    assert.match(csv.text, /^\uFEFF?id,name,type/);
    assert.equal((await get('/api/crm/unified/person/nope?u=admin')).status, 404);
  } finally { server.close(); }
});

test('dates: CRM_2526 dd/mm/yyyy hh.mm.ss reads correctly; month-first or impossible dates are empty, never month 14', () => {
  assert.equal(toIsoDateTime('14/01/2026 14.12.00'), '2026-01-14T14:12:00');
  assert.equal(toIsoDateTime('5/1/2026 9.05.30'), '2026-01-05T09:05:30');
  assert.equal(toIsoDateTime('18/01/2026 15.59'), '2026-01-18T15:59:00');
  assert.equal(toIsoDateTime('1/14/2026 14.12.00'), '', 'month-first (the 29 rows with season #VALUE!) is not a dd/mm date');
  assert.equal(toIsoDateTime('31/02/2026'), '');
  assert.equal(toIsoDateTime('10/10/2026 25.00'), '');
  assert.equal(toIsoDateTime({ value: '2026-09-01T10:00:00.000Z' }), '2026-09-01T10:00:00');
  assert.equal(toIsoDateTime('2026-13-01'), '');
  assert.equal(toIsoDateTime('#VALUE!'), '');
  // A row whose buy date is unreadable falls back to the game date; no person gets an invalid month.
  const src = buildTicketingSource([{ last_name: 'Bad', name: 'Date', email: 'bd@x.it', sell: 'TIX', price: 10, event: 'LBA',
    buy_date: '1/14/2026 14.12.00', Gm_Date_time: '18/01/2026 15.59', season: '#VALUE!' }]);
  assert.equal(src.transactions[0].date, '2026-01-18T15:59:00');
  assert.equal(src.transactions[0].season, '25/26');
  const d = buildUnifiedDB({ sources: [src], visible: ['ticketing'], missing: [], today: '2026-12-12' });
  for (const m of buildSummary(d, '', []).newPerMonth) assert.match(m.month, /^\d{4}-(0[1-9]|1[0-2])$/);
});

test('places: placeholders are unknown, provinces are codes, NA is Napoli only with an address that says so', () => {
  for (const v of ['', 'N/A', 'NA', '-', 'null', 'nd', 'N.D.', '  ']) assert.equal(normalizeProvince(v), '', v);
  assert.ok(isPlaceholder('null') && isPlaceholder('-') && !isPlaceholder('VA'));
  assert.equal(normalizeProvince('Varese'), 'VA');
  assert.equal(normalizeProvince('VARESE'), 'VA');
  assert.equal(normalizeProvince(' va '), 'VA');
  assert.equal(normalizeProvince('Monza e Brianza'), 'MB');
  assert.equal(normalizeProvince('Forlì-Cesena'), 'FC');
  assert.equal(normalizeProvince('Atlantis'), '');
  assert.equal(normalizeProvince('NA', { address: 'Via Roma 1, 80121 Napoli' }), 'NA');
  assert.equal(normalizeProvince('NA', { postcode: '80100' }), 'NA');
  assert.equal(normalizeProvince('NA', { address: 'Via Milano 3', postcode: '21100' }), '');
  assert.equal(normalizeCity('NA', { address: 'Via Milano 3', postcode: '21100' }), '');
  assert.equal(normalizeCity('NA', { postcode: '80121' }), 'Napoli');
  assert.equal(normalizeCity('-'), '');
  assert.equal(normalizeCity('Varese'), 'Varese');
  // Summary: unknown is its own bucket, never in the top list.
  const src = buildTicketingSource([
    { last_name: 'A', name: 'A', email: 'a@x.it', province: 'NA', address: 'Via Milano 3', sell: 'TIX', price: 1, event: 'LBA', buy_date: '01/10/2026' },
    { last_name: 'B', name: 'B', email: 'b@x.it', province: 'Varese', sell: 'TIX', price: 1, event: 'LBA', buy_date: '01/10/2026' },
    { last_name: 'C', name: 'C', email: 'c@x.it', province: 'na', address: 'Corso Umberto 5, 80138 Napoli', sell: 'TIX', price: 1, event: 'LBA', buy_date: '01/10/2026' },
  ]);
  const sum = buildSummary(buildUnifiedDB({ sources: [src], visible: ['ticketing'], missing: [], today: '2026-12-12' }), '', []);
  assert.deepEqual(sum.demographics.provinces.map(p => p.key).sort(), ['NA', 'VA']);
  assert.equal(sum.demographics.provincesUnknown, 1);
  assert.ok(!sum.demographics.provinces.some(p => p.key === 'Unknown' || p.key === ''));
});

test('shared e-mails are counted per owning role: holders on a buyer\'s tickets do not make the buyer shared', () => {
  const rows = ['Anna', 'Luca', 'Sara', 'Paolo', 'Elena'].map(n => ({
    last_name: 'Rossi', name: 'Mario', email: 'family@x.it', dob: '1970-01-01', sell: 'TIX', price: 10, event: 'LBA', buy_date: '01/10/2026',
    user_last_name: 'Rossi', user_name: n, user_email: 'family@x.it',
  }));
  const src = buildTicketingSource(rows);
  const shared = findSharedEmails(src.contacts);
  assert.deepEqual([...shared], ['ticketing|holder|family@x.it']);
  const d = buildUnifiedDB({ sources: [src], visible: ['ticketing'], missing: [], today: '2026-12-12' });
  const mario = d.people.find(p => p.name === 'Mario Rossi');
  assert.deepEqual(mario.flags.filter(f => f === 'shared_email'), [], 'the buyer owns the email alone');
  assert.equal(d.people.filter(p => p.sharedEmails.length).length, 5, 'the five holders hang from the shared email');
  // Threshold stays > 3: four holder names on one e-mail are not shared.
  assert.equal(findSharedEmails(buildTicketingSource(rows.slice(0, 3)).contacts).size, 0);
  const q = buildSummary(d, '', []).dataQuality;
  assert.deepEqual(q, { sharedEmails: 1, peopleOnSharedEmails: 5, lowConfidencePeople: 0 });
});

test('per source: people + companies + not linked = the source total', () => {
  const d = db();
  const sum = buildSummary(d, '', []);
  for (const b of sum.bySource) {
    assert.equal(Math.round((b.people + b.companies + b.notLinked) * 100), Math.round(b.total * 100), b.source);
    assert.equal(b.total, b.sourceTotal, b.source);
  }
  const by = Object.fromEntries(sum.bySource.map(b => [b.source, b]));
  assert.equal(by.ticketing.companies, 100);
  assert.equal(by.merchandising.notLinked, 10);
  assert.equal(by.merchandising.notLinkedCount, 1);
  assert.equal(by.membership.companies, 50);
  // Rows with no name/e-mail and members with no holder are "not linked", still in the total.
  const t2 = buildTicketingSource([{ sell: 'TIX', price: 7, event: 'LBA', buy_date: '01/10/2026' }]);
  const m2 = buildMembershipSource([normalizeMembershipRow({ membership_id: 9, season: '26/27', status: 'paid', membership_net: 5, membership_gross: 6.1 })]);
  const s2 = buildSummary(buildUnifiedDB({ sources: [t2, m2], visible: ['ticketing', 'membership'], missing: [], today: '2026-12-12' }), '', []);
  assert.deepEqual(s2.bySource.map(b => [b.source, b.notLinked, b.total, b.sourceTotal]), [['ticketing', 7, 7, 7], ['membership', 5, 5, 5]]);
  // Season view adds up too.
  for (const b of buildSummary(d, '26/27', []).bySource) assert.equal(Math.round((b.people + b.companies + b.notLinked) * 100), Math.round(b.total * 100));
});

test('Sponsorship: contact identity, domain, linked group only, zero additional spend',()=>{
  const tickets=buildTicketingSource([...ticketRows,{group:'Sky Box Acme S.r.l.',user_name:'Seat',user_last_name:'Holder',sell:'CORP',price:0}]);
  const base=[tickets,...extended().slice(1)];
  const make=sources=>buildUnifiedDB({sources,visible:sources.map(s=>s.source),missing:[],today:'2026-12-16'});
  const before=make(base), after=make([...base,sponsorFixture()]);
  const summary=buildSummary(after,'',[]);
  assert.deepEqual(summary.bySource.slice(0,-1),buildSummary(before,'',[]).bySource);
  assert.equal(summary.bySource.at(-1).total,0);
  assert.equal(after.people.length,before.people.length+3);
  assert.equal(filterPeople(after,{relation:'seat_user',sponsor:'partner'}).length,1);
  assert.equal(filterPeople(after,{relation:'seat_user',sponsor:'candidate'}).length,0);
  assert.equal(filterPeople(after,{relation:'sponsor_contact',sponsor:'partner'})[0].totalSpend,0);
  assert.equal(filterPeople(after,{relation:'company_email',sponsor:'partner',q:'mario'})[0].sources.includes('sponsorship'),true);
  assert.equal(after.sponsors.list.ticketNet,500);
  assert.equal(summary.sponsorOverview.unlinked,1);
  assert.equal(after.sponsors.list.rows[0].shoppers,2); // Mario and Nuovo; the refunded order is excluded.
});

test('EU sponsorship accounts and unique linked companies reconcile; reviews are disjoint',async()=>{
  const [s,[[expected]]]=await Promise.all([loadCRMSponsors(),getBigQueryClient().query({location:'EU',query:`SELECT
    (SELECT COUNT(*) FROM \`ticketing-migration.crm.sponsor_accounts\`) accounts,
    (SELECT COUNT(*) FROM \`ticketing-migration.crm.sponsor_company_links\` WHERE status='review') reviews,
    COUNT(*) companies, ROUND(SUM(net_total),2) net FROM \`ticketing-migration.crm.company_accounts\` WHERE is_sponsor`})]);
  const d=buildUnifiedDB({sources:[...extended(),s],visible:[...extended(),s].map(r=>r.source),missing:[],today:'2026-12-16'});
  const {list,overview}=d.sponsors;
  assert.ok(expected.accounts>0 && s.totalNet===0 && !s.transactions.length);
  assert.equal(list.rows.length,expected.accounts);
  assert.equal(list.reviews.length,expected.reviews);
  assert.equal(list.linkedCompanies,expected.companies);
  assert.equal(list.ticketNet,expected.net);
  for(const pair of s.sponsors.links.filter(l=>l.status!=='linked')) {
    assert.ok(!list.rows.find(a=>a.sponsor_key===pair.sponsor_key).links.some(c=>c.company_key===pair.company_key));
  }
  console.log(`Sponsors ${list.rows.length}; linked companies ${list.linkedCompanies}; reviews ${list.reviewCount}; unlinked ${overview.unlinked} (${overview.active} active); net ${list.ticketNet}`);
});

const pass={season:'26/27',game:'Treviso',game_date:'2026-12-27',vip_area:'Test suite',user_name:'GuestOnly',user_last_name:'Test',user_email:'privateguest@example.invalid',hospitality_sell:'Sponsor',hospitality_value:40};
const hospitalityFixture=()=>buildHospitalitySource([
  {...pass,company:'Host'}, {...pass,hospitality_sell:'Store',hospitality_value:15},
  {...pass,hospitality_sell:'Giveaway',hospitality_value:0},pass,
], [{company_name:'Host',company_key:'host',sponsor_key:'partner',passes:1,guests:1,hospitality_value:40}]);

test('Hospitality: one payer, hosted pass value on timeline, shared guest email isolated',()=>{
  const make=sources=>buildUnifiedDB({sources,visible:sources.map(s=>s.source),missing:[],today:'2026-12-22'});
  const d=make([hospitalityFixture(),sponsorFixture()]);
  const part=buildSummary(d,'',[]).bySource[0];
  assert.deepEqual([part.people,part.companies,part.notLinked,part.total],[15,40,40,95]);
  const guest=d.people.find(p=>p.roles.includes('guest'));
  assert.equal(guest.all.totalSpend,15);
  const profile=buildProfile(d,guest.id);
  assert.equal(profile.timeline.length,4);
  assert.ok(profile.timeline.some(t=>t.kind==='hospitality_used'&&t.passValue===40&&!t.amountNet&&t.description==='Treviso · Test suite · Host'));
  const shared=make([buildHospitalitySource(Array.from({length:12},(_,i)=>({...pass,user_name:`Guest${i}`,user_email:'mario@x.it'}))),...extended()]);
  assert.equal(hospitalitySummary(shared).guests,12);
  assert.equal(hospitalitySummary(shared).buyers,0);
  assert.equal(buildSummary(shared,'',[]).crossSell.find(c=>c.id==='guest_no_tix').count,12);
  const linked=make([buildHospitalitySource([{...pass,user_email:'mario@x.it'}]),...extended()]);
  assert.equal(hospitalitySummary(linked).buyers,1);
});

test('Live Hospitality: BigQuery = GameDay Hospitality = people + companies + unlinked',async()=>{
  const [src,snapshot,accounts,[[expected]]]=await Promise.all([loadCRMHospitality(),loadHospitality(),loadAccountServices(),getBigQueryClient().query({location:'EU',query:`SELECT COUNT(*) passes, ROUND(SUM(hospitality_value),2) revenue FROM \`ticketing-migration.crm.src_hospitality\` WHERE season='26/27'`})]);
  const d=buildUnifiedDB({sources:[src],visible:['hospitality'],missing:[],today:'2026-12-22'});
  const page=summarizeHospitality(snapshot,{},false).totals;
  const summary=hospitalitySummary(d);
  const cents=x=>Math.round(x*100);
  assert.equal(summary.passes,expected.passes);
  assert.equal(summary.passes,page.passes);
  assert.equal(cents(summary.revenue),cents(page.revenue));
  assert.equal(cents(summary.revenue),cents(expected.revenue));
  const part=buildSummary(d,'',[]).bySource[0];
  assert.equal(cents(part.people+part.companies+part.notLinked),cents(expected.revenue));
  assert.equal(cents(accounts.reduce((n,r)=>n+r.hospitality_value,0)),cents(part.companies));
  const hosts=accounts.filter(a=>a.in_hospitality);
  assert.ok(hosts.length>0 && hosts.every(a=>servicePeople(d,a.account_key).guests.length>0));
  console.log('Live hospitality',JSON.stringify({...part,guests:summary.guests,passes:summary.passes,paid:summary.paid,giveaways:summary.giveaways,accounts:accounts.length,three:accounts.filter(a=>a.n_services===3).length}));
});
