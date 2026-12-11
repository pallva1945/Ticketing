import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import ts from 'typescript';
import * as crmHolder from '../src/utils/crmHolder.ts';
import { isRowFixedCapacity } from '../src/utils/crmCapacity.ts';
import { convertBigQueryToCRMData } from '../src/utils/dataProcessor.ts';

// Buyer vs ticket holder (CRM_2526 user_* columns), Fake 18 on the holder, and the CRM route guard.
const serverSource = readFileSync(new URL('../server/index.ts', import.meta.url), 'utf8');
const ast = ts.createSourceFile('index.ts', serverSource, ts.ScriptTarget.Latest, true);
const declarations = ['parseNumber', 'slimCRMRows', 'computeCRMStats'].map(name => {
  const statement = ast.statements.find(s => ts.isVariableStatement(s)
    && s.declarationList.declarations.some(d => d.name.getText(ast) === name));
  assert.ok(statement, `Server declaration missing: ${name}`);
  return statement.getText(ast);
}).join('\n');
const compiled = ts.transpileModule(`${declarations}\nglobalThis.crm = { computeCRMStats, slimCRMRows };`, {
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext },
}).outputText;
const context = vm.createContext({ isRowFixedCapacity, ...crmHolder });
vm.runInContext(compiled, context);
const { computeCRMStats, slimCRMRows } = context.crm;
const plain = value => JSON.parse(JSON.stringify(value));

const base = {
  event: 'PV vs Test', sell: 'TIX', pv_zone: 'CURVA', gm: 'PV vs Test', season: '26-27', price: '20',
  commercial_value: '10', quantity: 1, Gm_Date_time: '15/11/2026 19.00.00', discount_type: 'Under 18',
  last_name: 'Rossi', name: 'Mario', dob: '01/01/1980', province: 'VA', email: 'mario@example.com', buyer_gender: 'M',
};
const parentBuysForChild = { ...base, user_last_name: 'Rossi', user_name: 'Luca', user_dob: '10/05/2012', user_province: 'MI', user_gender: 'M' };
const adultHolder = { ...base, last_name: 'Bianchi', name: 'Anna', dob: '01/01/1975', email: 'anna@example.com', buyer_gender: 'F', user_last_name: 'Bianchi', user_name: 'Paolo', user_dob: '01/02/2000', user_province: 'CO', user_gender: 'M' };
const oldRowNoHolder = { ...base, last_name: 'Verdi', name: 'Gino', dob: '01/01/1970', email: 'gino@example.com' };
const fullPrice = { ...base, discount_type: 'Full Price', last_name: 'Neri', name: 'Sara', email: 'sara@example.com', buyer_gender: 'F' };

test('Fake 18 uses the ticket holder: adult buyer for a child is not fake; adult holder is', () => {
  const gameDate = new Date(2026, 10, 15);
  const check = (row) => crmHolder.checkUnder18({ discountType: row.discount_type, holderLastName: row.user_last_name, holderFirstName: row.user_name, holderDob: row.user_dob, gameDate });
  assert.equal(check(parentBuysForChild).status, 'valid');
  assert.equal(check(adultHolder).status, 'fake');
  assert.equal(check(adultHolder).holderAge, 26);
  assert.equal(check(oldRowNoHolder).status, 'unverifiable');
  assert.equal(check(fullPrice), null);
  assert.equal(crmHolder.checkUnder18({ discountType: 'Under 18', holderLastName: null, holderFirstName: undefined, holderDob: null, gameDate }).status, 'unverifiable');
  // 18th birthday on the game date counts as 18
  assert.equal(crmHolder.checkUnder18({ discountType: 'Under 18', holderLastName: 'X', holderFirstName: 'Y', holderDob: '15/11/2008', gameDate }).status, 'fake');
});

test('server stats: Fake 18 counts holders, not-verifiable rows apart; buyer numbers unchanged', () => {
  const rows = [parentBuysForChild, adultHolder, oldRowNoHolder, fullPrice];
  const stats = computeCRMStats(rows);
  assert.deepEqual(plain(stats.fake18), { count: 1, tickets: 1, opportunityCost: 10, unverifiableTickets: 1 });
  assert.equal(stats.topCustomers.find(c => c.name === 'Anna Bianchi').isFake18, true);
  assert.equal(stats.topCustomers.find(c => c.name === 'Gino Verdi').isFake18, false);

  // Without the new columns every buyer number is the same as with them.
  const strip = r => Object.fromEntries(Object.entries(r).filter(([k]) => !k.startsWith('user_') && k !== 'buyer_gender'));
  const legacy = computeCRMStats(rows.map(strip));
  for (const key of ['totalTickets', 'totalRevenue', 'totalCommercialValue', 'uniqueCustomers', 'ageBreakdown', 'locationBreakdown',
    'discountBreakdown', 'paymentBreakdown', 'zoneBreakdown', 'sellTypeBreakdown', 'zoneByAge', 'zoneByLocation', 'capacityBreakdown']) {
    assert.deepEqual(plain(stats[key]), plain(legacy[key]), key);
  }
  assert.equal(stats.topCustomers.length, legacy.topCustomers.length);
});

test('server stats: holder demographics fall back to the buyer; gender and coverage', () => {
  const stats = computeCRMStats([parentBuysForChild, adultHolder, oldRowNoHolder, fullPrice]);
  assert.deepEqual(plain(stats.holderCoverage), { tickets: 4, withHolderData: 2 });
  assert.equal(stats.holderLocationBreakdown.Milano.count, 1);
  assert.equal(stats.holderLocationBreakdown.Como.count, 1);
  assert.equal(stats.holderLocationBreakdown.Varese.count, 2); // two rows without holder → buyer's VA
  assert.equal(stats.holderAgeBreakdown['Under 25'].count, 1);
  assert.deepEqual(plain(stats.genderBreakdown.buyers), { M: 2, F: 2 });
  assert.deepEqual(plain(stats.genderBreakdown.holders), { M: 3, F: 1 }); // rows without holder use the buyer's gender
  const totalAges = rows => Object.values(rows).reduce((s, v) => s + v.count, 0);
  assert.equal(totalAges(stats.holderAgeBreakdown), totalAges(stats.ageBreakdown));
});

test('frontend records carry holder fields even when only later rows have them, NULLs are safe', () => {
  const many = Array.from({ length: 1500 }, (_, i) => ({ ...fullPrice, email: `p${i}@example.com` }));
  const slim = slimCRMRows([...many, { ...adultHolder, package: 'Premium', has_mem: 1, competition: 'LBA', user_email: null, fiscal_seal: 'x' }]);
  assert.equal('fiscal_seal' in slim.at(-1), false);
  const records = convertBigQueryToCRMData(slim);
  const last = records.at(-1);
  assert.equal(last.hasHolderData, true);
  assert.equal(last.holderFirstName, 'Paolo');
  assert.equal(last.holderDob, '01/02/2000');
  assert.equal(last.holderProvince, 'CO');
  assert.equal(last.package, 'Premium');
  assert.equal(last.hasMembership, true);
  assert.equal(last.competition, 'LBA');
  assert.equal(last.holderEmail, '');
  assert.equal(records[0].hasHolderData, false);
  assert.equal(records[0].hasMembership, false);
});

test('/api/crm/bigquery is guarded, not cached by the browser, and hides raw errors', () => {
  const start = serverSource.indexOf('app.get("/api/crm/bigquery"');
  assert.ok(start > 0);
  const route = serverSource.slice(start, serverSource.indexOf('\n});', start));
  const guard = route.indexOf('hasMembershipAccess(');
  assert.ok(guard > 0, 'access check missing');
  assert.ok(guard < route.indexOf('loadCRMCache('), 'access must be checked before loading data');
  assert.match(route, /Cache-Control', 'private, no-store'/);
  assert.match(route, /status\(401\)/);
  assert.match(route, /status\(403\)/);
  assert.doesNotMatch(route, /error\.message/);
  const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const calls = app.match(/fetch\('\/api\/crm\/bigquery[^)]*\)/g) || [];
  assert.ok(calls.length >= 3);
  for (const call of calls) assert.match(call, /credentials: 'include'/);
});
