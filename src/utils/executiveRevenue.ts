import { getTicketingSeasonPlan } from './ticketingTargets';
import { getGameDaySeasonPlan, type GameDayCorpGoals } from './gameDayTargets';
import { compareRevenueForecast } from './revenueForecast';

/** Executive commercial streams: total Ticketing and GameDay net of Ticketing.
 * 2026/27 goals come from the management books (`corp`); null = unavailable.
 */
export function getExecutiveRevenue(
  seasons: string[], leagues: string[],
  ticketingRevenue: number, ticketingGames: number,
  gameDayRevenue: number, gameDayGames: number,
  corp: GameDayCorpGoals | null = null,
) {
  const stream = (current: number, played: number, plan: { target: number; games: number; goalUnavailable: boolean }) => {
    const hasData = played > 0;
    const projectedFinish = hasData ? current / played * plan.games : 0;
    const expected = plan.games > 0 ? plan.target * played / plan.games : 0;
    return {
      current, played, ...plan, hasData, projectedFinish,
      pacing: hasData && expected > 0 ? (current / expected - 1) * 100 : null,
      forecast: compareRevenueForecast(projectedFinish, plan.target, hasData && !plan.goalUnavailable),
    };
  };
  const ticketing = stream(ticketingRevenue, ticketingGames,
    getTicketingSeasonPlan(seasons, leagues, 'total', ticketingGames, corp?.ticketing ?? null));
  const gameDay = stream(gameDayRevenue, gameDayGames,
    getGameDaySeasonPlan(seasons, leagues, false, gameDayGames, corp));
  const combinedTarget = ticketing.target + gameDay.target;
  const combinedProjection = ticketing.projectedFinish + gameDay.projectedFinish;
  const goalUnavailable = ticketing.goalUnavailable || gameDay.goalUnavailable;
  return {
    ticketing, gameDay,
    combined: {
      target: combinedTarget,
      projectedFinish: combinedProjection,
      goalUnavailable,
      forecast: compareRevenueForecast(combinedProjection, combinedTarget, ticketing.hasData && gameDay.hasData && !goalUnavailable),
    },
  };
}
