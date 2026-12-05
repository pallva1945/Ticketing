import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import fs from 'node:fs';
import {
  buildFinanceCostData, buildFinanceRevenueRows, financePeriods, createFinanceLedgerCache,
  COST_SECTION_MAP, FINANCE_SOURCE_MESSAGE,
} from '../server/financeLedger.ts';
import { registerFinanceLedgerRoutes } from '../server/financeLedgerRoutes.ts';
import { parseVb, parseVenue, parseBops } from './finance-parser-harness.mjs';

const periods = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01'];
const line = (site_tab, site_section, site_line, values) => values.map((amount, i) => ({
  site_tab, site_section, site_line, period: periods[i], amount,
}));
const rows = [
  ...line('sga', 'Team Operations', 'Travel - Flight', [4062.45, 22945.44, 29017.78, 9898.16]),
  ...line('sga', 'Financial', 'Bank Charges', [1166.74, 997.67, 2036.75, 6474.48]),
  ...line('sga', 'Office', 'All zero', [0, 0, 0, 0]),
  ...line('vb', 'Revenue / Sponsorship', 'Sponsorship', [12250, 12250, 12250, 12250]),
  ...line('vb', 'Cost of Sales / BOPS', 'Coaches', [100, 200, 300, 400]),
  ...line('vb', 'SG&A / Office', 'General expenses', [100, 200, 300, 400]),
  ...line('vb', 'SG&A / Labor', 'Employees', [10, 20, 30, 40]),
  ...line('vb', 'SG&A / Professional Services', 'Accounting', [1, 2, 3, 4]),
  ...line('vb', 'SG&A / Utilities', 'Electricity', [4, 3, 2, 1]),
  ...line('vb', 'SG&A / Maintenance', 'Repairs', [1, 2, 3, 4]),
  ...line('venue_rev', 'Venue Operations', 'Reimbursement for Venue Upgrades', [17094.71, 17094.71, 17094.71, 17094.71]),
  ...line('bops_rev', 'BOps', 'LBA Distribution', [0, 0, 17000, 17000]),
];

test('cost adapter preserves the exact section/line contract, credits and zero-filled calendar slots', () => {
  const data = buildFinanceCostData(rows);
  assert.deepEqual(Object.keys(data), Object.values(COST_SECTION_MAP));
  assert.deepEqual(data.team_ops[0].values, [4062.45, 22945.44, 29017.78, 9898.16]);
  assert.deepEqual(data.financial[0].values, [1166.74, 997.67, 2036.75, 6474.48]);
  assert.equal(data.office.length, 0);
  assert.equal(data.team_ops[0].total, 65923.83);
  assert.ok(/^#[0-9a-f]{6}$/.test(data.team_ops[0].color));
  const creditRows = [
    { site_tab: 'sga', site_section: 'Office', site_line: 'Credit', period: '2026-07-01', amount: -25.45 },
    { site_tab: 'sga', site_section: 'Office', site_line: 'Credit', period: '2026-10-01', amount: 25.45 },
    { site_tab: 'sga', site_section: 'Office', site_line: 'Credit', period: '2026-07-01', amount: -0.1 },
  ];
  assert.deepEqual(financePeriods(creditRows), periods);
  assert.deepEqual(buildFinanceCostData(creditRows).office[0].values, [-25.55, 0, 0, 25.45]);
  assert.equal(buildFinanceCostData(creditRows).office[0].total, -0.1);
});

test('revenue rows round-trip through the existing parsers without subtotal double-counting', () => {
  const vbRows = buildFinanceRevenueRows(rows, 'vb_pnl');
  assert.deepEqual(vbRows[0], ['', 'Jul 26', 'Aug 26', 'Sep 26', 'Oct 26', 'YTD']);
  const vb = parseVb(vbRows);
  assert.equal(vb.monthCount, 4);
  assert.deepEqual(vb.revenueSections.find(section => section.key === 'sponsorship').values.slice(0, 4), [12250, 12250, 12250, 12250]);
  assert.equal(vb.revenueSections[0].total, 49000);
  assert.equal(vb.sgaSections.find(section => section.key === 'office').total, 1000);
  assert.equal(vb.sgaSections.find(section => section.key === 'labor_ps').total, 110);
  assert.equal(vb.sgaSections.find(section => section.key === 'utilities_maint').total, 20);
  assert.equal(vb.cosSections[0].total, 1000);
  assert.ok(vbRows.some(row => row[0] === 'Total Revenue'));
  const venue = parseVenue(buildFinanceRevenueRows(rows, 'venue_ops'));
  assert.deepEqual(venue.monthlyRevenue[0].values.slice(0, 4), [17094.71, 17094.71, 17094.71, 17094.71]);
  const bops = parseBops(buildFinanceRevenueRows(rows, 'bops'));
  assert.deepEqual(bops.monthlyRevenue[0].values.slice(0, 4), [0, 0, 17000, 17000]);
});

test('adapters preserve negative revenue and published months beyond October, irrespective of input order', () => {
  const november = { site_tab: 'bops_rev', site_section: 'BOps', site_line: 'Credit', period: '2026-11-01', amount: -1234.56 };
  const data = [...rows, november].reverse();
  assert.equal(financePeriods(data).at(-1), '2026-11-01');
  assert.equal(buildFinanceCostData(data).team_ops[0].values.length, 5);
  assert.equal(parseBops(buildFinanceRevenueRows(data, 'bops')).monthlyRevenue.find(row => row.name === 'Credit').values[4], -1234.56);
  assert.throws(() => buildFinanceCostData([...rows, { ...november, site_tab: 'sga', site_section: 'Unmapped' }]), /Unknown finance cost section/);
  assert.throws(() => buildFinanceRevenueRows([...rows, { ...november, site_tab: 'vb', site_section: 'Unmapped' }], 'vb_pnl'), /Unknown finance VB section/);
});

test('a publication cutoff with only July never enters the legacy annual or half-year parser', () => {
  const july = rows.filter(row => row.period === periods[0]).map(row => row.site_tab === 'bops_rev' ? { ...row, amount: 17000 } : row);
  assert.equal(parseVb(buildFinanceRevenueRows(july, 'vb_pnl')).monthCount, 1);
  assert.deepEqual(parseVenue(buildFinanceRevenueRows(july, 'venue_ops')).monthlyRevenue[0].values, [17094.71, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(parseBops(buildFinanceRevenueRows(july, 'bops')).monthlyRevenue[0].values, [17000, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
});

test('10-minute cache coalesces requests and never serves expired data after an error', async () => {
  let time = 0, calls = 0, fail = false;
  const load = createFinanceLedgerCache(async () => { calls++; if (fail) throw new Error('Access Denied: finance'); return rows; }, 600000, () => time);
  await Promise.all([load(), load(), load(), load()]);
  assert.equal(calls, 1);
  time = 599999;
  await load();
  assert.equal(calls, 1);
  time = 600000; fail = true;
  await assert.rejects(load(), /Access Denied: finance/);
  assert.equal(calls, 2);
  fail = false;
  await load();
  assert.equal(calls, 3);
});

test('only the four migrated feeds intercept legacy routes, and failed reads cannot reach PostgreSQL fallbacks', async () => {
  const app = express();
  app.use(express.json());
  registerFinanceLedgerRoutes(app, async () => rows);
  let legacyCalls = 0;
  app.use((_req, res) => { legacyCalls++; res.json({ legacy: true }); });
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    for (const path of ['/api/costs/upload', '/api/costs/sync-sheet', '/api/costs/sheet-config',
      ...['bops', 'venue_ops', 'vb_pnl'].flatMap(module => [`/api/revenue/sheet-config/${module}`, `/api/revenue/sync-sheet/${module}`])]) {
      for (const method of ['GET', 'POST']) {
        const response = await fetch(base + path, { method });
        assert.equal(response.status, 410);
        assert.equal((await response.json()).message, FINANCE_SOURCE_MESSAGE);
      }
    }
    const costs = await (await fetch(base + '/api/costs/data')).json();
    assert.deepEqual(costs.periods, periods);
    assert.deepEqual(costs.data.team_ops[0].values, [4062.45, 22945.44, 29017.78, 9898.16]);
    for (const module of ['vb_pnl', 'venue_ops', 'bops']) {
      const result = await (await fetch(`${base}/api/revenue/sheet-data/${module}`)).json();
      assert.equal(result.source, 'bigquery-finance');
    }
    assert.equal(legacyCalls, 0);
    for (const module of ['five_year', 'energy', 'van', 'gameday', 'sponsorship', 'merchandising', 'ticketing']) {
      for (const path of ['sheet-data', 'sheet-config', 'sync-sheet']) {
        const response = await fetch(`${base}/api/revenue/${path}/${module}`);
        assert.equal((await response.json()).legacy, true);
      }
    }
    assert.equal(legacyCalls, 21);
  } finally { await new Promise(resolve => server.close(resolve)); }
  const failing = express();
  registerFinanceLedgerRoutes(failing, async () => { throw new Error('Access Denied: Table ticketing-migration:finance.site_lines_monthly'); });
  failing.use((_req, res) => res.status(500).json({ legacyFallbackWasUsed: true }));
  const errorServer = failing.listen(0, '127.0.0.1');
  await new Promise(resolve => errorServer.once('listening', resolve));
  try {
    for (const path of ['/api/costs/data', '/api/revenue/sheet-data/vb_pnl', '/api/revenue/sheet-data/venue_ops', '/api/revenue/sheet-data/bops']) {
      const response = await fetch(`http://127.0.0.1:${errorServer.address().port}${path}`);
      assert.equal(response.status, 503);
      assert.deepEqual(await response.json(), {
        success: false, message: 'Access Denied: Table ticketing-migration:finance.site_lines_monthly', source: 'bigquery-finance',
      });
    }
  } finally { await new Promise(resolve => errorServer.close(resolve)); }
});

test('finance routes precede the old handlers and migrated overwrite controls are hidden', () => {
  const source = fs.readFileSync(new URL('../server/index.ts', import.meta.url), 'utf8');
  assert.ok(source.indexOf('registerFinanceLedgerRoutes(app)') < source.indexOf('app.post("/api/costs/upload"'));
  for (const file of ['CostCenter', 'BOpsDashboard', 'VenueOpsDashboard', 'VareseBasketballDashboard']) {
    const source = fs.readFileSync(new URL(`../src/components/${file}.tsx`, import.meta.url), 'utf8');
    assert.match(source, /const SHEET_CONTROLS_ENABLED = false/);
    assert.doesNotMatch(source.slice(source.indexOf('  useEffect(() =>'), source.indexOf('  }, []);') + 10), /sheet-config/);
  }
});
