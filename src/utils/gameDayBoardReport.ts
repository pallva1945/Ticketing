import type { GameDayData } from '../types';
import { PHASE_GOAL_SHARE, type CorpPhaseSummary } from './corpVerticals';
import { fixtureDay } from './fixtureEligibility';
import { growth, isPreSeason, monthLabelIt, seasonLabel, shortDay, type ReportScope } from './ticketingBoardReport';

/**
 * Figures for the GameDay board report (YTD, one month or one game of the current season), same concept as the Ticketing one.
 * Played games only; every number comes from the GameDay data and the books' phase goals.
 *
 * Definitions (as in the app's GameDay pages and the books):
 *  - ricavi GameDay = total − Ticketing (what the GameDay goal measures).
 *  - spesa operativa = F&B + Merchandising + Hospitality + Parking + Experience; €/spettatore = total ÷ total attendance.
 *  - Sponsorship is an allocation, never spectator spending.
 *  - A game whose operational streams are not entered yet counts toward the goal (its entered totals) but is left out of
 *    per-game comparisons, so missing figures never read as zero.
 */

export const STREAMS = [
  { key: 'sponsorship', label: 'Sponsorship', operational: false },
  { key: 'hospitality', label: 'Hospitality', operational: true },
  { key: 'merch', label: 'Merchandising', operational: true },
  { key: 'fb', label: 'F&B', operational: true },
  { key: 'parking', label: 'Parking', operational: true },
  { key: 'exp', label: 'Experience', operational: true },
  { key: 'tv', label: 'TV', operational: false },
] as const;
export type StreamKey = typeof STREAMS[number]['key'];

export interface GameDayFigures extends Record<StreamKey, number> {
  id: string; season: string; league: string; opponent: string; day: string;
  attendance: number; tix: number; revenue: number; operational: number; complete: boolean;
}

const OPERATIONAL_FIELDS = ['merchRevenue', 'hospitalityRevenue', 'parkingRevenue', 'fbRevenue', 'expRevenue'] as const;
const last = <T>(items: readonly T[]): T | undefined => items[items.length - 1];
const sumBy = <T>(items: T[], fn: (item: T) => number) => items.reduce((s, i) => s + fn(i), 0);
const avgBy = <T>(items: T[], fn: (item: T) => number): number | null => (items.length ? sumBy(items, fn) / items.length : null);
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);

export function gameDayFigures(g: GameDayData): GameDayFigures {
  const day = fixtureDay(g.date);
  const operational = g.merchRevenue + g.fbRevenue + g.hospitalityRevenue + g.parkingRevenue + g.expRevenue;
  return {
    id: `${g.season}|${g.league}|${day}|${g.opponent}`, season: g.season, league: g.league, opponent: g.opponent, day,
    attendance: g.attendance, tix: g.tixRevenue, revenue: g.totalRevenue - g.tixRevenue, operational,
    sponsorship: g.sponsorshipRevenue, hospitality: g.hospitalityRevenue, merch: g.merchRevenue, fb: g.fbRevenue,
    parking: g.parkingRevenue, exp: g.expRevenue, tv: g.tvRevenue,
    complete: !g.reported || OPERATIONAL_FIELDS.every(f => g.reported![f] !== false),
  };
}

export interface GameDayAggregate extends Record<StreamKey, number | null> {
  games: number; revenue: number | null; revenueTotal: number; operational: number | null; operationalTotal: number;
  attendance: number | null; attendanceTotal: number; perHead: number | null; revenuePerHead: number | null;
  perHeadBy: Record<StreamKey, number | null>;
}

export function aggregateGameDay(games: GameDayFigures[]): GameDayAggregate {
  const att = sumBy(games, g => g.attendance);
  const streams = Object.fromEntries(STREAMS.map(s => [s.key, avgBy(games, g => g[s.key])])) as Record<StreamKey, number | null>;
  return {
    ...streams, games: games.length,
    revenue: avgBy(games, g => g.revenue), revenueTotal: sumBy(games, g => g.revenue),
    operational: avgBy(games, g => g.operational), operationalTotal: sumBy(games, g => g.operational),
    attendance: avgBy(games, g => g.attendance), attendanceTotal: att,
    perHead: ratio(sumBy(games, g => g.operational), att), revenuePerHead: ratio(sumBy(games, g => g.revenue), att),
    perHeadBy: Object.fromEntries(STREAMS.map(s => [s.key, ratio(sumBy(games, g => g[s.key]), att)])) as Record<StreamKey, number | null>,
  };
}

export interface GameDayGoal {
  league: string; goal: number | null; ifQualify: number; homeGames: number | null;
  played: number; collected: number; avg: number | null; perHead: number | null;
  vsPrevious: number | null; games: { opponent: string; day: string }[];
}

export interface GameDayPosition { season: string; games: number; expected: number; revenue: number; avgRevenue: number | null; perHead: number | null; attendance: number; avgAttendance: number | null }
export interface GameDayOpponentRow { opponent: string; bySeason: Record<string, { revenue: number; perHead: number | null } | null> }

export interface GameDayReport {
  scope: ReportScope; season: string; previous: string | null; seasons: string[];
  primaryLeague: string; title: string; subtitle: string;
  scopeGames: GameDayFigures[]; pending: GameDayFigures[]; current: GameDayAggregate;
  previousAvg: GameDayAggregate | null; previousPositions: GameDayAggregate | null;
  previousCount: number; previousExcluded: string[]; positionsLabel: string;
  goals: GameDayGoal[]; seasonToDateTotal: number; seasonToDateLeagues: string[];
  positions: GameDayPosition[]; opponents: GameDayOpponentRow[]; opponentsWithoutHistory: string[];
  seasonPerHead: Record<string, GameDayAggregate | null>;
  generatedOn: string; fileName: string;
}

export interface GameDayReportInput {
  /** Every GameDay fixture (played and upcoming); the report keeps played ones only. */
  games: GameDayData[];
  /** Europe/Rome day (YYYY-MM-DD); fixtures on or after it are not played yet. */
  asOf: string;
  scope: ReportScope;
  /** Ids of earlier-season games left out of every comparison average. */
  excluded: string[];
  /** Books' phase goals (combined Ticketing + GameDay); null when unavailable. */
  phases: CorpPhaseSummary[] | null;
}

const ordinal = (n: number) => `${n}ª`;
const listIt = (items: string[]) => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${last(items)}`;

/** Played games of the latest season that a report can cover (pre-season friendlies excluded). */
export function reportableGameDayGames(games: GameDayData[], asOf: string) {
  const all = games.map(gameDayFigures).filter(g => g.day);
  const season = last([...new Set(all.map(g => g.season))].sort()) ?? null;
  const played = all.filter(g => g.season === season && g.day < asOf && !isPreSeason(g.league)).sort((a, b) => a.day.localeCompare(b.day));
  return { season, played };
}

export function buildGameDayReport(input: GameDayReportInput): GameDayReport {
  const all = input.games.map(gameDayFigures).filter(g => g.day).sort((a, b) => a.day.localeCompare(b.day));
  const played = all.filter(g => g.day < input.asOf);
  const seasonsAll = [...new Set(all.map(g => g.season))].sort();
  const season = last(seasonsAll);
  if (!season) throw new Error('Nessuna gara disponibile.');
  const seasons = seasonsAll.slice(-4);
  const previous = seasons.length > 1 ? seasons[seasons.length - 2] : null;
  const excluded = new Set(input.excluded);
  // Comparisons use games with every stream entered; earlier-season games ticked by the user are left out.
  const comparable = (g: GameDayFigures) => g.complete && (g.season === season || !excluded.has(g.id));

  const current = played.filter(g => g.season === season && !isPreSeason(g.league));
  const scopeAll = input.scope.kind === 'ytd' ? current
    : input.scope.kind === 'month' ? current.filter(g => g.day.slice(0, 7) === (input.scope as { month: string }).month)
      : current.filter(g => g.id === (input.scope as { gameId: string }).gameId);
  if (!scopeAll.length) throw new Error('Nessuna gara giocata nel periodo scelto.');
  const scopeEnd = last(scopeAll)!.day;
  const leagues = [...new Set(current.map(g => g.league))];
  const primaryLeague = scopeAll.some(g => g.league === 'LBA') ? 'LBA' : scopeAll[0].league;
  const scopeL = scopeAll.filter(g => g.league === primaryLeague);
  const scopeComplete = scopeL.filter(g => g.complete);
  const pending = scopeAll.filter(g => !g.complete);
  const toDate = current.filter(g => g.day <= scopeEnd);

  const prevAll = previous ? played.filter(g => g.season === previous && g.league === primaryLeague) : [];
  const prevBase = prevAll.filter(comparable);
  const previousExcluded = prevAll.filter(g => g.complete && !comparable(g)).map(g => g.opponent);

  // Same calendar positions within each season's home games of the competition.
  const fixturesOf = (s: string) => all.filter(g => g.season === s && g.league === primaryLeague);
  const currentFixtures = fixturesOf(season);
  const positions = scopeComplete.map(g => currentFixtures.findIndex(f => f.id === g.id) + 1).filter(p => p > 0);
  const atPositions = (s: string) => {
    const list = fixturesOf(s);
    return positions.map(p => list[p - 1]).filter((g): g is GameDayFigures => !!g && g.day < input.asOf && comparable(g));
  };
  const prevPositionGames = previous ? atPositions(previous) : [];
  const positionSeries: GameDayPosition[] = seasons.map(s => {
    const games = s === season ? scopeComplete : atPositions(s);
    const agg = aggregateGameDay(games);
    return { season: s, games: games.length, expected: positions.length, revenue: agg.revenueTotal, avgRevenue: agg.revenue,
      perHead: agg.perHead, attendance: agg.attendanceTotal, avgAttendance: agg.attendance };
  });
  const range = positions.length ? (positions.length === 1 ? `gara n. ${positions[0]}`
    : positions.every((p, i) => i === 0 || p === positions[i - 1] + 1) ? `gare ${positions[0]}–${last(positions)}` : `gare ${positions.join(', ')}`) : '';
  const positionsLabel = input.scope.kind === 'ytd'
    ? `prime ${positions.length} gare casalinghe ${primaryLeague} di ogni stagione`
    : `${range} casalinghe ${primaryLeague} di ogni stagione`;

  // Same opponents with at least one comparable previous-season game.
  const scopeOpponents = [...new Set(scopeComplete.map(g => g.opponent))];
  const byOpp = (s: string, opp: string) => {
    const games = played.filter(g => g.season === s && g.league === primaryLeague && g.opponent === opp && comparable(g)
      && (s !== season || scopeComplete.some(x => x.id === g.id)));
    if (!games.length) return null;
    const agg = aggregateGameDay(games);
    return { revenue: agg.revenue!, perHead: agg.perHead };
  };
  const withHistory = scopeOpponents.filter(o => previous && byOpp(previous, o));
  const opponents = withHistory.map(o => ({ opponent: o, bySeason: Object.fromEntries(seasons.map(s => [s, byOpp(s, o)])) }));
  const opponentsWithoutHistory = scopeOpponents.filter(o => !withHistory.includes(o));

  // Goals from the books: non-contingent phases of each competition at the GameDay share.
  const goalsFor = (league: string): GameDayGoal => {
    const phases = (input.phases ?? []).filter(p => p.phase.toUpperCase().startsWith(league.toUpperCase()));
    const inPlay = phases.filter(p => !p.contingent);
    const games = toDate.filter(g => g.league === league);
    const prevTotal = previous ? sumBy(played.filter(g => g.season === previous && g.league === league), g => g.revenue) : 0;
    const goal = input.phases && inPlay.length ? Math.round(sumBy(inPlay, p => p.goal) * PHASE_GOAL_SHARE.gameday) : null;
    const complete = games.filter(g => g.complete);
    return {
      league, goal, homeGames: inPlay.length ? sumBy(inPlay, p => p.home_games) : null,
      ifQualify: Math.round(sumBy(phases.filter(p => p.contingent), p => p.goal) * PHASE_GOAL_SHARE.gameday),
      played: games.length, collected: sumBy(games, g => g.revenue), avg: avgBy(complete, g => g.revenue),
      perHead: aggregateGameDay(complete).perHead,
      vsPrevious: goal !== null && prevTotal > 0 ? goal / prevTotal - 1 : null,
      games: games.map(g => ({ opponent: g.opponent, day: g.day })),
    };
  };
  const goalLeagues = ['LBA', ...leagues.filter(l => l !== 'LBA').sort()].filter(l => leagues.includes(l));

  // Spending per spectator by stream, each season (whole season, or the scope for the current one).
  const seasonPerHead = Object.fromEntries(seasons.map(s => {
    const games = s === season ? scopeComplete : played.filter(x => x.season === s && x.league === primaryLeague && comparable(x));
    return [s, games.length ? aggregateGameDay(games) : null];
  }));

  const seasonText = `Stagione 20${season.slice(0, 2)}/${season.slice(3)}`;
  const progress = goalLeagues.map(l => {
    const games = toDate.filter(g => g.league === l);
    const lastGame = last(games);
    return lastGame ? `${l === goalLeagues[0] ? `alla ${ordinal(games.length)} gara casalinga ${l}` : `alla ${ordinal(games.length)} di ${l}`} (vs ${lastGame.opponent})` : null;
  }).filter((x): x is string => !!x);
  let title = 'GameDay Report';
  let subtitle: string;
  if (input.scope.kind === 'ytd') subtitle = `${seasonText} · aggiornato ${listIt(progress)}`;
  else if (input.scope.kind === 'month') {
    const parts = [...new Set(scopeAll.map(g => g.league))].map(l => {
      const gs = scopeAll.filter(g => g.league === l);
      return `${gs.length} ${gs.length === 1 ? 'gara' : 'gare'} ${l} (${gs.map(g => g.opponent).join(', ')})`;
    });
    title = `GameDay Report · ${monthLabelIt(input.scope.month).replace(/^./, c => c.toUpperCase())}`;
    subtitle = `${seasonText} · ${listIt(parts)}`;
  } else {
    const g = scopeAll[0];
    const n = all.filter(f => f.season === season && f.league === g.league).findIndex(f => f.id === g.id) + 1;
    title = `GameDay Report · vs ${g.opponent}`;
    subtitle = `${seasonText} · ${shortDay(g.day)}/${g.day.slice(0, 4)} · ${ordinal(n)} gara casalinga ${g.league}`;
  }

  return {
    scope: input.scope, season, previous, seasons, primaryLeague, title, subtitle,
    scopeGames: scopeAll, pending, current: aggregateGameDay(scopeComplete),
    previousAvg: prevBase.length ? aggregateGameDay(prevBase) : null,
    previousPositions: prevPositionGames.length ? aggregateGameDay(prevPositionGames) : null,
    previousCount: prevBase.length, previousExcluded, positionsLabel,
    goals: goalLeagues.map(goalsFor), seasonToDateTotal: sumBy(toDate, g => g.revenue), seasonToDateLeagues: goalLeagues,
    positions: positionSeries, opponents, opponentsWithoutHistory, seasonPerHead,
    generatedOn: input.asOf,
    fileName: `Pallacanestro_Varese_Report_gameday_${input.scope.kind === 'ytd' ? `YTD_${scopeEnd}` : input.scope.kind === 'month' ? input.scope.month : `${scopeAll[0].day}_${scopeAll[0].opponent.replace(/[^A-Za-z0-9]+/g, '-')}`}`,
  };
}

export { growth, seasonLabel };
