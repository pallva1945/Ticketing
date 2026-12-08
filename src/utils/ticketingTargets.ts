import { SEASON_TARGET_TOTAL, SEASON_TARGET_TICKETING_DAY } from '../constants';

/**
 * 2026/27 home fixtures by competition. The 2026/27 goal itself comes only from
 * the management books (`/api/corp/verticals`, goal_full_year); a competition
 * subset receives the goal in proportion to its share of the 19 fixtures.
 * Historical budgets remain unchanged.
 */
export const FIXTURES_26_27 = {
  LBA: 15,
  BCL: 3,
  'LBA - Pre Season': 1,
} as const;
export const TOTAL_FIXTURES_26_27 = Object.values(FIXTURES_26_27).reduce((sum, games) => sum + games, 0);

export function normalizeTargetSeason(season: string) {
  const normalized = season.trim().replace(/\//g, '-');
  return ['26-27', '2026-2027', '2026-27'].includes(normalized) ? '26-27' : normalized;
}

/** Books goal for the selected 2026/27 competitions, in whole cents. */
export function corpGoalShare(goal: number, games: number) {
  return Math.round(goal * games / TOTAL_FIXTURES_26_27 * 100) / 100;
}

export interface SeasonPlan { target: number; games: number; goalUnavailable: boolean }

/**
 * @param corpGoal Ticketing goal_full_year from the books. When it is null or
 * missing, 2026/27 has no goal (goalUnavailable) — never an old constant.
 */
export function getTicketingSeasonPlan(
  seasons: string[],
  leagues: string[],
  viewMode: 'total' | 'gameday',
  playedGames = 0,
  corpGoal: number | null = null,
): SeasonPlan {
  let target = 0;
  let games = 0;
  let goalUnavailable = false;
  const normalizedSeasons = [...new Set(seasons.map(normalizeTargetSeason))];
  for (const season of normalizedSeasons) {
    if (season === '26-27') {
      let seasonGames = 0;
      for (const [league, count] of Object.entries(FIXTURES_26_27)) {
        if (leagues.includes('All') || leagues.includes(league)) seasonGames += count;
      }
      games += seasonGames;
      if (seasonGames > 0) {
        if (corpGoal === null || !Number.isFinite(corpGoal)) goalUnavailable = true;
        else target += corpGoalShare(corpGoal, seasonGames);
      }
    } else {
      // Do not apply the books' 2026/27 goals to previous seasons.
      target += viewMode === 'gameday' ? SEASON_TARGET_TICKETING_DAY : SEASON_TARGET_TOTAL;
      games += 15;
    }
  }
  return { target: Math.round(target * 100) / 100, games: Math.max(games, playedGames), goalUnavailable };
}
