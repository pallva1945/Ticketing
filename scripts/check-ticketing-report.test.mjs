// Ticketing board report: definitions, scopes, exclusions and goals from the books (synthetic fixtures).
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTicketingReport, gameFigures } from '../src/utils/ticketingBoardReport.ts';
import { ticketingReportHtml } from '../src/components/ticketingReportHtml.ts';
import { PHASE_GOAL_SHARE } from '../src/utils/corpVerticals.ts';
import { GAMEDAY_CAPACITIES_26_27 } from '../src/constants.ts';

const zones = { ...GAMEDAY_CAPACITIES_26_27, "Tribuna Gold": 3801 }; // Synthetic fixture, 3,000 fixed seats.
const capacity = Object.values(zones).reduce((a, b) => a + b, 0);
const sale = (channel, quantity, revenue = 0) => ({ zone: 'Tribuna Gold', channel, quantity, revenue });

function game({ season, league = 'LBA', date, opponent, abb = 2500, corp = 550, prot = 28, tix = 1200, tixEur = 24000, mp = 80, vb = 60, ga = 300, revenue = 120000, full = 2400 }) {
  const attendance = abb + corp + prot + tix + mp + vb + ga;
  return {
    id: `${date}-${opponent}`, opponent, date, attendance, totalRevenue: revenue, capacity, zoneCapacities: zones, corpRevenue: 0,
    salesBreakdown: [sale('ABB', abb), sale('Corp', corp), sale('Protocol', prot), sale('Tix', tix, tixEur), sale('MP', mp, mp * 15), sale('VB', vb, vb * 10), sale('GA', ga)],
    league, season, oppRank: 0, pvRank: 0, tier: 1, pnlBreakdown: {},
    ticketTypeBreakdown: { full, discount: 0, giveaway: ga + prot, giveawayGameDay: ga, giveawayProtocol: prot, discountDetails: {}, giveawayDetails: {} },
  };
}

const games = [
  game({ season: '25-26', date: '05/10/2025', opponent: 'Bologna', revenue: 100000 }),
  game({ season: '25-26', date: '19/10/2025', opponent: 'Trapani', revenue: 50000 }),
  game({ season: '25-26', date: '02/11/2025', opponent: 'Udine', revenue: 90000 }),
  game({ season: '26-27', league: 'LBA - Pre Season', date: '19/09/2026', opponent: 'Maxima', revenue: 10000 }),
  game({ season: '26-27', date: '27/09/2026', opponent: 'Bologna', revenue: 130000 }),
  game({ season: '26-27', league: 'BCL', date: '13/10/2026', opponent: 'Peristeri', revenue: 50000 }),
  game({ season: '26-27', date: '08/11/2026', opponent: 'Udine', revenue: 126000 }),
  game({ season: '26-27', date: '13/12/2026', opponent: 'Trieste', revenue: 100000 }),
];
const phases = [
  { phase: 'LBA Regular Season', ord: 1, home_games: 15, goal: 3_000_000, contingent: false, first_period: '2026-09-01', last_period: '2027-04-01' },
  { phase: 'BCL Group stage', ord: 2, home_games: 3, goal: 300_000, contingent: false, first_period: '2026-10-01', last_period: '2026-12-01' },
  { phase: 'LBA Playoff', ord: 3, home_games: 3, goal: 400_000, contingent: true, first_period: '2027-05-01', last_period: '2027-06-01' },
];
const base = { games, asOf: '2026-12-10', excluded: [], phases };

test('per-game definitions: paganti, omaggi, gameday and corporate fix', () => {
  const g = gameFigures(games[4]);
  assert.equal(g.comps, 328);
  assert.equal(g.paid, g.attendance - 328);
  assert.equal(g.gameday, 1200 + 80 + 60 + 300);
  assert.equal(g.gamedayRevenue, 24000 + 80 * 15 + 60 * 10);
  const available = Object.values(GAMEDAY_CAPACITIES_26_27).reduce((a, b) => a + b, 0);
  assert.equal(g.corpFix, Math.min(550, capacity - available - 2500 - 28));
  assert.equal(g.corpFix + g.corpGame, 550);
});

test('YTD: played regular-season games only, pre-season and upcoming excluded', () => {
  const r = buildTicketingReport({ ...base, scope: { kind: 'ytd' } });
  assert.deepEqual(r.scopeGames.map(g => g.opponent), ['Bologna', 'Udine']);
  assert.equal(r.current.revenue, 128000);
  assert.equal(r.seasonToDateTotal, 130000 + 50000 + 126000);
});

test('goals come from the books at the Ticketing share; contingent phases stay apart', () => {
  const r = buildTicketingReport({ ...base, scope: { kind: 'ytd' } });
  const lba = r.goals.find(g => g.league === 'LBA');
  assert.equal(lba.goal, Math.round(3_000_000 * PHASE_GOAL_SHARE.ticketing));
  assert.equal(lba.homeGames, 15);
  assert.equal(lba.ifQualify, Math.round(400_000 * PHASE_GOAL_SHARE.ticketing));
  const none = buildTicketingReport({ ...base, phases: null, scope: { kind: 'ytd' } });
  assert.equal(none.goals[0].goal, null);
  assert.match(ticketingReportHtml(none), /Obiettivo non disponibile/);
});

test('ticked earlier games leave every average', () => {
  const trapani = games[1].id;
  const all = buildTicketingReport({ ...base, scope: { kind: 'ytd' } });
  const ex = buildTicketingReport({ ...base, excluded: [trapani], scope: { kind: 'ytd' } });
  assert.equal(all.previousAvg.revenue, 80000);
  assert.equal(ex.previousAvg.revenue, 95000);
  assert.deepEqual(ex.previousExcluded, ['Trapani']);
  // Calendar position 2 in 25/26 is Trapani: excluded, so only position 1 remains.
  assert.equal(ex.positions.find(p => p.season === '25-26').games, 1);
});

test('month and game scopes use the same calendar positions and opponents', () => {
  const m = buildTicketingReport({ ...base, scope: { kind: 'month', month: '2026-11' } });
  assert.deepEqual(m.scopeGames.map(g => g.opponent), ['Udine']);
  assert.equal(m.positions.find(p => p.season === '25-26').revenue, 50000); // 2nd home LBA game of 25/26
  assert.deepEqual(m.opponents.map(o => o.opponent), ['Udine']);
  const g = buildTicketingReport({ ...base, scope: { kind: 'game', gameId: games[4].id } });
  assert.match(g.title, /vs Bologna/);
  const bcl = buildTicketingReport({ ...base, scope: { kind: 'game', gameId: games[5].id } });
  assert.equal(bcl.primaryLeague, 'BCL');
  assert.ok(ticketingReportHtml(bcl).includes('Fix Capacity &amp; Gameday'));
  assert.throws(() => buildTicketingReport({ ...base, scope: { kind: 'month', month: '2026-12' } }), /Nessuna gara/);
});
