import { SEASON_TARGET_GAMEDAY, SEASON_TARGET_GAMEDAY_TOTAL } from '../constants';
import { corpGoalShare, FIXTURES_26_27, getTicketingSeasonPlan, normalizeTargetSeason, type SeasonPlan } from './ticketingTargets';
import type { GameDayData } from '../types';

/** Books goals for 2026/27 (goal_full_year); null means the books could not be read. */
export interface GameDayCorpGoals { ticketing: number | null; gameDay: number | null }

const normalizeSeason = normalizeTargetSeason;

/**
 * GameDay revenue excluding Ticketing (optionally plus Ticketing).
 * 2026/27 goals come only from the management books; historical seasons keep
 * their original constants.
 */
export function getGameDaySeasonPlan(
  seasons: string[],
  leagues: string[],
  includeTicketing: boolean,
  playedGames = 0,
  corp: GameDayCorpGoals | null = null,
): SeasonPlan {
  const normalizedSeasons = [...new Set(seasons.map(normalizeSeason))];
  let target = 0;
  let goalUnavailable = false;
  for (const season of normalizedSeasons) {
    if (season === '26-27') {
      let seasonGames = 0;
      for (const [league, count] of Object.entries(FIXTURES_26_27)) {
        if (leagues.includes('All') || leagues.includes(league)) seasonGames += count;
      }
      if (seasonGames === 0) continue;
      const gameDayGoal = corp?.gameDay ?? null;
      if (gameDayGoal === null || !Number.isFinite(gameDayGoal)) goalUnavailable = true;
      else target += corpGoalShare(gameDayGoal, seasonGames);
      if (includeTicketing) {
        const tix = getTicketingSeasonPlan([season], leagues, 'total', 0, corp?.ticketing ?? null);
        target += tix.target;
        goalUnavailable ||= tix.goalUnavailable;
      }
    } else {
      // Historical combined budgets remain exactly as originally configured.
      target += includeTicketing ? SEASON_TARGET_GAMEDAY_TOTAL : SEASON_TARGET_GAMEDAY;
    }
  }
  // Both revenue streams cover the same home fixtures; do not count games twice.
  const { games } = getTicketingSeasonPlan(normalizedSeasons, leagues, 'total', playedGames, corp?.ticketing ?? 0);
  return { target: Math.round(target * 100) / 100, games, goalUnavailable };
}

/** Sum competition forecasts, not a pooled average. Supply completed, filtered fixtures only. */
export function getGameDayRevenueForecast(
  seasons: string[],
  leagues: string[],
  includeTicketing: boolean,
  playedData: readonly Pick<GameDayData, 'season' | 'league' | 'totalRevenue' | 'tixRevenue'>[],
): { projectedRevenue: number | null; games: number } {
  let forecastCents = 0;
  let games = 0;
  let groups = 0;
  let complete = true;
  for (const season of new Set(seasons.map(normalizeSeason))) {
    const seasonData = playedData.filter(game => normalizeSeason(game.season) === season
      && (leagues.includes('All') || leagues.includes(game.league)));
    // Historical seasons retain a single original season budget and fixture baseline.
    const competitions: (string | null)[] = season === '26-27'
      ? Object.keys(FIXTURES_26_27).filter(league => leagues.includes('All') || leagues.includes(league))
      : [null];
    if (season === '26-27' && seasonData.some(game => !(game.league in FIXTURES_26_27))) {
      complete = false;
    }
    for (const competition of competitions) {
      groups++;
      const fixtures = competition === null ? seasonData : seasonData.filter(game => game.league === competition);
      // Only the fixture count is used here, so no goal is needed.
      const { games: planGames } = getTicketingSeasonPlan([season], competition === null ? leagues : [competition], 'total', fixtures.length, 0);
      games += planGames;
      if (!fixtures.length) {
        // Do not invent a projection for a competition that has not played.
        complete = false;
        continue;
      }
      const revenue = fixtures.reduce((sum, game) => sum + game.totalRevenue
        - (includeTicketing ? 0 : game.tixRevenue), 0);
      forecastCents += Math.round(revenue / fixtures.length * planGames * 100);
    }
  }
  return {
    projectedRevenue: complete && groups > 0 ? forecastCents / 100 : null,
    games,
  };
}
