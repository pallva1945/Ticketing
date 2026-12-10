// Monthly board report: books by area for one closed month, section order, finance only when allowed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { booksMonthSummary } from '../src/utils/monthlyBoardReport.ts';
import { monthlyBoardReportHtml } from '../src/components/monthlyBoardReportHtml.ts';

const rows = [
  { vertical: 'Ticketing', period: '2026-10-01', closed_month: true, goal_revenue: 100, earned_revenue: 120 },
  { vertical: 'Ticketing', period: '2026-11-01', closed_month: true, goal_revenue: 200, earned_revenue: 150 },
  { vertical: 'Ticketing', period: '2026-12-01', closed_month: false, goal_revenue: 300, earned_revenue: null },
  { vertical: 'BOps', period: '2026-11-01', closed_month: true, goal_revenue: 50, earned_revenue: 40 },
  { vertical: 'EBP', period: '2026-11-01', closed_month: true, goal_revenue: 999, earned_revenue: 999 },
];
const row = (label, v) => ({ label, actual: [v, v], budget: [v - 1, v - 1], ytd: { actual: 2 * v, budget: 2 * v - 2, variance: 2, variancePct: 0.01 } });
const pl = { updatedAt: '', fiscalYear: '2026/27', months: [{ month: '2026-10', closed: true }, { month: '2026-11', closed: true }], closedMonths: ['2026-10', '2026-11'],
  revenue: { id: 'r', title: 'Revenue', lines: [row('GameDay Rev', 10)], subtotal: row('Total revenue', 10) },
  costs: [{ id: 'c', title: 'Cost of sales', lines: [row('BOps', -4)], subtotal: row('Total cost of sales', -4) }],
  ebitda: row('EBITDA', 6), below: { id: 'b', title: 'Below EBITDA', lines: [], subtotal: row('Total below', 0) }, net: row('Net result', 6) };
const bs = { updatedAt: '', columns: [{ monthEnd: '2026-06-01', date: '2026-06-30', opening: true }, { monthEnd: '2026-11-01', date: '2026-11-30', opening: false }],
  sides: [{ id: 'assets', title: 'Total assets', blocks: [{ block: 'Fixed assets', lines: [{ ord: 1, line: 'Tangible assets', values: [1, 3], change: 2 }], subtotal: [1, 3], change: 2 }], total: [1, 3], change: 2 }],
  difference: [0, 0] };
const cf = { updatedAt: '', months: ['2026-10', '2026-11'], blocks: [{ block: 'Operating', lines: [{ line: 'Result', values: [5, 7], ytd: 12 }], subtotal: [5, 7], ytd: 12 }], reconcile: null, net: null };
const base = { month: '2026-11', generatedOn: '2026-12-10', gameDay: { pages: '<article class="page">GD1</article><article class="page">GD2</article>', count: 2 },
  merch: { error: 'Dati XShop non disponibili.' } };

test('books: month and July→month from closed months only, EBP left out', () => {
  const b = booksMonthSummary(rows, '2026-11');
  const tk = b.areas.find(a => a.label === 'Ticketing');
  assert.deepEqual([tk.monthGoal, tk.monthEarned, tk.ytdGoal, tk.ytdEarned, tk.seasonGoal], [200, 150, 300, 270, 600]);
  assert.equal(b.total.ytdEarned, 310);
  assert.ok(!b.areas.some(a => a.label === 'EBP'));
  assert.equal(booksMonthSummary(rows, '2026-12').areas[0].monthEarned, null);
});

test('sections in order, unavailable section is stated, finance shown when allowed', () => {
  const html = monthlyBoardReportHtml({ ...base, books: booksMonthSummary(rows, '2026-11'), finance: { pl, bs, cf } });
  const at = s => html.indexOf(s);
  assert.ok(at('Report mensile al Consiglio') < at('GD1') && at('GD1') < at('Sezione non disponibile') && at('Sezione non disponibile') < at('BOps · Advanced report') && at('BOps · Advanced report') < at('Conto economico</h1>'));
  assert.equal((html.match(/<article class="page/g) || []).length, 1 + 2 + 1 + 1 + 2);
  assert.match(html, /Tangible assets/); // merch failed → 1 page, so finance starts at page 6
  assert.match(html, /pagina 6 · conto economico/);
});

test('without Finance access no financial figure is in the document', () => {
  const html = monthlyBoardReportHtml({ ...base, books: null, finance: { restricted: true } });
  assert.match(html, /Sezione riservata/);
  assert.doesNotMatch(html, /Tangible assets|GameDay Rev|EBITDA/);
});
