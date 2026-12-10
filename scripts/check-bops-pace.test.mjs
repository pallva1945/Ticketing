import test from 'node:test';
import assert from 'node:assert/strict';
import { bopsPace } from '../src/utils/bopsPace.ts';

const rows = [
  ['2026-07-01', true, 0, 0], ['2026-08-01', true, 0, 0], ['2026-09-01', true, 40000, 21124.13],
  ['2026-10-01', true, 40000, 34457.46], ['2026-11-01', true, 40000, 34457.46], ['2026-12-01', false, 40000, null],
].map(([period, closed_month, goal_revenue, earned_revenue]) => ({ vertical: 'BOps', period, closed_month, goal_revenue, earned_revenue, cost: null, home_games_played: null, earned_source: null }));
const summary = { vertical: 'BOps', goal_full_year: 400000, goal_to_date: 120000, earned_to_date: 90039.05, closed_months: 5, last_closed_period: '2026-11-01', home_games_to_date: 0 };

test('BOps pace: closed months only, behind budget is red', () => {
  const p = bopsPace(summary, rows);
  assert.equal(p.diff, -29960.95);
  assert.equal(p.ahead, false);
  assert.equal(Math.round(p.pctOfGoal * 1000) / 10, 75);
  assert.equal(Math.round(p.pctOfSeason * 1000) / 10, 22.5);
  assert.equal(p.paceOfSeason, 0.3);
  assert.deepEqual(p.months.map(m => [m.period, m.goal, m.earned, m.ahead]), [
    ['2026-09-01', 40000, 21124.13, false], ['2026-10-01', 40000, 34457.46, false], ['2026-11-01', 40000, 34457.46, false]]);
  assert.equal(bopsPace(null, rows), null);
  assert.equal(bopsPace({ ...summary, earned_to_date: 120000 }, rows).ahead, true);
});

test('BOps pace matches the live books route (needs the Dev Server)', async () => {
  const r = await fetch('http://127.0.0.1:5000/api/corp/verticals').then(x => x.json());
  const p = bopsPace(r.verticals.BOps, r.rows);
  const closed = r.rows.filter(x => x.vertical === 'BOps' && x.closed_month);
  const goal = closed.reduce((s, x) => s + Math.round(x.goal_revenue * 100), 0) / 100;
  assert.equal(p.goalToDate, goal);
  assert.ok(p.months.every(m => r.closedPeriods.includes(m.period)));
});
