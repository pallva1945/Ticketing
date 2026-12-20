import { getFixedCapacityForSeason } from '../constants';
import { GameData, SalesChannel } from '../types';
import { PHASE_GOAL_SHARE, type CorpPhaseSummary } from './corpVerticals';
import { fixtureDay } from './fixtureEligibility';

/**
 * Figures for the Ticketing board report (YTD, one month or one game of the current season).
 * Played games only; every number is derived from the ticketing data and the books' phase goals.
 *
 * Definitions (as in the ticket office's board report):
 *  - paganti = attendance − all giveaways (Total GA); omaggi = all giveaways.
 *  - prezzo medio biglietto = revenue ÷ paganti (aggregate ratio).
 *  - gameday = Tix + Miniplan + Varese Basketball + free giveaways (no protocol); its revenue = Tix + MP + VB.
 *  - corporate fix = season fixed seats − season tickets − protocol (never above corporate sold);
 *    corporate a gara = the rest of corporate.
 *  - intero/ridotto on Tix: Tix split by the game's full-price share of all paid tickets (estimate).
 */

export type ReportScope = { kind: 'ytd' } | { kind: 'month'; month: string } | { kind: 'game'; gameId: string };

export interface GameFigures {
  id: string; season: string; league: string; opponent: string; day: string;
  revenue: number; attendance: number; paid: number; comps: number; capacity: number; occupied?: number | null;
  abb: number; corp: number; prot: number; tix: number; tixRevenue: number;
  mp: number; vb: number; gaFree: number;
  gameday: number; gamedayPaid: number; gamedayRevenue: number;
  corpFix: number; corpGame: number; fullTix: number; discTix: number;
}

const last = <T>(items: readonly T[]): T | undefined => items[items.length - 1];
const sumBy = <T>(items: T[], fn: (item: T) => number) => items.reduce((s, i) => s + fn(i), 0);
const avgBy = <T>(items: T[], fn: (item: T) => number): number | null => (items.length ? sumBy(items, fn) / items.length : null);
const ratio = (a: number, b: number): number | null => (b > 0 ? a / b : null);
export const growth = (current: number | null, base: number | null): number | null =>
  current === null || base === null || !(base > 0) ? null : current / base - 1;

export const isPreSeason = (league: string) => /pre\s*season/i.test(league);
export const seasonLabel = (season: string) => season.replace('-', '/');

export function gameFigures(g: GameData): GameFigures {
  const qty = (c: SalesChannel) => sumBy(g.salesBreakdown.filter(s => s.channel === c), s => s.quantity);
  const eur = (c: SalesChannel) => sumBy(g.salesBreakdown.filter(s => s.channel === c), s => s.revenue);
  const comps = g.ticketTypeBreakdown?.giveaway ?? 0;
  const paid = Math.max(0, g.attendance - comps);
  const abb = qty(SalesChannel.ABB); const corp = qty(SalesChannel.CORP); const prot = qty(SalesChannel.PROTOCOL);
  const tix = qty(SalesChannel.TIX); const mp = qty(SalesChannel.MP); const vb = qty(SalesChannel.VB);
  const gaFree = g.ticketTypeBreakdown?.giveawayGameDay ?? qty(SalesChannel.GIVEAWAY);
  const fixedSeats = sumBy(Object.keys(g.zoneCapacities || {}), zone => getFixedCapacityForSeason(g.season, zone, g.zoneCapacities[zone]));
  const corpFix = Math.min(corp, Math.max(0, fixedSeats - abb - prot));
  const fullShare = paid > 0 ? Math.min(1, (g.ticketTypeBreakdown?.full ?? 0) / paid) : 0;
  const fullTix = Math.round(tix * fullShare);
  return {
    id: g.id, season: g.season, league: g.league, opponent: g.opponent, day: fixtureDay(g.date),
    revenue: g.totalRevenue, attendance: g.attendance, paid, comps, capacity: g.capacity, occupied: g.occupied,
    abb, corp, prot, tix, tixRevenue: eur(SalesChannel.TIX), mp, vb, gaFree,
    gameday: tix + mp + vb + gaFree, gamedayPaid: tix + mp + vb,
    gamedayRevenue: eur(SalesChannel.TIX) + eur(SalesChannel.MP) + eur(SalesChannel.VB),
    corpFix, corpGame: corp - corpFix, fullTix, discTix: tix - fullTix,
  };
}

export interface Aggregate {
  games: number; revenue: number | null; revenueTotal: number; attendance: number | null; attendanceTotal: number;
  paid: number | null; comps: number | null; compsShare: number | null; price: number | null;
  capacity: number | null; abb: number | null; corp: number | null; corpFix: number | null; corpGame: number | null; prot: number | null;
  tix: number | null; mp: number | null; vb: number | null; gaFree: number | null; gameday: number | null; gamedayPaid: number | null;
  gamedayRevenue: number | null; tixPrice: number | null; fullTix: number | null; discTix: number | null;
}

export function aggregate(games: GameFigures[]): Aggregate {
  const a = (fn: (g: GameFigures) => number) => avgBy(games, fn);
  return {
    games: games.length,
    revenue: a(g => g.revenue), revenueTotal: sumBy(games, g => g.revenue),
    attendance: a(g => g.attendance), attendanceTotal: sumBy(games, g => g.attendance),
    paid: a(g => g.paid), comps: a(g => g.comps),
    compsShare: ratio(sumBy(games, g => g.comps), sumBy(games, g => g.attendance)),
    price: ratio(sumBy(games, g => g.revenue), sumBy(games, g => g.paid)),
    capacity: a(g => g.capacity), abb: a(g => g.abb), corp: a(g => g.corp), corpFix: a(g => g.corpFix),
    corpGame: a(g => g.corpGame), prot: a(g => g.prot), tix: a(g => g.tix), mp: a(g => g.mp), vb: a(g => g.vb),
    gaFree: a(g => g.gaFree), gameday: a(g => g.gameday), gamedayPaid: a(g => g.gamedayPaid),
    gamedayRevenue: a(g => g.gamedayRevenue), tixPrice: ratio(sumBy(games, g => g.tixRevenue), sumBy(games, g => g.tix)),
    fullTix: a(g => g.fullTix), discTix: a(g => g.discTix),
  };
}

export interface GoalBlock {
  league: string; goal: number | null; ifQualify: number; homeGames: number | null;
  played: number; collected: number; avg: number | null;
  attendance: number | null; capacityShare: number | null; price: number | null;
  vsPrevious: number | null; games: { opponent: string; day: string }[];
}

export interface PositionSeries { season: string; games: number; expected: number; revenue: number; attendance: number; price: number | null; avgRevenue: number | null; avgAttendance: number | null }
export interface OpponentRow { opponent: string; bySeason: Record<string, { revenue: number; attendance: number; price: number | null } | null> }
export interface GamedayRow {
  label: string; day: string; prevBySeason: Record<string, number | null>; prevAvg: number | null; current: number;
  prevRevenueAvg: number | null; currentRevenue: number;
}

export interface TicketingReport {
  scope: ReportScope; season: string; previous: string | null; seasons: string[];
  primaryLeague: string; title: string; subtitle: string;
  heatGames: GameFigures[];
  scopeGames: GameFigures[]; current: Aggregate; previousAvg: Aggregate | null; previousPositions: Aggregate | null;
  previousCount: number; previousExcluded: string[]; positionsLabel: string;
  goals: GoalBlock[]; seasonToDateTotal: number; seasonToDateLeagues: string[];
  positions: PositionSeries[]; opponents: OpponentRow[]; opponentsWithoutHistory: string[];
  gamedayRows: GamedayRow[]; gamedaySeasonAvg: Record<string, number | null>; gamedaySeasonRevenue: Record<string, number | null>;
  sameOpponents: { games: number; prevAvg: number | null; currentAvg: number | null; prevRevenue: number | null; currentRevenue: number | null } | null;
  /** Europe/Rome day the report was produced (YYYY-MM-DD). */
  generatedOn: string;
  /** Document title; browsers propose it as the PDF file name. */
  fileName: string;
}

const MONTHS_IT = ['gennaio', 'febbraio', 'marzo', 'aprile', 'maggio', 'giugno', 'luglio', 'agosto', 'settembre', 'ottobre', 'novembre', 'dicembre'];
export const monthLabelIt = (ym: string) => `${MONTHS_IT[Number(ym.slice(5, 7)) - 1]} ${ym.slice(0, 4)}`;
export const shortDay = (day: string) => `${day.slice(8, 10)}/${day.slice(5, 7)}`;
const ordinal = (n: number) => `${n}ª`;
const listIt = (items: string[]) => items.length <= 1 ? items.join('') : `${items.slice(0, -1).join(', ')} e ${last(items)}`;

export interface ReportInput {
  /** Every ticketing fixture (played and upcoming); the report keeps played ones only. */
  games: GameData[];
  /** Europe/Rome day (YYYY-MM-DD); fixtures on or after it are not played yet. */
  asOf: string;
  scope: ReportScope;
  /** Ids of earlier-season games left out of every comparison average. */
  excluded: string[];
  /** Books' phase goals (combined Ticketing + GameDay); null when unavailable. */
  phases: CorpPhaseSummary[] | null;
}

/** Played games of the latest season that a report can cover (pre-season friendlies excluded). */
export function reportableGames(games: GameData[], asOf: string) {
  const all = games.map(gameFigures).filter(g => g.day);
  const season = last([...new Set(all.map(g => g.season))].sort()) ?? null;
  const played = all.filter(g => g.season === season && g.day < asOf && !isPreSeason(g.league))
    .sort((a, b) => a.day.localeCompare(b.day));
  return { season, played };
}

export function buildTicketingReport(input: ReportInput): TicketingReport {
  const all = input.games.map(gameFigures).filter(g => g.day).sort((a, b) => a.day.localeCompare(b.day));
  const played = all.filter(g => g.day < input.asOf);
  const seasonsAll = [...new Set(all.map(g => g.season))].sort();
  const season = last(seasonsAll);
  if (!season) throw new Error('Nessuna gara disponibile.');
  const seasons = seasonsAll.slice(-4);
  const previous = seasons.length > 1 ? seasons[seasons.length - 2] : null;
  const excluded = new Set(input.excluded);
  const comparable = (g: GameFigures) => g.season === season || !excluded.has(g.id);

  const current = played.filter(g => g.season === season && !isPreSeason(g.league));
  const scope = input.scope.kind === 'ytd' ? current
    : input.scope.kind === 'month' ? current.filter(g => g.day.slice(0, 7) === (input.scope as { month: string }).month)
      : current.filter(g => g.id === (input.scope as { gameId: string }).gameId);
  if (!scope.length) throw new Error('Nessuna gara giocata nel periodo scelto.');
  const scopeEnd = last(scope)!.day;
  const leagues = [...new Set(current.map(g => g.league))];
  const primaryLeague = scope.some(g => g.league === 'LBA') ? 'LBA' : scope[0].league;
  const scopeL = scope.filter(g => g.league === primaryLeague);
  const toDate = current.filter(g => g.day <= scopeEnd);

  // Earlier-season comparison base: whole previous season of the same competition, minus exclusions.
  const prevAll = previous ? played.filter(g => g.season === previous && g.league === primaryLeague) : [];
  const prevBase = prevAll.filter(comparable);
  const previousExcluded = prevAll.filter(g => !comparable(g)).map(g => g.opponent);

  // Calendar positions of the scope games within the season's home games of that competition.
  const fixturesOf = (s: string) => all.filter(g => g.season === s && g.league === primaryLeague);
  const currentFixtures = fixturesOf(season);
  const positions = scopeL.map(g => currentFixtures.findIndex(f => f.id === g.id) + 1).filter(p => p > 0);
  const atPositions = (s: string) => {
    const list = fixturesOf(s);
    return positions.map(p => list[p - 1]).filter((g): g is GameFigures => !!g && g.day < input.asOf && comparable(g));
  };
  const prevPositionGames = previous ? atPositions(previous) : [];
  const positionSeries: PositionSeries[] = seasons.map(s => {
    const games = s === season ? scopeL : atPositions(s);
    const agg = aggregate(games);
    return { season: s, games: games.length, expected: positions.length, revenue: agg.revenueTotal, attendance: agg.attendanceTotal,
      price: agg.price, avgRevenue: agg.revenue, avgAttendance: agg.attendance };
  });
  const range = positions.length ? (positions.length === 1 ? `gara n. ${positions[0]}`
    : positions.every((p, i) => i === 0 || p === positions[i - 1] + 1) ? `gare ${positions[0]}–${last(positions)}` : `gare ${positions.join(', ')}`) : '';
  const positionsLabel = input.scope.kind === 'ytd'
    ? `prime ${positions.length} gare casalinghe ${primaryLeague} di ogni stagione`
    : `${range} casalinghe ${primaryLeague} di ogni stagione`;

  // Same opponents: scope opponents with at least one previous-season game in the competition.
  const scopeOpponents = [...new Set(scopeL.map(g => g.opponent))];
  const byOpp = (s: string, opp: string) => {
    const games = played.filter(g => g.season === s && g.league === primaryLeague && g.opponent === opp && comparable(g)
      && (s !== season || scopeL.some(x => x.id === g.id)));
    if (!games.length) return null;
    const agg = aggregate(games);
    return { revenue: agg.revenue!, attendance: agg.attendance!, price: agg.price };
  };
  const withHistory = scopeOpponents.filter(o => previous && byOpp(previous, o));
  const opponents: OpponentRow[] = withHistory.map(o => ({ opponent: o, bySeason: Object.fromEntries(seasons.map(s => [s, byOpp(s, o)])) }));
  const opponentsWithoutHistory = scopeOpponents.filter(o => !withHistory.includes(o));

  // Goals from the books: non-contingent phases of each competition, Ticketing share.
  const goalsFor = (league: string): GoalBlock => {
    const phases = (input.phases ?? []).filter(p => p.phase.toUpperCase().startsWith(league.toUpperCase()));
    const inPlay = phases.filter(p => !p.contingent);
    const games = toDate.filter(g => g.league === league);
    const agg = aggregate(games);
    const prevTotal = previous ? sumBy(played.filter(g => g.season === previous && g.league === league), g => g.revenue) : 0;
    const goal = input.phases && inPlay.length ? Math.round(sumBy(inPlay, p => p.goal) * PHASE_GOAL_SHARE.ticketing) : null;
    return {
      league, goal, homeGames: inPlay.length ? sumBy(inPlay, p => p.home_games) : null,
      ifQualify: Math.round(sumBy(phases.filter(p => p.contingent), p => p.goal) * PHASE_GOAL_SHARE.ticketing),
      played: games.length, collected: agg.revenueTotal, avg: agg.revenue, attendance: agg.attendance,
      capacityShare: ratio(sumBy(games, g => g.occupied === null ? 0 : g.occupied ?? g.attendance),
        sumBy(games, g => g.occupied === null ? 0 : g.capacity)), price: agg.price,
      vsPrevious: goal !== null && prevTotal > 0 ? goal / prevTotal - 1 : null,
      games: games.map(g => ({ opponent: g.opponent, day: g.day })),
    };
  };
  const goalLeagues = ['LBA', ...leagues.filter(l => l !== 'LBA').sort()].filter(l => leagues.includes(l));
  const goals = goalLeagues.map(goalsFor);

  // Gameday by game against the same opponent in earlier seasons.
  const priorSeasons = seasons.filter(s => s !== season);
  const gamedayRows: GamedayRow[] = scopeL.map(g => {
    const prevBySeason = Object.fromEntries(priorSeasons.map(s => {
      const games = played.filter(x => x.season === s && x.league === primaryLeague && x.opponent === g.opponent && comparable(x));
      return [s, games.length ? avgBy(games, x => x.gameday) : null];
    }));
    const prevGames = played.filter(x => priorSeasons.includes(x.season) && x.league === primaryLeague && x.opponent === g.opponent && comparable(x));
    return { label: g.opponent, day: g.day, prevBySeason, prevAvg: avgBy(prevGames, x => x.gameday), current: g.gameday,
      prevRevenueAvg: avgBy(prevGames, x => x.gamedayRevenue), currentRevenue: g.gamedayRevenue };
  });
  const seasonGames = (s: string) => s === season ? scopeL : played.filter(x => x.season === s && x.league === primaryLeague && comparable(x));
  const gamedaySeasonAvg = Object.fromEntries(seasons.map(s => [s, avgBy(seasonGames(s), x => x.gameday)]));
  const gamedaySeasonRevenue = Object.fromEntries(seasons.map(s => [s, avgBy(seasonGames(s), x => x.gamedayRevenue)]));
  const prevSameOpp = played.filter(x => priorSeasons.includes(x.season) && x.league === primaryLeague && scopeOpponents.includes(x.opponent) && comparable(x));
  const curSameOpp = scopeL.filter(g => prevSameOpp.some(x => x.opponent === g.opponent));
  const sameOpponents = prevSameOpp.length ? {
    games: prevSameOpp.length, prevAvg: avgBy(prevSameOpp, x => x.gameday), currentAvg: avgBy(curSameOpp, x => x.gameday),
    prevRevenue: avgBy(prevSameOpp, x => x.gamedayRevenue), currentRevenue: avgBy(curSameOpp, x => x.gamedayRevenue),
  } : null;

  // Title line.
  const seasonText = `Stagione 20${season.slice(0, 2)}/${season.slice(3)}`;
  const progress = goalLeagues.map(l => {
    const games = toDate.filter(g => g.league === l);
    const lastGame = last(games);
    return lastGame ? `${l === goalLeagues[0] ? `alla ${ordinal(games.length)} gara casalinga ${l}` : `alla ${ordinal(games.length)} di ${l}`} (vs ${lastGame.opponent})` : null;
  }).filter((x): x is string => !!x);
  let title = 'Ticketing Report';
  let subtitle: string;
  if (input.scope.kind === 'ytd') subtitle = `${seasonText} · aggiornato ${listIt(progress)}`;
  else if (input.scope.kind === 'month') {
    const parts = [...new Set(scope.map(g => g.league))].map(l => {
      const gs = scope.filter(g => g.league === l);
      return `${gs.length} ${gs.length === 1 ? 'gara' : 'gare'} ${l} (${gs.map(g => g.opponent).join(', ')})`;
    });
    title = `Ticketing Report · ${monthLabelIt(input.scope.month).replace(/^./, c => c.toUpperCase())}`;
    subtitle = `${seasonText} · ${listIt(parts)}`;
  } else {
    const g = scope[0];
    const n = currentFixtures.findIndex(f => f.id === g.id) + 1;
    title = `Ticketing Report · vs ${g.opponent}`;
    subtitle = `${seasonText} · ${shortDay(g.day)}/${g.day.slice(0, 4)} · ${ordinal(n)} gara casalinga ${g.league}`;
  }

  const ytdLeagues = goalLeagues;
  return {
    scope: input.scope, season, previous, seasons, primaryLeague, title, subtitle,
    heatGames: scope.filter(g => !excluded.has(g.id) && g.season === '26-27'),
    scopeGames: scopeL, current: aggregate(scopeL), previousAvg: prevBase.length ? aggregate(prevBase) : null,
    previousPositions: prevPositionGames.length ? aggregate(prevPositionGames) : null,
    previousCount: prevBase.length, previousExcluded, positionsLabel,
    goals, seasonToDateTotal: sumBy(toDate, g => g.revenue), seasonToDateLeagues: ytdLeagues,
    positions: positionSeries, opponents, opponentsWithoutHistory,
    gamedayRows, gamedaySeasonAvg, gamedaySeasonRevenue, sameOpponents,
    generatedOn: input.asOf,
    fileName: `Pallacanestro_Varese_Report_ticketing_${input.scope.kind === 'ytd' ? `YTD_${scopeEnd}` : input.scope.kind === 'month' ? input.scope.month : `${scope[0].day}_${scope[0].opponent.replace(/[^A-Za-z0-9]+/g, '-')}`}`,
  };
}
