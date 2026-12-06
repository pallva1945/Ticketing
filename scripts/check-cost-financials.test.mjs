import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import fs from 'node:fs';
import { accrual, scaleBopsSeason, scaleLabor, costCenterTotals, costLineSubtitle } from '../src/utils/costFinancials.ts';
import { aggregateLaborRows } from '../server/laborFinancials.ts';
import { createCostFinancialReaders, financialCache } from '../server/costFinancialSheets.ts';
import { registerBopsCostRoutes } from '../server/bopsCostRoutes.ts';
import { renderCostOverview, renderCostDetails, renderCostVerticals } from './cost-center-render-harness.mjs';
import { formatEuro } from '../src/utils/currency.ts';
import { parseBopsCostSheet } from '../src/utils/bopsCostSheet.ts';

// Synthetic fixture only: no real employee information is stored in this test.
const header = ['Person', 'Department', 'Role', 'Agree Net', 'House', 'Car', 'Food', 'Total Cost', 'Other Taxes', 'Other Taxes'];
const laborRows = () => [
  header,
  ['SYNTHETIC_PERSON_A', 'Department Alpha', 'SYNTHETIC_ROLE', 300, 50, 30, 20, 600],
  ['SYNTHETIC_PERSON_B', 'Department Alpha', 'SYNTHETIC_ROLE', 200, 25, 15, 10, 300],
  ['SYNTHETIC_PERSON_C', 'Department Beta', 'SYNTHETIC_ROLE', 50, 0, 0, 10, 100],
  [], ['', '', '', 550, 75, 45, 40, 1000],
  ['PV Amount', '', '', '', '', '', '', 800],
  ['VB Amount', '', '', '', '', '', '', 200],
];
const bopsRows = () => [
  ['Category', '26/27'],
  ...['Players', 'Coaches', 'Managment', 'Staff'].flatMap(label => [[label], ['Salaries', 100], ['Taxes', 20], ['Agents', 5], [`${label} Related Cost`, 10], [`Total ${label}`, 135]]),
  ['AnR'], ['Personnel', 30], ['Soft and Services', 20], ['Total AnR', 50],
  ['Luxury Tax', 10], ['Total Bops', 600], ['Net Salary to BOps Ratio', 0.4],
];
const permissions = {
  authenticateUser: req => req.headers['x-test-user'] ? { email: 'synthetic@example.invalid' } : null,
  authenticateAdmin: (_req, res) => { res.status(403).json({ success: false }); return null; },
  getUserByEmail: async () => ({ id: 1, status: 'active', access_level: 'partial', expires_at: null }),
  getUserPermissions: async () => ['cost'],
};

test('BOps accrues only September–June; Labor July–June; both clamp at the season boundaries', () => {
  const expected = [
    ['2026-06-01', 0, 0], ['2026-07-01', 0, 1], ['2026-08-01', 0, 2],
    ['2026-09-01', 1, 3], ['2026-10-01', 2, 4], ['2026-12-01', 4, 6],
    ['2027-01-01', 5, 7], ['2027-06-01', 10, 12], ['2027-07-01', 10, 12],
  ];
  for (const [cutoff, bops, labor] of expected) {
    assert.deepEqual(accrual(cutoff, 'bops'), { months: bops, factor: bops / 10 });
    assert.deepEqual(accrual(cutoff, 'labor'), { months: labor, factor: labor / 12 });
  }
  assert.throws(() => accrual('', 'bops'), /cut-off/);
  assert.throws(() => accrual('2026-13-01', 'labor'), /cut-off/);
  assert.equal(accrual('2026-10-01', 'bops', '25/26').factor, 1);
});

test('Labor aggregates by dynamic Department, computes taxes and PV share, and never exports people or roles', () => {
  const annual = aggregateLaborRows(laborRows());
  assert.equal(annual.departments.length, 1);
  assert.deepEqual(annual.departments[0], { department: 'Department Alpha', headcount: 3, netSalary: 440, taxes: 232, relatedCost: 128, total: 800 });
  assert.deepEqual(annual.totals, { headcount: 3, netSalary: 440, taxes: 232, relatedCost: 128, total: 800 });
  assert.equal(annual.pvShare, 0.8);
  const ytd = scaleLabor(annual, 4 / 12);
  assert.equal(ytd.totals.total, 266.67);
  assert.equal(ytd.totals.headcount, 3);
  assert.deepEqual(Object.keys(ytd.departments[0]).sort(), ['department', 'headcount', 'netSalary', 'relatedCost', 'taxes', 'total']);
  assert.doesNotMatch(JSON.stringify({ annual, ytd }), /SYNTHETIC_PERSON|SYNTHETIC_ROLE|Agree Net|"person"|"role"/);
});

test('Labor financial columns are matched by header, duplicate unused tax headers are harmless, and error text never echoes cells', () => {
  const rows = laborRows();
  const order = [7, 1, 4, 0, 3, 2, 6, 5, 8, 9];
  const shuffled = rows.map(row => order.map(index => row[index]));
  assert.deepEqual(aggregateLaborRows(shuffled), aggregateLaborRows(rows));
  const blankPersonHeader = laborRows(); blankPersonHeader[0] = ['', ...header.slice(1)];
  assert.equal(aggregateLaborRows(blankPersonHeader).totals.headcount, 3);
  const invalid = laborRows(); invalid[1][7] = 'SYNTHETIC_PERSON_PRIVATE_AMOUNT';
  assert.throws(() => aggregateLaborRows(invalid), error => /invalid Labor financial/.test(error.message) && !error.message.includes('SYNTHETIC'));
  const missing = laborRows(); missing[0] = [...header]; missing[0][3] = 'Wrong header';
  assert.throws(() => aggregateLaborRows(missing), /Agree Net/);
  const badTotal = laborRows(); badTotal[5][7] = 1100;
  assert.throws(() => aggregateLaborRows(badTotal), /reconcile/);
});

test('all BOps monetary fields use the same YTD factor, but ratios and category labels do not scale', () => {
  const category = name => ({ name, salaries: 100, taxes: 20, agents: 10, relatedCost: 30, total: 160 });
  const annual = { season: '26/27', players: category('Players'), coaches: category('Coaches'), management: category('Management'), staff: category('Staff'), anr: { personnel: 40, softServices: 60, total: 100 }, luxuryTax: 20, totalBops: 7937785, netSalaryRatio: 0.5 };
  const ytd = scaleBopsSeason(annual, 2 / 10);
  assert.equal(ytd.totalBops, 1587557);
  assert.deepEqual(ytd.players, { name: 'Players', salaries: 20, taxes: 4, agents: 2, relatedCost: 6, total: 32 });
  assert.deepEqual(ytd.anr, { personnel: 8, softServices: 12, total: 20 });
  assert.equal(ytd.luxuryTax, 4);
  assert.equal(ytd.netSalaryRatio, 0.5);
  assert.equal(scaleBopsSeason(annual, 0).totalBops, 0);
});

test('only aggregates are cached for ten minutes; publication changes update accruals; errors never serve stale snapshots', async () => {
  let time = 0, reads = 0, failure = false, cutoffFailure = false, cutoff = '2026-10-01';
  const settingsRead = [];
  const readers = createCostFinancialReaders({
    getSetting: async key => { settingsRead.push(key); return JSON.stringify({ sheetId: 'abcdefghijklmnopqrstuvwxyz', sheetName: 'Financial Format' }); },
    readRows: async (_id, name) => { reads++; if (failure) throw new Error('synthetic failure'); return name === 'Financial Format' ? bopsRows() : laborRows(); },
    loadFinanceLedger: async () => { if (cutoffFailure) throw new Error('cut-off unavailable'); return { rows: [{ period: cutoff }] }; },
  }, () => time);
  const [bops, labor] = await Promise.all([readers.bops(), readers.labor(), readers.bops(), readers.labor()]);
  assert.equal(reads, 2);
  assert.equal(bops.data[0].totalBops, 120);
  assert.equal(labor.data.totals.total, 266.67);
  assert.doesNotMatch(JSON.stringify(labor), /SYNTHETIC/);
  cutoff = '2026-11-01';
  assert.equal((await readers.bops()).data[0].totalBops, 180);
  assert.equal(reads, 2);
  cutoffFailure = true;
  await assert.rejects(readers.labor(), /cut-off/);
  cutoffFailure = false; failure = true; time = 600000;
  await assert.rejects(readers.labor(), /synthetic failure/);
  await assert.rejects(readers.bops(), /synthetic failure/);
  assert.ok(settingsRead.every(key => key === 'bops_cost_sheet_config'));
  failure = false;
  assert.equal((await readers.labor()).data.totals.headcount, 3);
});

test('source cache expiration fails closed and coalesces concurrent reads', async () => {
  let time = 0, reads = 0, failure = false;
  const cache = financialCache(async () => { reads++; if (failure) throw new Error('failed'); return { aggregate: 10 }; }, () => time);
  await Promise.all([cache.load(), cache.load()]);
  assert.equal(reads, 1);
  time = 599999; await cache.load(); assert.equal(reads, 1);
  time = 600000; failure = true; await assert.rejects(cache.load(), /failed/);
  assert.equal(reads, 2);
});

test('live subtitles and shared totals count Professional Services once, outside Labor', () => {
  const costs = { team_ops: [{ name: 'Team Operations', total: 416877 }], professional_services: [{ name: 'Accounting', total: 7665.86 }], gameday: Array.from({ length: 9 }, (_, i) => ({ name: `Category ${i}`, total: 1 })) };
  const totals = costCenterTotals(costs, 1587557, 222260);
  assert.equal(Math.round(totals.generalAdministrative), 424543);
  assert.equal(Math.round(totals.sga), 646803);
  assert.equal(totals.labor, 222260);
  assert.equal(totals.costOfSales, 1587566);
  const t = value => value;
  assert.equal(costLineSubtitle([...costs.gameday, { name: 'Zero', total: 0 }], t), '9 categories');
  assert.equal(costLineSubtitle([], t), 'No costs recorded YTD');
  assert.equal(costLineSubtitle([{ name: 'Events', total: 13102.31 }, { name: 'Materials and Advertising', total: 15868.72 }], t, 2), 'Materials and Advertising: 54.8% · Events: 45.2%');
  const overview = fs.readFileSync(new URL('../src/components/CostCenter.tsx', import.meta.url), 'utf8');
  const verticals = fs.readFileSync(new URL('../src/components/VerticalsPnL.tsx', import.meta.url), 'utf8');
  assert.ok(overview.includes('costCenterTotals(costData'));
  assert.ok(verticals.includes('costCenterTotals(costData'));
  for (const source of [overview, verticals]) assert.doesNotMatch(source, /511145|3989726|1691290/);
  assert.doesNotMatch(overview, /78%|10\.3%|66\.3%|82\.6%|79\.7%|20 \{t\('headcount'\)/);
});

test('changing BOps configuration cannot repopulate the cache with an earlier in-flight source', async () => {
  const completions = [];
  const cache = financialCache(() => new Promise(resolve => completions.push(resolve)));
  const old = cache.load();
  cache.clear();
  const fresh = cache.load();
  completions[1]({ total: 20 }); await fresh;
  completions[0]({ total: 10 }); await old;
  assert.equal((await cache.load()).data.total, 20);
});

test('Labor API exposes only authorized department aggregates, never private cells or provider errors; P&L gets totals only', async () => {
  let fail = false, pages = ['cost'], reads = 0;
  const app = express();
  registerBopsCostRoutes(app, {
    ...permissions, getUserPermissions: async () => pages,
    loadLabor: async () => { reads++; if (fail) throw new Error('SYNTHETIC_PERSON_PRIVATE_PROVIDER_ERROR'); const annual = aggregateLaborRows(laborRows()); return { success: true, annual, data: scaleLabor(annual, 4 / 12) }; },
    loadBops: async () => ({ success: true, data: [{ season: '26/27', totalBops: 120 }], cutoff: '2026-10-01' }),
  });
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const base = `http://127.0.0.1:${server.address().port}/api/costs`;
  const request = (path, auth = true) => fetch(base + path, { headers: auth ? { 'x-test-user': 'reader' } : {} });
  try {
    assert.equal((await request('/labor/data', false)).status, 401);
    assert.equal(reads, 0);
    const response = await request('/labor/data');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    const text = await response.text();
    assert.doesNotMatch(text, /SYNTHETIC|Person|Role|833476/);
    assert.equal(JSON.parse(text).data.totals.headcount, 3);
    assert.ok(JSON.parse(text).data.departments.every(row => row.headcount >= 2));
    assert.ok(JSON.parse(text).annual.departments.every(row => row.headcount >= 2));
    pages = ['pnl'];
    assert.equal((await request('/labor/data')).status, 403);
    assert.equal((await request('/bops/data')).status, 403);
    const summary = await (await request('/financial-summary')).json();
    assert.deepEqual(summary, { success: true, bops: 120, labor: 266.67, cutoff: '2026-10-01' });
    assert.equal('departments' in summary, false);
    pages = []; assert.equal((await request('/financial-summary')).status, 403);
    pages = ['cost']; fail = true;
    const failed = await request('/labor/data');
    assert.equal(failed.status, 503);
    assert.doesNotMatch(await failed.text(), /SYNTHETIC|PRIVATE/);
  } finally { await new Promise(resolve => server.close(resolve)); }
});

test('the actual overview renders live category counts, ledger badges, revised totals, and dynamic headcount', () => {
  const periods = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'];
  const costLine = (name, total) => ({ name, total, values: [total, 0, 0, 0], color: '#ef4444' });
  const costs = {
    gameday: Array.from({ length: 9 }, (_, index) => costLine(`Category ${index}`, index ? 1 : 115336)),
    sponsorship: [costLine('Events', 13102.31), costLine('Materials and Advertising', 15868.72)],
    merchandising: [costLine('Cogs', 26341)], venue_ops: [costLine('Arena - Rental', 8504)],
    team_ops: [costLine('Travel', 416877)], professional_services: [costLine('Accounting', 7665.86)],
  };
  const annualBops = parseBopsCostSheet(bopsRows())[0]; annualBops.totalBops = 7937785;
  const bops = { data: [scaleBopsSeason(annualBops, 0.2)], annualData: [annualBops] };
  const annual = aggregateLaborRows(laborRows());
  const labor = { data: { ...scaleLabor(annual, 4 / 12), totals: { ...annual.totals, total: 222260 } } };
  const markup = renderCostOverview({ costs, bops, labor, periods });
  const text = markup.replace(/<[^>]*>/g, ' ').replace(/&#x27;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ');
  assert.match(text, /9 categories/);
  assert.match(text, /Materials and Advertising: 54\.8% · Events: 45\.2%/);
  assert.match(text, /€424[.,]543/);
  assert.match(text, /€646[.,]803/);
  assert.match(text, /€1[.,]587[.,]557/);
  assert.match(text, /3 headcount/);
  assert.match(text, /Professional Services/);
  assert.match(text, /BOps Financial sheet/);
  assert.match(text, /Labor Financials sheet/);
  assert.equal((text.match(/YTD prorated/g) || []).length, 2);
  assert.equal((text.match(/Open full season/g) || []).length, 2);
  assert.doesNotMatch(text, /Google Sheet|VB P&L Sheet|Stock|Campus - Rental|Internal \+ External|12 categories/);
  assert.ok((text.match(/Ledger/g) || []).length >= 5);
});

test('BOps and Labor details render full-season values while overview/API YTD values stay separate', () => {
  const category = { name: 'Players', salaries: 100, taxes: 20, agents: 5, relatedCost: 10, total: 135 };
  const annualData = ['22/23', '23/24', '24/25', '25/26', '26/27'].map((season, index) => ({
    season, players: category, coaches: { ...category, name: 'Coaches' },
    management: { ...category, name: 'Management' }, staff: { ...category, name: 'Staff' },
    anr: { personnel: 30, softServices: 20, total: 50 }, luxuryTax: 10,
    totalBops: index === 4 ? 7937785 : (index + 1) * 1000, netSalaryRatio: 0.4,
  }));
  const bops = { annualData, data: annualData.map(row => scaleBopsSeason(row, 0.2)), months: 2 };
  const annual = aggregateLaborRows(laborRows());
  const labor = { annual, data: scaleLabor(annual, 4 / 12), months: 4 };
  const markup = renderCostDetails({ bops, labor, isAdmin: true });
  const bopsText = markup.bops.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  const laborText = markup.labor.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(bopsText, /€7[.,]937[.,]785/);
  assert.doesNotMatch(bopsText, /€1[.,]587[.,]557|YTD/);
  assert.ok(bopsText.includes('€4.000'));
  assert.doesNotMatch(bopsText, /Configure|Sync|Save source/);
  for (const season of annualData.map(row => row.season)) assert.ok(bopsText.includes(`${season} · Full season`));
  assert.match(laborText, /€800/);
  assert.match(laborText, /Total Labor Cost €800/);
  assert.doesNotMatch(laborText, /Total Labor Cost €267|YTD|4\/12/);
  assert.match(laborText, /Net Salary · Full season/);
  assert.match(laborText, /Full season/);
  assert.doesNotMatch(laborText, /SYNTHETIC_PERSON|SYNTHETIC_ROLE/);
  assert.equal(bops.data.at(-1).totalBops, 1587557);
  assert.equal(labor.data.totals.total, 266.67);
  const source = fs.readFileSync(new URL('../src/components/BOpsCostDashboard.tsx', import.meta.url), 'utf8');
  assert.match(source, /setServerSeasons\(result\.annualData\)/);
  assert.doesNotMatch(source, /accruedMonths|priorYtd|setServerSeasons\(.*result\.data/);
  assert.doesNotMatch(source, /sheet-config|sync-sheet|Configure|saveConfig/);
});

const privacyRows = spec => {
  let sequence = 0;
  const people = spec.flatMap(([department, count]) => Array.from({ length: count }, () =>
    [`SYNTHETIC_PERSON_${sequence++}`, department, 'SYNTHETIC_ROLE', 1000, 20, 30, 50, 1500]));
  const total = sequence * 1500;
  return [header, ...people, [], ['', '', '', '', '', '', '', total], ['PV Amount', '', '', '', '', '', '', total * 0.8]];
};

test('Labor suppresses singleton department identities before caching or returning annual/YTD aggregates', () => {
  const annual = aggregateLaborRows(privacyRows([
    ['Executive', 2], ['Sales', 3], ['Finance', 4], ['Admin', 2], ['Media', 2], ['Marketing', 4],
    ['Business Dev', 1], ['Legal', 1], ['Tech', 1],
  ]));
  assert.equal(annual.departments.length, 7);
  assert.deepEqual(annual.departments.find(row => row.department === 'Other'),
    { department: 'Other', headcount: 3, netSalary: 2400, taxes: 960, relatedCost: 240, total: 3600 });
  const ytd = scaleLabor(annual, 4 / 12);
  for (const data of [annual, ytd]) {
    assert.equal(data.totals.headcount, 20);
    assert.ok(data.departments.every(row => row.headcount >= 2));
    for (const key of ['headcount', 'netSalary', 'taxes', 'relatedCost', 'total']) {
      assert.ok(Math.abs(data.departments.reduce((sum, row) => sum + row[key], 0) - data.totals[key]) < 0.02);
    }
  }
  assert.equal(annual.totals.total, 24000); assert.equal(ytd.totals.total, 8000);
  assert.doesNotMatch(JSON.stringify({ annual, ytd }), /Business Dev|Legal|Tech|SYNTHETIC/);
  const rendered = renderCostDetails({ bops: { annualData: parseBopsCostSheet(bopsRows()) }, labor: { annual, data: ytd } });
  const text = rendered.labor.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');
  assert.match(text, /Departments 7 /);
  assert.match(text, /Other 3 /);
  assert.doesNotMatch(text, /Business Dev|Legal|Tech|SYNTHETIC/);
});

test('one-person Other is absorbed by the smallest safe department; existing Other merges and unsafe sources fail closed', () => {
  const one = aggregateLaborRows(privacyRows([['Large', 4], ['Smallest', 2], ['Private', 1]]));
  assert.equal(one.departments.find(row => row.department === 'Smallest').headcount, 3);
  assert.equal(one.departments.find(row => row.department === 'Smallest').total, 3600);
  assert.doesNotMatch(JSON.stringify(one), /Other|Private/);
  const combined = aggregateLaborRows(privacyRows([['Other', 2], ['Private', 1]]));
  assert.deepEqual(combined.departments.map(row => [row.department, row.headcount]), [['Other', 3]]);
  const onlySmall = aggregateLaborRows(privacyRows([['Secret A', 1], ['Secret B', 1]]));
  assert.deepEqual(onlySmall.departments.map(row => [row.department, row.headcount]), [['Other', 2]]);
  assert.throws(() => aggregateLaborRows(privacyRows([['Private', 1]])), /privacy-safe/);
});

test('one euro formatter groups four-digit amounts, preserves rounding, credit signs and accounting notation on all four pages', () => {
  for (const [value, expected] of [[0,'€0'],[999,'€999'],[1000,'€1.000'],[4000,'€4.000'],[3413,'€3.413'],
    [8504,'€8.504'],[4924,'€4.924'],[3300,'€3.300'],[14400,'€14.400'],[1499.6,'€1.500'],
    [7937784.83,'€7.937.785'],[-4000,'€-4.000']]) assert.equal(formatEuro(value), expected);
  assert.equal(formatEuro(-4000,{accounting:true}),'(€4.000)');
  assert.equal(formatEuro(-4000,{absolute:true}),'€4.000');
  for (const file of ['CostCenter','BOpsCostDashboard','LaborCostDashboard','VerticalsPnL']) {
    const source=fs.readFileSync(new URL(`../src/components/${file}.tsx`,import.meta.url),'utf8');
    assert.match(source,/import \{ formatEuro \} from '..\/utils\/currency'/);
    assert.doesNotMatch(source,/toLocaleString\('it-IT'|`€\$\{/);
  }
  const costs={team_ops:[{name:'Example',values:[4000],total:4000}],venue_ops:[{name:'Venue',values:[8504],total:8504}],gameday:[],merchandising:[],sponsorship:[]};
  const bops={annualData:[],data:[{season:'26/27',totalBops:3300}]};
  const labor={data:{totals:{total:4924}}};
  const pnl=renderCostVerticals({costs,bops,labor,periods:['2026-07-01']});
  assert.match(pnl,/€8\.924/);
  assert.doesNotMatch(pnl,/€\d{4}(?!\d)/);
});
