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

test('Review counters: 4,328 of 4,328 reviewed and 0 open cases, views = stored copies', async () => {
  const [view, fast] = await both(buildSummaryQuery('yes'));
  assert.deepEqual(counters(fast), counters(view));
  assert.equal(counters(fast).total, 4328);
  assert.equal(counters(fast).reviewed, 4328);
  const [mView, mFast] = await both(buildCaseMonthsQuery());
  const open = rows => rows.reduce((a, r) => a + Number(r.open_cases), 0);
  assert.equal(open(mFast), open(mView));
  assert.equal(open(mFast), 0);
});

test('Finance P&L: November 2026 net result for PV is -368,868, views = stored copies', async () => {
  const q = { query: 'SELECT period, report_line, statement_section, kind, actual, budget, closed_month FROM `ticketing-migration.finance.fin_pl_monthly` ORDER BY period, statement_section, report_line' };
  const shape = rows => shapePl(rows.map(r => ({
    period: typeof r.period === 'string' ? r.period : r.period.value, report_line: r.report_line, statement_section: r.statement_section,
    kind: r.kind, actual: r.actual == null ? null : Number(r.actual), budget: r.budget == null ? null : Number(r.budget), closed_month: r.closed_month === true,
  })));
  const [view, fast] = (await both(q)).map(shape);
  const nov = rep => rep.net.actual[rep.months.findIndex(m => m.month === '2026-11')];
  assert.equal(Math.round(nov(fast)), Math.round(nov(view)));
  assert.equal(Math.round(nov(fast)), -368868);
});
