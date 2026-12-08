import { SEASON_TARGET_SPONSORSHIP } from '../constants';

/**
 * Sponsorship + CSR only: excludes corporate tickets, GameDay and VB.
 * 2026/27 uses only the books' goal_full_year; null means the goal is unavailable.
 */
export function getSponsorshipSeasonTarget(season: string, corpGoal: number | null = null): number | null {
  const normalized = season.trim().replace(/\//g, '-');
  if (!['26-27', '2026-2027', '2026-27'].includes(normalized)) return SEASON_TARGET_SPONSORSHIP;
  return corpGoal !== null && Number.isFinite(corpGoal) ? corpGoal : null;
}
