import { RevenueHeader } from '../src/components/RevenueHeader.tsx';
import { booksReport } from '../src/utils/revenueCenter.ts';
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getExecutiveRevenue } from '../src/utils/executiveRevenue.ts';
import { compareRevenueForecast } from '../src/utils/revenueForecast.ts';
import { getRevenueSeasonGames, getDefaultRevenueLeagues } from '../src/utils/revenueSeasonGames.ts';
import { isSeason26_27, HISTORICAL_TARGET_VB, HISTORICAL_TARGET_BOPS, HISTORICAL_TARGET_VENUE_OPS, HISTORICAL_TARGET_MERCH } from '../src/constants.ts';
import { getSponsorshipSeasonTarget } from '../src/utils/sponsorshipTargets.ts';
import { compareWithBooks, corpGoalsFrom, corpVertical, formatBooksEuro, formatClosedMonth, formatCutoffMonth, isSeason2627, PHASE_GOAL_SHARE, phaseTargets, inPlayForecast } from '../src/utils/corpVerticals.ts';
import { CorpPhaseGoals, formatPhaseEuro } from '../src/components/CorpPhaseGoals.tsx';

// 2026/27 goals from the management books (goal_full_year). Competitions share
// the Ticketing and GameDay goals by fixtures (LBA 15, BCL 3, Pre Season 1 = 19).
import { corpRoute, routeGoal } from './corp-route-fixture.mjs';
const GOALS = Object.fromEntries(['Ticketing', 'GameDay', 'Sponsorship', 'BOps', 'Venue Operations', 'Merchandising', 'EBP', 'Varese Basketball']
  .map(name => [name, routeGoal(name)]));
const r2 = value => Math.round(value * 100) / 100;
function corpState({ only = Object.keys(GOALS), earned = {}, goalToDate = {}, closedPeriods = [], homeGames = 0, phases = [] } = {}) {
  const verticals = Object.fromEntries(only.map(name => [name, {
    vertical: name, goal_full_year: GOALS[name], goal_to_date: goalToDate[name] ?? 0, earned_to_date: earned[name] ?? 0,
    closed_months: closedPeriods.length, last_closed_period: closedPeriods.at(-1) ?? null, home_games_to_date: homeGames,
  }]));
  return { status: 'ok', data: { success: true, source: 'bigquery-finance', rows: [], verticals, phases,
    closedPeriods, closedThrough: closedPeriods.at(-1) ?? null, updatedAt: '2026-12-08T00:00:00Z' } };
}
// Ticketing + GameDay only: the other cards stay out of these competition checks.
const TIX_GD = corpState({ only: ['Ticketing', 'GameDay'] });

const combinations = [['LBA'], ['BCL'], ['LBA - Pre Season'], ['LBA', 'BCL'], ['LBA', 'LBA - Pre Season'], ['BCL', 'LBA - Pre Season'], ['LBA', 'BCL', 'LBA - Pre Season'], ['All']]
  .map(leagues => {
    const games = ['LBA', 'BCL', 'LBA - Pre Season'].reduce((sum, league) => sum + (leagues.includes('All') || leagues.includes(league) ? { LBA: 15, BCL: 3, 'LBA - Pre Season': 1 }[league] : 0), 0);
    return [leagues, r2(GOALS.Ticketing * games / 19), r2(GOALS.GameDay * games / 19), games];
  });

const source = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const home = source.slice(source.indexOf('const RevenueHome ='), source.indexOf('const SetupModal ='));
const compiled = ts.transpileModule(home, {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
}).outputText;
const icons = source.match(/import \{ (.*?) \} from 'lucide-react'/)[1].split(',').map(s => s.trim());

// Render the real Executive component and capture the same serialized context
// handed to its AI advisor. No provider requests, login bypass or browser needed.
function renderExecutive({ season = '26-27', leagues = ['All'], tix = 100000, tixGames = 1,
  gd = 50000, gdGames = 1, sponsorship = 0, sponsorData = false, sheetState, corp = TIX_GD, pageClosedTotals = null, merch = 0, merchGameDay = 0 } = {}) {
  let context;
  let hook = 0;
  const effects = [];
  const deps = {
    React, useLanguage: () => ({ t: key => key }),
    useState: initial => [sheetState ? sheetState[hook++] : initial, () => {}],
    useEffect: fn => effects.push(fn),
    compareRevenueForecast, getRevenueSeasonGames, getDefaultRevenueLeagues, isSeason26_27, getSponsorshipSeasonTarget,
    compareWithBooks, corpVertical, formatBooksEuro, formatClosedMonth, formatCutoffMonth, isSeason2627, PHASE_GOAL_SHARE, phaseTargets, inPlayForecast, CorpPhaseGoals,
    // Seasons before 2026/27 only (imported from constants.ts in App.tsx).
    HISTORICAL_TARGET_VB, HISTORICAL_TARGET_BOPS, HISTORICAL_TARGET_VENUE_OPS, HISTORICAL_TARGET_MERCH,
    AIAvatar: () => null,
    ...Object.fromEntries(icons.map(name => [name, () => null])),
  };
  const Home = new Function(...Object.keys(deps), `${compiled}; return RevenueHome;`)(...Object.values(deps));
  const html = renderToStaticMarkup(React.createElement(Home, {
    modules: [], ticketingRevenue: tix, gameDayRevenue: gd,
    gameDayTicketing: tix / 2, gameDayViewTicketing: tix / 2,
    sponsorshipRevenue: sponsorship, sponsorshipHasData: sponsorData,
    merchRevenue: merch, merchGameDayRevenue: merchGameDay, gamesPlayed: tixGames, seasonFilter: season,
    executiveRevenue: getExecutiveRevenue([season], leagues, tix, tixGames, gd, gdGames, corpGoalsFrom(corp)),
    corpVerticals: corp, pageClosedTotals,
    activeFilters: { seasons: [season], leagues, opponents: ['All'], zones: ['All'] },
    onNavigate() {}, onAiClick() {}, onSeasonChange() {}, onClearFilters() {},
    onExecutiveContext: value => { context = JSON.parse(value); },
    yoyStats: { seasons: [], chartData: [], corpTixBySeason: {} },
  }));
  // The first effect fetches independent sheets; the second publishes context.
  effects[1]();
  assert.doesNotMatch(html, /NaN|Infinity/);
  return { html, context };
}

for (const [leagues, tixTarget, gdTarget, games] of combinations) {
  test(`Executive display and AI share competition goals: ${leagues.join(' + ')}`, () => {
    const tix = tixTarget / games * 1.1;
    const gd = gdTarget / games * 1.1;
    const { html, context } = renderExecutive({ leagues, tix, gd });
    const [ticketing, gameDay] = context.streams.filter(v => ['ticketing', 'gameday'].includes(v.id));
    assert.equal(ticketing.target, tixTarget);
    assert.equal(gameDay.target, gdTarget);
    assert.equal(ticketing.totalGames, games);
    assert.equal(gameDay.totalGames, games);
    assert.equal(context.totalGames, games);
    assert.ok(Math.abs(context.totals.projectedFinish - (tixTarget + gdTarget) * 1.1) < 1e-4);
    assert.ok(Math.abs(context.totals.target - (tixTarget + gdTarget)) < 0.011);
    assert.ok(Math.abs(context.totals.forecastVsTarget.percent - 10) < 1e-4);
    assert.ok(Math.abs(context.ticketingAndGameDay.forecast.percent - 10) < 1e-4);
    assert.doesNotMatch(html, /Strategic Assessment/);
    assert.match(cardOf(html, 'ticketing'), /text-green-600[^>]*>\+10\.0%/);
    assert.match(html, new RegExp(`1 of ${games} games played`));
    assert.equal(html.includes('Baseline: 15 LBA'), leagues.includes('All'));
  });
}

test('historical goals remain 1.65M and 1.25M across competitions', () => {
  for (const season of ['25-26', '24-25', '23-24']) {
    for (const leagues of [['All'], ['LBA'], ['BCL']]) {
      const { context } = renderExecutive({ season, leagues });
      assert.equal(context.totals.target, 2900000);
      assert.equal(context.totalGames, 15);
      assert.equal(context.streams.find(v => v.id === 'ticketing').target, 1650000);
      assert.equal(context.streams.find(v => v.id === 'gameday').target, 1250000);
    }
  }
});

test('separate provider counts, extra played fixtures and zero actuals remain valid', () => {
  const result = getExecutiveRevenue(['26-27'], ['BCL'], 200000, 4, 60000, 2, corpGoalsFrom(TIX_GD));
  assert.equal(result.ticketing.games, 4);
  assert.equal(result.ticketing.projectedFinish, 200000);
  assert.equal(result.gameDay.projectedFinish, 90000);
  assert.equal(result.combined.projectedFinish, 290000);
  const zero = getExecutiveRevenue(['26-27'], ['All'], 0, 1, 0, 1, corpGoalsFrom(TIX_GD));
  assert.equal(zero.ticketing.forecast.percent, -100);
  assert.equal(zero.combined.forecast.available, true);
});

test('missing GameDay does not become a zero-revenue forecast or borrow Ticketing counts', () => {
  const { html, context } = renderExecutive({ gd: 0, gdGames: 0 });
  const gd = context.streams.find(v => v.id === 'gameday');
  assert.equal(gd.actual, null);
  assert.equal(gd.projectedFinish, null);
  assert.equal(gd.forecastVsTarget.available, false);
  assert.equal(context.ticketingAndGameDay.forecast.available, false);
  assert.equal(context.ticketingAndGameDay.projectedFinish, null);
  assert.equal(context.totals.target, GOALS.Ticketing);
  assert.match(html, /Projected Revenue.*>—</);
});

test('completely missing data renders safely, with no invented forecast', () => {
  const { html, context } = renderExecutive({ tix: 0, tixGames: 0, gd: 0, gdGames: 0 });
  assert.equal(context.totals.projectedFinish, null);
  assert.equal(context.totals.forecastVsTarget.available, false);
  assert.match(html, /No revenue projection available/);
});

test('annual and independent sheet forecasts use the books goals and closed months before the first game', () => {
  const closedPeriods = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'];
  // VB is paced on the books too (earned through the last closed month).
  const corp = corpState({ closedPeriods, earned: { BOps: 50000, 'Venue Operations': 25000, 'Varese Basketball': 200000 } });
  const { context } = renderExecutive({ leagues: ['BCL'], tix: 0, tixGames: 0, gd: 0, gdGames: 0,
    sponsorship: 2300000, sponsorData: true, corp,
    sheetState: [true, 100000, 50000, 200000, true, 6] });
  const stream = id => context.streams.find(v => v.id === id);
  assert.equal(stream('sponsorship').target, GOALS.Sponsorship);
  assert.equal(stream('sponsorship').projectedFinish, 2300000);
  assert.equal(stream('sponsorship').actual, 0); // Earned in the books, not the signed annual total.
  assert.equal(stream('bops').target, GOALS.BOps);
  assert.equal(stream('bops').actual, 50000);
  assert.equal(stream('venue_ops').target, GOALS['Venue Operations']);
  assert.equal(stream('sg').target, GOALS['Varese Basketball']);
  assert.equal(stream('merchandising').target, GOALS.Merchandising);
  // VB 200,000 / BOps 50,000 / Venue Ops 25,000 over 5 closed months, plus signed sponsorship.
  assert.ok(Math.abs(context.totals.projectedFinish - (2300000 + 480000 + 120000 + 60000)) < 1e-6);
  assert.equal(context.totals.target, GOALS.Sponsorship + GOALS.BOps + GOALS['Venue Operations'] + GOALS['Varese Basketball'] + GOALS.Merchandising);
  assert.equal(context.totals.forecastVsTarget.available, true);
});

test('books earned is the sponsorship actual, independent of the competition selection', () => {
  const corp = corpState({ closedPeriods: ['2026-11-01'], earned: { Sponsorship: 801858.35 } });
  for (const leagues of [['LBA - Pre Season'], ['All']]) {
    const { context } = renderExecutive({ leagues, sponsorship: 2300000, sponsorData: true, corp });
    const sponsor = context.streams.find(v => v.id === 'sponsorship');
    assert.equal(sponsor.actual, 801858.35);
    assert.equal(sponsor.projectedFinish, 2300000);
    assert.equal(sponsor.target, GOALS.Sponsorship);
  }
});

const cardOf = (html, id) => {
  const start = html.indexOf(`data-testid="vertical-card-${id}"`);
  assert.ok(start > 0, `${id} card rendered`);
  const next = html.indexOf('data-testid="vertical-card-', start + 10);
  return html.slice(start, next > 0 ? next : undefined);
};

test('home cards: green tick under €5 difference, amber marker with the detail in a tooltip otherwise; no extra lines', () => {
  const closedPeriods = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'];
  const corp = corpState({ closedPeriods, earned: { Ticketing: 688839, GameDay: 647908, Merchandising: 18575 } });
  // GameDay €2 apart (source rounding) → tick; Merchandising €10,538.26 apart → amber marker.
  const { html } = renderExecutive({ corp, merch: 60000, pageClosedTotals: { ticketing: 688839.05, gameday: 647906, merchandising: 29113.26 } });
  assert.match(html, /Earned \(books\)/);
  for (const id of ['ticketing', 'gameday']) {
    assert.match(cardOf(html, id), /data-testid="books-tick"/, `${id}: tick`);
    assert.doesNotMatch(cardOf(html, id), /books-differs/, `${id}: no marker`);
  }
  const merch = cardOf(html, 'merchandising');
  assert.doesNotMatch(merch, /books-tick/);
  assert.match(merch, /data-testid="books-differs" title="Page € 29\.113,26 vs books € 18\.575,00, differs by € 10\.538,26"/);
  // The old pill and "Page: €…" line are gone from every card body.
  assert.doesNotMatch(html, /differs from the books by|rounded-full bg-amber-50|>Page<!-- -->: /);
});

test('all 7 home cards share the same structure; no phase lines on the home page', () => {
  const closedPeriods = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'];
  const { html } = renderExecutive({ corp: corpState({ closedPeriods, homeGames: 7, phases: corpRoute.phases }), tix: 688839, tixGames: 7, gd: 647908, gdGames: 7,
    sponsorship: 2300000, sponsorData: true, merch: 60000, sheetState: [true, 90000, 110000, 210000, true, 5],
    pageClosedTotals: { ticketing: 688839.05, gameday: 579355, merchandising: 29113.26 } });
  assert.doesNotMatch(html, /phase-goals|In play|If we qualify|Goal by phase/);
  const shape = card => (card.match(/<(p|div|span|button)\b/g) || []).filter(tag => tag !== '<button').length
    - (card.match(/data-testid="books-tick"/g) || []).length;
  const ids = ['sponsorship', 'ticketing', 'gameday', 'sg', 'bops', 'venue_ops', 'merchandising'];
  const shapes = ids.map(id => shape(cardOf(html, id).split('absolute bottom-full')[0]));
  assert.ok(shapes.every(n => n === shapes[0]), `same elements per card body: ${shapes.join(', ')}`);
  for (const id of ids) {
    const body = cardOf(html, id).split('absolute bottom-full')[0];
    assert.match(body, /flex h-full min-w-0 flex-col overflow-hidden/, `${id}: body clips overflow`);
    assert.match(body, /Earned \(books\) · through November 2026/, `${id}: caption`);
  }
});

test('unreadable books show goals as unavailable instead of old constants', () => {
  const { html, context } = renderExecutive({ corp: { status: 'error', message: 'down' } });
  assert.match(html, /Goals unavailable: the management books could not be read/);
  assert.match(html, /Goal unavailable/);
  assert.doesNotMatch(html, /2,072,500|1,460,000|525,000|262,364|930,465|131,000/);
  assert.equal(context.ticketingAndGameDay.goalUnavailable, true);
  assert.equal(context.ticketingAndGameDay.forecast.available, false);
});

test('unknown competitions do not fabricate target variance; season aliases share the new plan', () => {
  for (const season of ['26/27', '2026-2027', '2026-27']) {
    assert.equal(getExecutiveRevenue([season], ['All'], 0, 0, 0, 0, corpGoalsFrom(TIX_GD)).combined.target, r2(GOALS.Ticketing + GOALS.GameDay));
  }
  const { context } = renderExecutive({ leagues: ['Unknown'] });
  assert.equal(context.totals.forecastVsTarget.available, false);
  assert.equal(context.ticketingAndGameDay.forecast.available, false);
});

test('Executive AI consumes the displayed context, independent of GameDay Ticketing toggle and ticket sales view', () => {
  const start = source.indexOf("if (activeModule === 'home') {");
  const branch = source.slice(start, source.indexOf("if (activeModule === 'gameday')", start));
  assert.match(branch, /return executiveAIContext/);
  assert.doesNotMatch(branch, /filteredGameDayRevForPacing|viewMode|1130000|1650000|1250000/);
});

test('same period: every prorated goal on the home page equals the books goal_to_date, with a "through" caption', () => {
  const closedPeriods = ['2026-07-01', '2026-08-01', '2026-09-01', '2026-10-01', '2026-11-01'];
  const goalToDate = { Ticketing: 721131.43, GameDay: 678308.55, Sponsorship: 900000, BOps: 120000,
    'Venue Operations': 83335, Merchandising: 60000, 'Varese Basketball': 366000 };
  const earned = { Ticketing: 688839, GameDay: 647908, Sponsorship: 801858.35, BOps: 77666.66,
    'Venue Operations': 107924.97, Merchandising: 18575, 'Varese Basketball': 207726.76 };
  const corp = corpState({ closedPeriods, goalToDate, earned, homeGames: 7 });
  const { html, context } = renderExecutive({ corp, tix: 688839.05, tixGames: 7, gd: 579355, gdGames: 7, sponsorship: 2300000, sponsorData: true });
  const ids = { ticketing: 'Ticketing', gameday: 'GameDay', sponsorship: 'Sponsorship', bops: 'BOps',
    venue_ops: 'Venue Operations', merchandising: 'Merchandising', sg: 'Varese Basketball' };
  for (const [id, name] of Object.entries(ids)) {
    const stream = context.streams.find(v => v.id === id);
    assert.equal(stream.expectedToDate, goalToDate[name], `${id}: prorated goal must equal goal_to_date`);
    assert.equal(stream.actual, earned[name], `${id}: actual compared must be earned_to_date`);
  }
  assert.equal(context.paceThrough, '2026-11-01');
  // Projection = in-play target × (1 + pace); without phase rows the in-play target is the full-year goal.
  const tix = context.streams.find(v => v.id === 'ticketing');
  assert.equal(tix.gamesPlayed, 7);
  assert.ok(Math.abs(tix.projectedFinish - GOALS.Ticketing * 688839 / 721131.43) < 0.01);
  assert.match(html, /7 of 19 games played/);
  assert.match(html, /through November 2026/);
  assert.doesNotMatch(html, /December 2026/);
});

test('detail pages: goal by phase as one row per phase (name · home games, amount right-aligned), "If we qualify" muted', () => {
  const phases = corpRoute.phases;
  assert.ok(Array.isArray(phases) && phases.length > 0, 'phases from the route');
  for (const [share, label] of [[PHASE_GOAL_SHARE.ticketing, 'Ticketing'], [PHASE_GOAL_SHARE.gameday, 'GameDay']]) {
    const html = renderToStaticMarkup(React.createElement(CorpPhaseGoals, { phases, share, tone: 'dark' }));
    assert.match(html, /overflow-hidden/);
    for (const p of phases) {
      const row = html.match(new RegExp(`<li data-phase="${p.phase}"[^>]*>(.*?)</li>`));
      assert.ok(row, `${label}: ${p.phase} row`);
      assert.match(row[0], p.contingent ? /text-slate-500/ : /text-slate-200/, `${label}: ${p.phase} tone`);
      assert.ok(row[1].includes(`${p.phase} · ${p.home_games} home game`), `${label}: ${p.phase} name and games`);
      assert.ok(row[1].includes(`whitespace-nowrap text-right tabular-nums">${formatPhaseEuro(p.goal * share)}</span>`), `${label}: ${p.phase} amount`);
    }
    assert.equal((html.match(/<li /g) || []).length, phases.length);
  }
  assert.equal(formatPhaseEuro(3059659.71), '€ 3,059,660');
  // Missing phase table: a visible note, never invented phases.
  assert.match(renderToStaticMarkup(React.createElement(CorpPhaseGoals, { phases: null, share: 1, tone: 'dark' })), /Goal by phase unavailable/);
});

// No double counting on the revenue home: each euro sits in exactly one vertical, as in the books.
// Requires the Dev Server (live /api/corp/verticals); expected values come from the route.
const HOME_PV_VERTICALS = { sponsorship: 'Sponsorship', ticketing: 'Ticketing', gameday: 'GameDay', sg: 'Varese Basketball',
  bops: 'BOps', venue_ops: 'Venue Operations', merchandising: 'Merchandising' };
test('revenue home grand total = sum of the books earned_to_date of the PV verticals shown (no double counting)', async () => {
  const response = await fetch(`${process.env.CORP_API_BASE || 'http://localhost:5000'}/api/corp/verticals`);
  assert.equal(response.status, 200);
  const data = await response.json();
  const corp = { status: 'ok', data };
  // Page figures deliberately overlap (arena merch in both XShop and GameDay, corporate tickets and
  // game-day sponsorship in contracts): the home must still count each euro once, from the books.
  const { context } = renderExecutive({ corp, tix: 900000, tixGames: 7, gd: 700000, gdGames: 7,
    sponsorship: 2500000, sponsorData: true, merch: 60000, merchGameDay: 0,
    sheetState: [true, 90000, 110000, 210000, true, 5] });
  const shown = context.streams.filter(v => v.id in HOME_PV_VERTICALS);
  assert.deepEqual(shown.map(v => v.id).sort(), Object.keys(HOME_PV_VERTICALS).sort(), 'all PV verticals shown');
  const cents = value => Math.round(value * 100);
  for (const v of shown) assert.equal(cents(v.actual), cents(data.verticals[HOME_PV_VERTICALS[v.id]].earned_to_date), `${v.id}: one vertical, books figure`);
  const routeSum = Object.values(HOME_PV_VERTICALS).reduce((sum, name) => sum + cents(data.verticals[name].earned_to_date), 0);
  assert.equal(cents(context.totals.actual), routeSum, 'grand total = route sum');
  // Arena merchandise is inside GameDay only: never added to Merchandising.
  if (data.arenaMerchandise) {
    assert.ok(data.arenaMerchandise.earned_to_date <= data.verticals.GameDay.earned_to_date);
    assert.equal(cents(shown.find(v => v.id === 'merchandising').actual), cents(data.verticals.Merchandising.earned_to_date));
  }
});

// One forecast rule for every vertical and the total, from the live route (no literals).
const LIVE_IDS = { sponsorship: 'Sponsorship', ticketing: 'Ticketing', gameday: 'GameDay', sg: 'Varese Basketball',
  bops: 'BOps', venue_ops: 'Venue Operations', merchandising: 'Merchandising' };
function renderLive() {
  const v = corpRoute.verticals;
  const corp = corpState({ closedPeriods: corpRoute.closedPeriods, homeGames: v.Ticketing.home_games_to_date, phases: corpRoute.phases,
    earned: Object.fromEntries(Object.values(LIVE_IDS).map(n => [n, v[n].earned_to_date])),
    goalToDate: Object.fromEntries(Object.values(LIVE_IDS).map(n => [n, v[n].goal_to_date])) });
  return renderExecutive({ corp, tix: v.Ticketing.earned_to_date, tixGames: v.Ticketing.home_games_to_date,
    gd: v.GameDay.earned_to_date, gdGames: v.Ticketing.home_games_to_date, sponsorship: 2300000, sponsorData: true,
    merch: v.Merchandising.earned_to_date, sheetState: [true, 1, 1, 1, true, corpRoute.closedPeriods.length] });
}

test('forecast rule: projection = in-play target × (1 + pace); sign(forecast vs target) == sign(pace) for every vertical', () => {
  const { html, context } = renderLive();
  const contingentTotal = corpRoute.phases.filter(p => p.contingent).reduce((a, p) => a + p.goal, 0);
  assert.ok(contingentTotal > 0, 'the route has qualification phases not yet reached');
  let projSum = 0, targetSum = 0, qualifySum = 0;
  for (const [id, name] of Object.entries(LIVE_IDS)) {
    const s = context.streams.find(x => x.id === id);
    const b = corpRoute.verticals[name];
    const pace = b.earned_to_date / b.goal_to_date - 1;
    const share = id === 'ticketing' ? PHASE_GOAL_SHARE.ticketing : id === 'gameday' ? PHASE_GOAL_SHARE.gameday : null;
    const inPlay = share === null ? b.goal_full_year
      : corpRoute.phases.filter(p => !p.contingent).reduce((a, p) => a + Math.round(p.goal * share * 100), 0) / 100;
    const qualify = share === null ? 0 : corpRoute.phases.filter(p => p.contingent).reduce((a, p) => a + Math.round(p.goal * share * 100), 0) / 100;
    assert.ok(Math.abs(s.target - inPlay) < 0.01, `${id}: in-play target`);
    assert.ok(Math.abs(s.ifWeQualify - qualify) < 0.01, `${id}: if we qualify`);
    assert.ok(Math.abs(s.projectedFinish - inPlay * (1 + pace)) < 0.01, `${id}: projection`);
    assert.ok(Math.abs(s.ytdPacingPercent - pace * 100) < 1e-6, `${id}: pace`);
    assert.equal(Math.sign(Math.round(s.forecastVsTarget.percent * 1e6)), Math.sign(Math.round(pace * 1e8)), `${id}: forecast sign == pace sign`);
    assert.ok(Math.abs(s.forecastVsTarget.percent - pace * 100) < 1e-4, `${id}: forecast vs target equals pace`);
    // Projections never include contingent phases: in-play target + if-we-qualify = full-year goal.
    if (share !== null) assert.ok(Math.abs(inPlay + qualify - b.goal_full_year) < 5, `${id}: in play + if we qualify = full goal`);
    // Colour: green for a positive figure, red only below target.
    const card = cardOf(html, id);
    const pct = `${s.forecastVsTarget.percent >= 0 ? '+' : ''}${s.forecastVsTarget.percent.toFixed(1)}%`;
    assert.match(card, new RegExp(`${s.forecastVsTarget.percent >= 0 ? 'text-green-600' : 'text-red-600'}">${pct.replace('+', '\\+')}<`), `${id}: colour of ${pct}`);
    projSum += s.projectedFinish; targetSum += s.target; qualifySum += s.ifWeQualify;
  }
  assert.ok(Math.abs(context.totals.projectedFinish - projSum) < 0.01);
  assert.ok(Math.abs(context.totals.target - targetSum) < 0.01);
  assert.ok(Math.abs(context.totals.ifWeQualify - qualifySum) < 0.01);
  assert.ok(Math.abs(qualifySum - contingentTotal) < 0.05, 'total if-we-qualify = contingent phases');
  const tg = context.ticketingAndGameDay;
  const tix = context.streams.find(x => x.id === 'ticketing'), gd = context.streams.find(x => x.id === 'gameday');
  assert.ok(Math.abs(tg.projectedFinish - (tix.projectedFinish + gd.projectedFinish)) < 0.01);
  assert.ok(Math.abs(tg.target - (tix.target + gd.target)) < 0.01);
  assert.match(html, /If we qualify: \+ €/);
});

test('forecast colours: positive pace/forecast is never red (Ticketing above target is green)', () => {
  const { html, context } = renderLive();
  const tix = context.streams.find(x => x.id === 'ticketing');
  assert.ok(tix.ytdPacingPercent > 0 && tix.forecastVsTarget.percent > 0, 'live Ticketing is above its pace');
  assert.doesNotMatch(cardOf(html, 'ticketing'), /text-red-600/);
  const ytd = context.totals.ytdDifference;
  const report = booksReport('home', {status: 'ok', data: corpRoute});
  const header = renderToStaticMarkup(React.createElement(RevenueHeader, {page:'home',label:'Executive Overview',season:'26-27',options:['26-27'],report}));
  assert.ok(Math.abs(report.actual-report.goal-ytd)<0.01);
  assert.match(header, new RegExp(`ml-auto text-sm ${ytd >= 0 ? 'text-emerald-600' : 'text-red-600'}`));

});

test('detail pacing widget: books rule with in-play target and a muted "If we qualify" line', async () => {
  const { PacingWidget } = await import('../src/components/PacingWidget.tsx');
  const b = corpRoute.verticals.Ticketing;
  const split = phaseTargets(corpRoute.phases, corpRoute.closedPeriods, PHASE_GOAL_SHARE.ticketing);
  const html = renderToStaticMarkup(React.createElement(PacingWidget, { currentRevenue: b.earned_to_date, seasonTarget: b.goal_full_year,
    gamesPlayed: 7, totalGamesInSeason: 19, booksPace: { goalToDate: b.goal_to_date, inPlayTarget: split.inPlay, ifQualify: split.ifQualify } }));
  const pace = b.earned_to_date / b.goal_to_date - 1;
  const euro = v => `€${v.toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
  assert.ok(html.includes(`/ ${euro(split.inPlay)}`), 'in-play target shown');
  assert.ok(html.includes(euro(Math.round(split.inPlay * (1 + pace) * 100) / 100)), 'projection shown');
  assert.ok(html.includes(`${pace >= 0 ? '+' : ''}${(pace * 100).toFixed(1)}%`));
  assert.match(html, new RegExp(pace >= 0 ? 'text-green-400' : 'text-red-400'));
  if (pace >= 0) assert.doesNotMatch(html, /text-red-400|bg-red-500/);
  assert.match(html, /data-testid="if-qualify" class="[^"]*text-slate-500[^"]*">If we qualify: \+ €/);
});

test('detail pacing widgets (Ticketing total view, GameDay with/without Ticketing): in-play rule, never red when pace is positive', async () => {
  const { PacingWidget } = await import('../src/components/PacingWidget.tsx');
  const V = corpRoute.verticals;
  const cases = [
    ['Ticketing', V.Ticketing.earned_to_date, V.Ticketing.goal_to_date, PHASE_GOAL_SHARE.ticketing],
    ['GameDay', V.GameDay.earned_to_date, V.GameDay.goal_to_date, PHASE_GOAL_SHARE.gameday],
    ['GameDay + Ticketing', V.GameDay.earned_to_date + V.Ticketing.earned_to_date, V.GameDay.goal_to_date + V.Ticketing.goal_to_date, PHASE_GOAL_SHARE.gameday + PHASE_GOAL_SHARE.ticketing],
  ];
  for (const [label, earned, goalToDate, share] of cases) {
    const split = phaseTargets(corpRoute.phases, corpRoute.closedPeriods, share);
    const html = renderToStaticMarkup(React.createElement(PacingWidget, { currentRevenue: earned, seasonTarget: 1, gamesPlayed: 7,
      totalGamesInSeason: 19, projectedRevenue: 1, booksPace: { goalToDate, inPlayTarget: split.inPlay, ifQualify: split.ifQualify } }));
    const pace = (earned / goalToDate - 1) * 100;
    const shown = `${pace >= 0 ? '+' : ''}${pace.toFixed(1)}%`;
    assert.ok(html.includes(`<p class="text-lg font-bold">${shown}</p>`), `${label}: forecast vs target = pace ${shown}`);
    if (pace >= 0) assert.doesNotMatch(html, /text-red-400|bg-red-500/, `${label}: no red while pace is positive`);
    const variance = split.inPlay * pace / 100;
    assert.ok(html.includes(`${variance >= 0 ? '+' : '-'}€${(Math.abs(variance) / 1000).toFixed(0)}k`), `${label}: variance vs in-play target`);
  }
});

test('Ticketing "GameDay Only" view is never compared with the whole Ticketing goal', async () => {
  const { PacingWidget } = await import('../src/components/PacingWidget.tsx');
  const html = renderToStaticMarkup(React.createElement(PacingWidget, { currentRevenue: 194372, seasonTarget: routeGoal('Ticketing'),
    gamesPlayed: 7, totalGamesInSeason: 19, projectedRevenue: 527581, goalAppliesToTotalView: true }));
  assert.match(html, /data-testid="goal-total-view" class="[^"]*text-slate-500[^"]*">Goal applies to Total view</);
  assert.doesNotMatch(html, /Forecast vs Target|vs season target|%|text-red/);
  assert.match(source, /goalAppliesToTotalView=\{ticketingGoalTotalViewOnly\}/);
  assert.match(source, /ticketingGoalTotalViewOnly = viewMode !== 'total' && selectedSeasons\.some\(season => isSeason2627\(season\)\)/);
});

test('GameDay financial overview: target text from the books, no hardcoded 1.25M / 2.9M', async () => {
  const gdSource = fs.readFileSync(new URL('../src/components/GameDayDashboard.tsx', import.meta.url), 'utf8');
  assert.doesNotMatch(gdSource, /1\.25M|2\.9M|1250000|2900000/);
  const { GameDayDashboard } = await import('../src/components/GameDayDashboard.tsx');
  const game = { date: '01/10/2026', season: '26-27', opponent: 'X', attendance: 1, tixRevenue: 1, merchRevenue: 1, fbRevenue: 1, hospitalityRevenue: 0,
    parkingRevenue: 0, expRevenue: 0, sponsorshipRevenue: 0, totalRevenue: 3 };
  const split = phaseTargets(corpRoute.phases, corpRoute.closedPeriods, PHASE_GOAL_SHARE.gameday);
  let html = renderToStaticMarkup(React.createElement(GameDayDashboard, { data: [game], target: split.inPlay, targetInPlay: true }));
  assert.ok(html.includes(`Net excl. Tix (Target in play €${(split.inPlay / 1e6).toFixed(2)}M)`));
  html = renderToStaticMarkup(React.createElement(GameDayDashboard, { data: [game], target: null }));
  assert.ok(html.includes('>Net excl. Tix<') && !/Target/.test(html.match(/Net excl\. Tix[^<]*/)[0]));
});

test('Merchandising banner: closed revenue includes other books entries; store analytics remain separate', () => {
  const merch = fs.readFileSync(new URL('../src/components/MerchandisingView.tsx', import.meta.url), 'utf8');
  assert.match(merch, /booksMerchFigure = closedMerch && merchBooks && !excludeVB \? merchBooks\.earned_to_date : null/);
  assert.match(merch, /data-testid="merch-current" className="text-xl font-bold">\{bannerBooks === 'unavailable' \? '—' : formatCurrency\(bannerRevenue\)\}/);
  assert.match(merch, /bannerRevenue \/ bannerGoal \* 100/);
  assert.match(merch, /bannerGoal - bannerRevenue/);
  // Each view has its own books goal: store (Merchandising), arena (GameDay component), whole = store + arena.
  assert.match(merch, /const store = \{ goal: merchBooks\.goal_full_year, goalToDate: merchBooks\.goal_to_date, earned: closedMerch\?\.forBooks \?\? merchBooks\.earned_to_date \}/);
  const a = corpRoute.arenaMerchandise;
  assert.ok(a && a.goal_full_year > 0 && a.goal_to_date <= a.goal_full_year, 'arena goal from the books');
  // XShop merchandise products only (BigQuery mapping) + shipping charged to customers − the books' arena merchandise; tick within €5.
  assert.match(merch, /data-testid="merch-shipping"[\s\S]*Shipping charged to customers[\s\S]*included/);
  assert.match(merch, /merchBooksRevenue\(store, lines/);
  assert.match(merch, /storeNet \+ Math.round\(shipping \* 100\) - Math.round\(arena \* 100\)/);
  assert.match(merch, /<MerchBooksRevenue[\s\S]*total=\{closedMerch.forBooks\}/);
  assert.match(merch, /Live, includes/);
  const m = corpRoute.verticals.Merchandising;
  assert.ok(m.earned_to_date / m.goal_full_year * 100 > 0);
});
