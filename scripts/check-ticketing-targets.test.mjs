import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import ts from 'typescript';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { getTicketingSeasonPlan } from '../src/utils/ticketingTargets.ts';
import { compareRevenueForecast } from '../src/utils/revenueForecast.ts';
import { playedFixtures } from '../src/utils/fixtureEligibility.ts';

// 2026/27 goals come from the management books; competitions share the
// Ticketing goal_full_year in proportion to their fixtures (15 + 3 + 1 = 19).
import { routeGoal } from './corp-route-fixture.mjs';
const TIX_GOAL = routeGoal('Ticketing');
const share = games => Math.round(TIX_GOAL * games / 19 * 100) / 100;
const combinations = [
  [['LBA'], share(15), 15],
  [['BCL'], share(3), 3],
  [['LBA - Pre Season'], share(1), 1],
  [['LBA', 'BCL'], share(18), 18],
  [['LBA', 'LBA - Pre Season'], share(16), 16],
  [['BCL', 'LBA - Pre Season'], share(4), 4],
  [['LBA', 'BCL', 'LBA - Pre Season'], TIX_GOAL, 19],
  [['All'], TIX_GOAL, 19],
];
for (const [leagues, target, games] of combinations) {
  test(`2026/27 ${leagues.join(' + ')} uses the books goal share and fixture count`, () => {
    for (const mode of ['total', 'gameday']) {
      assert.deepEqual(getTicketingSeasonPlan(['26-27'], leagues, mode, 0, TIX_GOAL), { target, games, goalUnavailable: false });
    }
  });
}

test('without the books, 2026/27 has no goal instead of an old constant', () => {
  for (const goal of [null, undefined]) {
    const plan = getTicketingSeasonPlan(['26-27'], ['All'], 'total', 0, goal);
    assert.deepEqual(plan, { target: 0, games: 19, goalUnavailable: true });
  }
});

test('historical targets are not rebased to this year, in either view or report', () => {
  for (const season of ['25-26', '24-25']) {
    for (const leagues of [['LBA'], ['BCL'], ['All']]) {
      assert.deepEqual(getTicketingSeasonPlan([season], leagues, 'total'), { target: 1650000, games: 15, goalUnavailable: false });
      assert.deepEqual(getTicketingSeasonPlan([season], leagues, 'gameday'), { target: 495000, games: 15, goalUnavailable: false });
    }
  }
  assert.deepEqual(getTicketingSeasonPlan(['25-26', '26-27'], ['LBA'], 'total', 0, TIX_GOAL), { target: Math.round((1650000 + share(15)) * 100) / 100, games: 30, goalUnavailable: false });
});

test('aliases, duplicate selections and absent budgets never duplicate or invent targets', () => {
  assert.deepEqual(getTicketingSeasonPlan(['26/27', '2026-2027', '26-27'], ['LBA', 'LBA'], 'total', 0, TIX_GOAL), { target: share(15), games: 15, goalUnavailable: false });
  assert.deepEqual(getTicketingSeasonPlan(['26-27'], [], 'total', 0, TIX_GOAL), { target: 0, games: 0, goalUnavailable: false });
  assert.deepEqual(getTicketingSeasonPlan(['26-27'], ['Unknown competition'], 'total', 0, TIX_GOAL), { target: 0, games: 0, goalUnavailable: false });
  assert.deepEqual(getTicketingSeasonPlan(['26-27'], ['BCL'], 'total', 5, TIX_GOAL), { target: share(3), games: 5, goalUnavailable: false });
});

// Render the actual widget source, stubbing only translations and icon components.
const widgetSource = fs.readFileSync(new URL('../src/components/PacingWidget.tsx', import.meta.url), 'utf8')
  .replace(/^import .*;$/gm, '')
  .replace('export const PacingWidget', 'const PacingWidget');
const compiled = ts.transpileModule(widgetSource, {
  compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2020 },
}).outputText;
const Icon = () => null;
const Widget = new Function('React', 'useLanguage', 'compareRevenueForecast', 'Target', 'TrendingUp', 'AlertTriangle',
  `${compiled}; return PacingWidget;`)(React, () => ({ t: key => key }), compareRevenueForecast, Icon, Icon, Icon);
const render = (revenue, played, plan) => renderToStaticMarkup(React.createElement(Widget, {
  currentRevenue: revenue, gamesPlayed: played, seasonTarget: plan.target, totalGamesInSeason: plan.games,
  goalUnavailable: plan.goalUnavailable,
}));

test('changing competition recalculates the visible goal, games, forecast and pace together', () => {
  for (const [leagues, target, games] of combinations) {
    const plan = getTicketingSeasonPlan(['26-27'], leagues, 'total', 1, TIX_GOAL);
    const html = render(target / games, 1, plan);
    assert.ok(html.includes(`€${Math.round(target).toLocaleString('en-GB')}`), html);
    assert.match(html, new RegExp(`1 / ${games} Games Played`));
    assert.match(html, /[+-]0\.0%/); // goal not a whole number of cents per game: tiny rounding either way
    assert.doesNotMatch(html, /NaN|Infinity/);
  }
});

test('preseason share stays exact; no games and unknown competitions do not invent a projection', () => {
  const plan = getTicketingSeasonPlan(['26-27'], ['LBA - Pre Season'], 'total', 0, TIX_GOAL);
  assert.ok(render(0, 0, plan).includes(`€${Math.round(share(1)).toLocaleString('en-GB')}`), 'pre-season share of the route goal');
  assert.match(render(0, 0, plan), /Projection unavailable/);
  assert.doesNotMatch(render(0, 0, plan), /0\.0M|NaN|Infinity/);
  assert.match(render(0, 0, { target: 0, games: 0 }), /No target configured/);
});

test('an unreadable books goal shows a visible warning, never a goal', () => {
  const html = render(100000, 1, getTicketingSeasonPlan(['26-27'], ['All'], 'total', 1, null));
  assert.match(html, /Goal unavailable/);
  assert.match(html, /role="alert"/);
  assert.doesNotMatch(html, /2,072,500|1,850,000|Forecast vs Target/);
});

test('upcoming sales stay outside performance pace and do not change the configured game count', () => {
  const fixtures = [
    { season: '26-27', league: 'LBA', date: '2026-10-01', revenue: 100000 },
    { season: '26-27', league: 'LBA', date: '2026-10-20', revenue: 900000 },
  ];
  const played = playedFixtures(fixtures, '2026-10-15');
  const plan = getTicketingSeasonPlan(['26-27'], ['LBA'], 'total', played.length, TIX_GOAL);
  const html = render(played.reduce((sum, game) => sum + game.revenue, 0), played.length, plan);
  assert.match(html, /€1,500,000/);
  assert.match(html, /1 \/ 15 Games Played/);
  assert.doesNotMatch(html, /€900,000|€1,000,000 \//);
});
