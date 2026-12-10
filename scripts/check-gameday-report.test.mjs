// GameDay board report: Ticketing left out, operational €/spectator, pending games, exclusions and goals from the books.
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGameDayReport } from '../src/utils/gameDayBoardReport.ts';
import { gameDayReportHtml } from '../src/components/gameDayReportHtml.ts';
import { PHASE_GOAL_SHARE } from '../src/utils/corpVerticals.ts';

const all = { attendance: true, totalRevenue: true, tixRevenue: true, merchRevenue: true, hospitalityRevenue: true, parkingRevenue: true, fbRevenue: true, sponsorshipRevenue: true, tvRevenue: true, expRevenue: true };
function g({ season, league = 'LBA', date, opponent, attendance = 4000, tix = 100000, sp = 80000, hosp = 8000, merch = 2000, fb = 1200, park = 1500, exp = 100, pending = false }) {
  const ops = pending ? 0 : merch + fb + hosp + park + exp;
  return { date, season, league, opponent, attendance, totalRevenue: tix + sp + ops, tixRevenue: tix, sponsorshipRevenue: sp, tvRevenue: 0,
    merchRevenue: pending ? 0 : merch, hospitalityRevenue: pending ? 0 : hosp, parkingRevenue: pending ? 0 : park, fbRevenue: pending ? 0 : fb, expRevenue: pending ? 0 : exp,
    reported: pending ? { ...all, merchRevenue: false, hospitalityRevenue: false, parkingRevenue: false, fbRevenue: false, expRevenue: false } : all };
}
const games = [
  g({ season: '25-26', date: '05/10/2025', opponent: 'Bologna' }),
  g({ season: '25-26', date: '19/10/2025', opponent: 'Trapani', attendance: 2000, sp: 40000 }),
  g({ season: '26-27', league: 'LBA - Pre Season', date: '19/09/2026', opponent: 'Maxima', sp: 0 }),
  g({ season: '26-27', date: '27/09/2026', opponent: 'Bologna', attendance: 5000, sp: 90000, merch: 3000 }),
  g({ season: '26-27', league: 'BCL', date: '13/10/2026', opponent: 'Peristeri', sp: 60000 }),
  g({ season: '26-27', date: '20/10/2026', opponent: 'Udine', sp: 90000, pending: true }),
  g({ season: '26-27', date: '20/12/2026', opponent: 'Trieste' }),
];
const phases = [
  { phase: 'LBA Regular Season', home_games: 15, goal: 3000000, contingent: false },
  { phase: 'LBA Playoff', home_games: 3, goal: 400000, contingent: true },
  { phase: 'BCL Regular Season', home_games: 3, goal: 300000, contingent: false },
];
const base = { games, asOf: '2026-12-10', excluded: [], phases };

test('YTD: Ticketing out, pending game counts to the goal but not the averages, upcoming and pre-season left out', () => {
  const r = buildGameDayReport({ ...base, scope: { kind: 'ytd' } });
  assert.deepEqual(r.scopeGames.map(x => x.opponent), ['Bologna', 'Peristeri', 'Udine']);
  assert.deepEqual(r.pending.map(x => x.opponent), ['Udine']);
  assert.equal(r.current.games, 1);
  assert.equal(r.current.revenue, 90000 + 3000 + 8000 + 1200 + 1500 + 100);
  assert.equal(r.current.perHead, (3000 + 8000 + 1200 + 1500 + 100) / 5000);
  const lba = r.goals.find(x => x.league === 'LBA');
  assert.equal(lba.goal, Math.round(3000000 * PHASE_GOAL_SHARE.gameday));
  assert.equal(lba.ifQualify, Math.round(400000 * PHASE_GOAL_SHARE.gameday));
  assert.equal(lba.collected, r.current.revenueTotal + 90000);
  assert.equal(lba.played, 2);
});

test('ticked earlier games leave every average', () => {
  const a = buildGameDayReport({ ...base, scope: { kind: 'ytd' } });
  const b = buildGameDayReport({ ...base, scope: { kind: 'ytd' }, excluded: ['25-26|LBA|2025-10-19|Trapani'] });
  assert.equal(a.previousCount, 2);
  assert.equal(b.previousCount, 1);
  assert.deepEqual(b.previousExcluded, ['Trapani']);
  assert.ok(b.previousAvg.revenue > a.previousAvg.revenue);
});

test('game scope, missing goals and the two pages', () => {
  const r = buildGameDayReport({ ...base, phases: null, scope: { kind: 'game', gameId: '26-27|LBA|2026-09-27|Bologna' } });
  assert.equal(r.goals[0].goal, null);
  assert.equal(r.opponents[0].opponent, 'Bologna');
  const html = gameDayReportHtml(r);
  assert.equal((html.match(/<article class="page/g) || []).length, 2);
  assert.match(html, /Obiettivo non disponibile/);
  assert.throws(() => buildGameDayReport({ ...base, scope: { kind: 'month', month: '2026-12' } }), /Nessuna gara/);
});
