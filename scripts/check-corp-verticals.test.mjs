// Live checks for the management-books source (/api/corp/verticals) plus a
// static check that no hardcoded 2026/27 goal survives in the listed files.
// Requires the Dev Server (port 5000, or CORP_API_BASE).
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import { summariseCorpRows, summarisePhaseGoals, PHASE_GOAL_SHARE, compareWithBooks, periodOf, closedCutoffFrom, filterToClosed, formatCutoffMonth, openMonthName } from '../src/utils/corpVerticals.ts';

const base = process.env.CORP_API_BASE || 'http://localhost:5000';
let payload;
async function corp() {
  if (!payload) {
    const response = await fetch(`${base}/api/corp/verticals`);
    assert.equal(response.status, 200, 'the route must answer from the books');
    payload = await response.json();
  }
  return payload;
}

test('the route returns the 8 verticals, 12 months each', async () => {
  const { verticals, rows } = await corp();
  assert.deepEqual(Object.keys(verticals).sort(), ['BOps', 'EBP', 'GameDay', 'Merchandising', 'Sponsorship', 'Ticketing', 'Varese Basketball', 'Venue Operations']);
  assert.equal(rows.length, 96);
});

// Expected values are read from the route (never literals): the books can be re-phased at any time.
const near = (actual, expected, label, tolerance = 1) => assert.ok(Math.abs(actual - expected) <= tolerance, `${label}: ${actual} (expected ${expected})`);
const sumCents = values => values.reduce((sum, value) => sum + Math.round(value * 100), 0) / 100;

// Budget totals fixed by management (Dec 2026): the arena share of the Merchandising goal moved to
// GameDay, so Ticketing + GameDay = 4,307,389 and the PV revenue goals still total 8,400,004.
test('Ticketing + GameDay full-year goal is 4,307,389', async () => {
  const { verticals } = await corp();
  near(verticals.Ticketing.goal_full_year + verticals.GameDay.goal_full_year, 4307389, 'Ticketing + GameDay');
});

test('total of the PV revenue goals is unchanged (8,400,004; EBP is not a PV home vertical)', async () => {
  const { verticals } = await corp();
  const pv = ['Ticketing', 'GameDay', 'Merchandising', 'Sponsorship', 'BOps', 'Venue Operations', 'Varese Basketball'];
  near(sumCents(pv.map(name => verticals[name].goal_full_year)), 8400004, 'PV revenue goals');
});

test('every summary equals the sum of its own monthly rows (goal, goal to date, earned)', async () => {
  const { rows, verticals, closedPeriods } = await corp();
  for (const [name, v] of Object.entries(verticals)) {
    const own = rows.filter(row => row.vertical === name);
    near(v.goal_full_year, sumCents(own.map(row => row.goal_revenue)), `${name} goal_full_year`, 0.01);
    near(v.goal_to_date, sumCents(own.filter(row => closedPeriods.includes(row.period)).map(row => row.goal_revenue)), `${name} goal_to_date`, 0.01);
    near(v.earned_to_date, sumCents(own.filter(row => row.closed_month).map(row => row.earned_revenue ?? 0)), `${name} earned_to_date`, 0.01);
  }
});

test('phase goals: Ticketing + GameDay goals equal the phase table, in total and through the closed months', async () => {
  const { verticals, phases, rows, closedThrough } = await corp();
  assert.ok(Array.isArray(phases) && phases.length > 0, 'phases are in the response');
  assert.deepEqual(phases.map(p => p.ord), [...phases.map(p => p.ord)].sort((a, b) => a - b));
  for (const p of phases) {
    assert.ok(p.home_games > 0 && p.goal > 0 && p.first_period <= p.last_period, `${p.phase}: shape`);
    assert.equal(typeof p.contingent, 'boolean');
  }
  near(verticals.Ticketing.goal_full_year + verticals.GameDay.goal_full_year, sumCents(phases.map(p => p.goal)), 'Ticketing + GameDay vs phases', 1);
  // Phases not yet reached start after the cut-off, so they add nothing to goal to date.
  const notReached = phases.filter(p => p.first_period > closedThrough);
  assert.ok(notReached.every(p => p.contingent), 'every phase not yet reached is contingent');
  const combinedToDate = verticals.Ticketing.goal_to_date + verticals.GameDay.goal_to_date;
  const monthly = rows.filter(row => ['Ticketing', 'GameDay'].includes(row.vertical) && row.period > closedThrough);
  near(verticals.Ticketing.goal_full_year + verticals.GameDay.goal_full_year - combinedToDate, sumCents(monthly.map(row => row.goal_revenue)), 'open months', 0.02);
});

test('phase shares: Ticketing 51.064% and GameDay 48.936% of each phase goal', async () => {
  const { verticals } = await corp();
  assert.equal(PHASE_GOAL_SHARE.ticketing + PHASE_GOAL_SHARE.gameday, 1);
  const total = verticals.Ticketing.goal_full_year + verticals.GameDay.goal_full_year;
  near(verticals.Ticketing.goal_full_year, total * PHASE_GOAL_SHARE.ticketing, 'Ticketing share', 25);
  near(verticals.GameDay.goal_full_year, total * PHASE_GOAL_SHARE.gameday, 'GameDay share', 25);
});

test('summarisePhaseGoals adds games and goals per phase in cents, keeps first/last month and contingency', () => {
  const out = summarisePhaseGoals([
    { period: '2026-10-01', phase: 'B', ord: 2, home_games: 1, weight: 1, contingent: false, goal: 0.1 },
    { period: '2026-09-01', phase: 'A', ord: 1, home_games: 1, weight: 1, contingent: false, goal: 0.2 },
    { period: '2026-12-01', phase: 'B', ord: 2, home_games: 2, weight: 1, contingent: false, goal: 0.2 },
    { period: '2027-01-01', phase: 'C', ord: 3, home_games: 1, weight: 1, contingent: true, goal: 5 },
  ]);
  assert.deepEqual(out.map(p => [p.phase, p.home_games, p.goal, p.contingent, p.first_period, p.last_period]),
    [['A', 1, 0.2, false, '2026-09-01', '2026-09-01'], ['B', 3, 0.3, false, '2026-10-01', '2026-12-01'], ['C', 1, 5, true, '2027-01-01', '2027-01-01']]);
});

test('closed months end before the current month', async () => {
  const { closedThrough } = await corp();
  assert.ok(closedThrough && closedThrough < new Date().toISOString().slice(0, 7) + '-01');
});

test('summaries add goals for every month and earned only for closed months, in cents', () => {
  const rows = [
    { vertical: 'X', period: '2026-07-01', closed_month: true, goal_revenue: 0.1, earned_revenue: 0.2 },
    { vertical: 'X', period: '2026-08-01', closed_month: true, goal_revenue: 0.2, earned_revenue: 0.1 },
    { vertical: 'X', period: '2026-09-01', closed_month: false, goal_revenue: 5, earned_revenue: null },
  ];
  const { verticals, closedThrough } = summariseCorpRows(rows);
  assert.deepEqual([verticals.X.goal_full_year, verticals.X.goal_to_date, verticals.X.earned_to_date], [5.3, 0.3, 0.3]);
  assert.equal(closedThrough, '2026-08-01');
  // Less than €5 apart counts as a match (source rounding, e.g. GameDay's €2).
  assert.deepEqual(compareWithBooks(100, 102), { matches: true, difference: 2 });
  assert.deepEqual(compareWithBooks(100, 95.01), { matches: true, difference: -4.99 });
  assert.deepEqual(compareWithBooks(100, 105), { matches: false, difference: 5 });
  assert.equal(periodOf('22/11/2026'), '2026-11-01');
  assert.equal(periodOf('2026-11-30T23:30:00Z'), '2026-12-01'); // Rome time
});

test('no hardcoded 2026/27 goal remains in the listed files', () => {
  const files = ['src/utils/ticketingTargets.ts', 'src/utils/gameDayTargets.ts', 'src/utils/sponsorshipTargets.ts',
    'src/App.tsx', 'src/components/MerchandisingView.tsx', 'src/components/BOpsDashboard.tsx', 'src/components/VenueOpsDashboard.tsx'];
  // Old 2026/27 goals (Ticketing/GameDay per competition, Sponsorship, VB, BOps, Venue Ops, Merch).
  const old = /\b(1850000|1275000|210000|180000|12500|2072500|1460000|3532500|2400000|930465|525000|262364|131000|SEASON_GOAL|DEFAULT_SEASON_BUDGET)\b/;
  for (const file of files) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    const hit = source.split('\n').findIndex(line => old.test(line));
    assert.equal(hit, -1, `${file}:${hit + 1} still has a hardcoded 2026/27 goal`);
  }
});

test('same period: each prorated goal equals goal_to_date = goals of the closed months only (never December or later)', async () => {
  const { rows, verticals, closedPeriods } = await corp();
  for (const [name, v] of Object.entries(verticals)) {
    const own = rows.filter(row => row.vertical === name);
    const closedGoal = own.filter(row => closedPeriods.includes(row.period)).reduce((sum, row) => sum + Math.round(row.goal_revenue * 100), 0) / 100;
    assert.equal(v.goal_to_date, closedGoal, `${name}: goal_to_date`);
    const open = own.filter(row => !row.closed_month);
    assert.ok(open.every(row => row.period > v.last_closed_period), `${name}: an open month precedes the cut-off`);
    assert.ok(own.filter(row => row.period >= '2026-12-01').every(row => !row.closed_month), `${name}: December or later counted as closed`);
  }
});

test('same period: home games for pace = the books home_games_played through the last closed month (7)', async () => {
  const { rows, verticals, closedThrough } = await corp();
  for (const name of ['Ticketing', 'GameDay']) {
    const expected = rows.filter(row => row.vertical === name && row.closed_month && row.period <= closedThrough)
      .reduce((sum, row) => sum + (Number(row.home_games_played) || 0), 0);
    assert.equal(verticals[name].home_games_to_date, expected);
    assert.equal(verticals[name].home_games_to_date, 7, `${name}: 7 home games through ${closedThrough}`);
  }
});

test('same period: no December game or sale enters a figure compared with a prorated goal', async () => {
  const state = { status: 'ok', data: await corp() };
  const cutoff = closedCutoffFrom(state);
  assert.equal(cutoff.lastDay, '2026-11-30');
  assert.equal(formatCutoffMonth(cutoff.closedThrough), 'November 2026');
  assert.equal(openMonthName(cutoff), 'December');
  // The 26/27 home games so far: seven in the closed months plus December fixtures.
  const games = ['19/09/2026', '27/09/2026', '10/10/2026', '13/10/2026', '24/10/2026', '08/11/2026', '22/11/2026', '06/12/2026', '2026-12-01', '2026-11-30T23:30:00Z']
    .map(date => ({ date }));
  const kept = filterToClosed(games, game => game.date, cutoff);
  assert.equal(kept.length, 7);
  assert.ok(kept.every(game => periodOf(game.date) <= cutoff.closedThrough));
  // XShop orders at the edge of the month, in Rome time.
  const orders = ['2026-11-30T22:59:00Z', '2026-11-30T23:00:00Z', '2026-12-02T10:00:00Z'].map(date => ({ date }));
  assert.deepEqual(filterToClosed(orders, o => o.date, cutoff).map(o => o.date), ['2026-11-30T22:59:00Z']);
});

test('same period: every goal comparison in the app is fed closed-month figures (static)', () => {
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  // Home cards, executive projections and detail pacing widgets.
  assert.match(app, /ticketingRevenue=\{closedFigures\.ticketingRevenue\}/);
  assert.match(app, /gameDayRevenue=\{closedFigures\.gameDayNet\}/);
  assert.match(app, /gamesPlayed=\{paceGames\(closedFigures\.ticketingGames\)\}/);
  assert.match(app, /currentRevenue=\{closedFigures\.gameDayForPacing\}/);
  assert.match(app, /currentRevenue=\{closedFigures\.ticketingViewRevenue\}/);
  assert.match(app, /selectedLeagues, closedFigures\.ticketingRevenue, paceGames\(closedFigures\.ticketingGames\)/);
  assert.match(app, /getGameDayRevenueForecast\(seasons, selectedLeagues, gameDayIncludeTicketing, closedGameDayData\)/);
  assert.doesNotMatch(app, /ticketingRevenue=\{totalStats\.totalRevenue\}|gameDayRevenue=\{gameDayRevenueNet\}|gamesPlayed=\{filteredGames\.length\}/);
  for (const file of ['src/components/BOpsDashboard.tsx', 'src/components/VenueOpsDashboard.tsx', 'src/components/MerchandisingView.tsx']) {
    const source = fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
    assert.match(source, /goal_to_date/, `${file}: goal to date shown`);
    assert.match(source, /closedCutoffFrom/, `${file}: uses the books cut-off`);
  }
  const sponsor = fs.readFileSync(new URL('../src/components/SponsorshipDashboard.tsx', import.meta.url), 'utf8');
  assert.match(sponsor, /Sold for the season vs full-year goal/);
});


test('arena merchandise stays in GameDay: Merchandising compares store sales outside games, arena shown as information only', async () => {
  const { verticals, arenaMerchandise } = await corp();
  assert.ok(arenaMerchandise, 'arena merchandise is in the response');
  assert.equal(arenaMerchandise.counted_in, 'GameDay');
  assert.ok(arenaMerchandise.earned_to_date > 0 && arenaMerchandise.earned_to_date <= verticals.GameDay.earned_to_date);
  const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  const merch = fs.readFileSync(new URL('../src/components/MerchandisingView.tsx', import.meta.url), 'utf8');
  const gd = fs.readFileSync(new URL('../src/components/GameDayDashboard.tsx', import.meta.url), 'utf8');
  for (const [name, source] of [['App', app], ['Merch', merch], ['GameDay', gd]]) {
    assert.doesNotMatch(source, /counted in Merchandising/, `${name}: no "counted in Merchandising" label`);
  }
  // GameDay figures compared with the goal include arena merchandise (totalRevenue minus tickets only).
  assert.match(app, /gameDayNet: closedGameDayData\.reduce\(\(sum, game\) => sum \+ game\.totalRevenue - game\.tixRevenue, 0\)/);
  // Merch: always net of game-day merchandise in 2026/27 (toggle hidden); arena and whole store are information lines.
  assert.match(merch, /excludeGameDayMerch = excludeGameDayMerchSetting \|\| arenaInGameDay/);
  assert.match(merch, /Sold at the arena on game days/);
  assert.match(merch, /counted in GameDay/);
  assert.match(merch, /closedMerch\.store \+ corpVerticals\.data\.arenaMerchandise\.earned_to_date/);
  assert.match(app, /merchBooksRevenue\(sum[\s\S]+otherMerchandiseByMonth/);
  assert.ok((await corp()).otherMerchandiseByMonth);
  // The route's earned_source text never reaches a tooltip.
  assert.doesNotMatch(app, /earned_source/);
});
