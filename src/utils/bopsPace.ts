import type { CorpScreenRow, CorpVerticalSummary } from './corpVerticals';

/**
 * BOps pace from the management books (`/api/corp/verticals`, vertical 'BOps'):
 * only closed months count, and the goal to date covers exactly those months.
 */
export interface BopsPace {
  earnedToDate: number; goalToDate: number;
  diff: number; // earned − goal to date (negative = behind budget)
  pctOfGoal: number | null; // earned ÷ goal to date
  seasonGoal: number; pctOfSeason: number | null; paceOfSeason: number | null; // goal to date ÷ season goal
  ahead: boolean; // at or above the goal to date: green; below: red
  months: { period: string; goal: number; earned: number; ahead: boolean }[];
}

const cents = (v: number) => Math.round(v * 100);

export function bopsPace(summary: CorpVerticalSummary | null, rows: readonly CorpScreenRow[]): BopsPace | null {
  if (!summary) return null;
  const months = rows
    .filter(r => r.vertical === 'BOps' && r.closed_month && (r.goal_revenue || r.earned_revenue))
    .sort((a, b) => a.period.localeCompare(b.period))
    .map(r => ({ period: r.period, goal: r.goal_revenue, earned: r.earned_revenue ?? 0, ahead: cents(r.earned_revenue ?? 0) >= cents(r.goal_revenue) }));
  const diff = (cents(summary.earned_to_date) - cents(summary.goal_to_date)) / 100;
  return {
    earnedToDate: summary.earned_to_date, goalToDate: summary.goal_to_date, diff,
    pctOfGoal: summary.goal_to_date > 0 ? summary.earned_to_date / summary.goal_to_date : null,
    seasonGoal: summary.goal_full_year,
    pctOfSeason: summary.goal_full_year > 0 ? summary.earned_to_date / summary.goal_full_year : null,
    paceOfSeason: summary.goal_full_year > 0 ? summary.goal_to_date / summary.goal_full_year : null,
    ahead: diff >= 0,
    months,
  };
}
