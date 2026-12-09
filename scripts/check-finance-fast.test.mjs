// Live check (reads BigQuery, read-only): the stored copies (`_t` tables + live overlay)
// must give the same numbers as the views. Run with `npm run check:finance-fast`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { getBigQueryClient } from '../src/services/bigQueryService.ts';
import { toFastSql } from '../src/services/financeFastTables.ts';
import { buildSummaryQuery } from '../server/bookkeepingQuery.ts';
import { buildCaseMonthsQuery } from '../server/bookkeepingCases.ts';
import { shapePl } from '../server/financeReports.ts';

const bq = getBigQueryClient();
const read = async (query, params = {}) => (await bq.query({ query, params, location: 'EU', useQueryCache: false }))[0];
const both = async (q) => Promise.all([read(q.query, q.params), read(toFastSql(q.query), q.params)]);

const counters = rows => {
  const c = { reviewed: 0, unreviewed: 0, changed_since_review: 0, decided: 0, total: 0 };
  for (const r of rows) { c[r.review_status] = (c[r.review_status] ?? 0) + Number(r.n); c.total += Number(r.n); }
  return c;
};

// Expected figures are the live books (the views), never saved literals: the books keep changing.
test('Review counters: every in-ledger movement reviewed and 0 open cases, views = stored copies', async () => {
  const [view, fast] = await both(buildSummaryQuery('yes'));
  assert.deepEqual(counters(fast), counters(view));
  assert.ok(counters(fast).total > 0);
  assert.equal(counters(fast).reviewed, counters(fast).total);
  console.log(`# reviewed in-ledger movements: ${counters(fast).reviewed} of ${counters(fast).total}`);
  const [mView, mFast] = await both(buildCaseMonthsQuery());
  const open = rows => rows.reduce((a, r) => a + Number(r.open_cases), 0);
  assert.equal(open(mFast), open(mView));
  assert.equal(open(mFast), 0);
});

test('Finance P&L: PV net result per closed month, views = stored copies', async () => {
  const q = { query: 'SELECT period, report_line, statement_section, kind, actual, budget, closed_month FROM `ticketing-migration.finance.fin_pl_monthly` ORDER BY period, statement_section, report_line' };
  const shape = rows => shapePl(rows.map(r => ({
    period: typeof r.period === 'string' ? r.period : r.period.value, report_line: r.report_line, statement_section: r.statement_section,
    kind: r.kind, actual: r.actual == null ? null : Number(r.actual), budget: r.budget == null ? null : Number(r.budget), closed_month: r.closed_month === true,
  })));
  const [view, fast] = (await both(q)).map(shape);
  const closed = view.months.filter(m => m.closed).map(m => m.month);
  assert.ok(closed.includes('2026-11'), 'November 2026 is closed');
  const net = (rep, month) => rep.net.actual[rep.months.findIndex(m => m.month === month)];
  for (const month of closed) {
    assert.ok(Number.isFinite(net(view, month)), month);
    assert.equal(Math.round(net(fast, month)), Math.round(net(view, month)), month);
  }
  console.log(`# PV net result: ${closed.map(m => `${m} ${Math.round(net(view, m))}`).join(', ')}`);
});
