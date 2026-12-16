/**
 * Corporate screen numbers from the management books
 * (BigQuery `finance.corp_screen_monthly`). Goals and "earned (books)" for
 * season 2026/27 come only from here; older seasons keep their constants.
 */

export const CORP_VERTICALS = [
  'Ticketing', 'GameDay', 'Sponsorship', 'BOps', 'Venue Operations', 'Merchandising', 'EBP', 'Varese Basketball',
] as const;
export type CorpVerticalName = typeof CORP_VERTICALS[number];

export interface CorpScreenRow {
  vertical: string; period: string; closed_month: boolean; goal_revenue: number;
  earned_revenue: number | null; cost: number | null; home_games_played: number | null; earned_source: string | null;
}

export interface CorpVerticalSummary {
  vertical: string;
  goal_full_year: number;
  goal_to_date: number;
  earned_to_date: number;
  closed_months: number;
  last_closed_period: string | null;
  /** Home games played in the closed months (sum of home_games_played). */
  home_games_to_date: number;
}

const cents = (value: number) => Math.round(value * 100);

/** One month of one competition phase (`finance.corp_gameday_phase_goals`); goal = Ticketing + GameDay. */
export interface CorpPhaseGoalRow {
  period: string; phase: string; ord: number; home_games: number; weight: number; contingent: boolean; goal: number;
}

/** Per phase: total home games and combined Ticketing + GameDay goal over its months. */
export interface CorpPhaseSummary {
  phase: string; ord: number; home_games: number; goal: number; contingent: boolean;
  first_period: string; last_period: string;
}

/** Share of each combined phase goal shown on each page (Ticketing 51.064%, GameDay 48.936%). */
export const PHASE_GOAL_SHARE = { ticketing: 0.51064, gameday: 0.48936 } as const;

/**
 * A phase counts as in play when the books say it is not contingent, or as soon as
 * any of its months has closed (reaching a phase makes it part of the target).
 */
export function phaseInPlay(phase: CorpPhaseSummary, closedPeriods: readonly string[]): boolean {
  return !phase.contingent || closedPeriods.some(p => p >= phase.first_period && p <= phase.last_period);
}

/**
 * Goal of the phases in play and of the qualification phases not yet reached, at a
 * page's share of the combined Ticketing + GameDay phase goal. Null when the phases
 * could not be read (no split is invented).
 */
export function phaseTargets(phases: CorpPhaseSummary[] | null | undefined, closedPeriods: readonly string[], share: number) {
  if (!phases?.length) return null;
  let inPlay = 0;
  let ifQualify = 0;
  for (const phase of phases) {
    if (phaseInPlay(phase, closedPeriods)) inPlay += cents(phase.goal * share);
    else ifQualify += cents(phase.goal * share);
  }
  return { inPlay: inPlay / 100, ifQualify: ifQualify / 100 };
}

/**
 * One rule for every vertical and for the total (2026/27, books):
 *   pace = earned to date ÷ goal to date − 1 (closed months only)
 *   projection = in-play target × (1 + pace)
 *   forecast vs target = projection ÷ in-play target − 1 (same sign as the pace)
 * Null before the first closed month (nothing to pace against).
 */
export function inPlayForecast(earnedToDate: number, goalToDate: number, inPlayTarget: number) {
  if (!(goalToDate > 0) || !(inPlayTarget > 0) || !Number.isFinite(earnedToDate)) return null;
  const pace = earnedToDate / goalToDate - 1;
  const projection = Math.round(inPlayTarget * (1 + pace) * 100) / 100;
  return { pacePct: pace * 100, projection, inPlayTarget };
}

/**
 * Arena merchandise (GameDay component): season goal, and goal/earned to date over the books' closed
 * months — the same cut-off as every vertical (`closedPeriods`; the component's own flag when not given).
 */
export function summariseArenaMerchandise(rows: { period?: string; closed_month: boolean; goal_revenue?: number; earned_revenue: number | null }[], closedPeriods?: readonly string[]) {
  const closed = (row: typeof rows[number]) => (closedPeriods && row.period ? closedPeriods.includes(row.period) : row.closed_month);
  const sum = (list: typeof rows, value: (row: typeof rows[number]) => number) => list.reduce((total, row) => total + cents(value(row)), 0) / 100;
  const closedRows = rows.filter(closed);
  return {
    goal_full_year: sum(rows, row => row.goal_revenue ?? 0),
    goal_to_date: sum(closedRows, row => row.goal_revenue ?? 0),
    earned_to_date: sum(closedRows, row => row.earned_revenue ?? 0),
    counted_in: 'GameDay' as const,
  };
}

export function summarisePhaseGoals(rows: CorpPhaseGoalRow[]): CorpPhaseSummary[] {
  const phases = new Map<string, CorpPhaseSummary>();
  for (const row of rows) {
    const p = phases.get(row.phase);
    if (!p) {
      phases.set(row.phase, { phase: row.phase, ord: row.ord, home_games: row.home_games, goal: cents(row.goal) / 100,
        contingent: row.contingent, first_period: row.period, last_period: row.period });
      continue;
    }
    p.home_games += row.home_games;
    p.goal = (cents(p.goal) + cents(row.goal)) / 100;
    p.contingent = p.contingent || row.contingent;
    if (row.period < p.first_period) p.first_period = row.period;
    if (row.period > p.last_period) p.last_period = row.period;
  }
  return [...phases.values()].sort((a, b) => a.ord - b.ord);
}

export interface CorpVerticalsPayload {
  success: true;
  source: 'bigquery-finance';
  rows: CorpScreenRow[];
  /** Ticketing + GameDay goal by competition phase; null when the phase table could not be read. */
  phases: CorpPhaseSummary[] | null;
  /**
   * Arena merchandise sold on game days, closed months only. Already inside GameDay's
   * earned_to_date: information only, never added to Merchandising or any total.
   */
  otherMerchandise?: import('./merchBooks').MerchBookLine[] | null;
  otherMerchandiseByMonth?: Record<string, number> | null;
  arenaMerchandiseByMonth?: Record<string, number | null> | null;
  arenaMerchandise: { goal_full_year: number; goal_to_date: number; earned_to_date: number; counted_in: 'GameDay' } | null;
  verticals: Record<string, CorpVerticalSummary>;
  /** Last closed month across the season (YYYY-MM-01), or null before the first close. */
  closedThrough: string | null;
  /** Closed periods (YYYY-MM-01), ascending. */
  closedPeriods: string[];
  updatedAt: string;
}

export function summariseCorpRows(rows: CorpScreenRow[]): Pick<CorpVerticalsPayload, 'verticals' | 'closedThrough' | 'closedPeriods'> {
  const verticals: Record<string, CorpVerticalSummary> = {};
  const closed = new Set<string>();
  for (const row of rows) {
    const v = verticals[row.vertical] ??= {
      vertical: row.vertical, goal_full_year: 0, goal_to_date: 0, earned_to_date: 0, closed_months: 0, last_closed_period: null, home_games_to_date: 0,
    };
    // Sum in cents so the totals match the books to the comma.
    v.goal_full_year = (cents(v.goal_full_year) + cents(row.goal_revenue)) / 100;
    if (row.closed_month) {
      closed.add(row.period);
      v.goal_to_date = (cents(v.goal_to_date) + cents(row.goal_revenue)) / 100;
      v.earned_to_date = (cents(v.earned_to_date) + cents(row.earned_revenue ?? 0)) / 100;
      v.closed_months += 1;
      v.home_games_to_date += Number(row.home_games_played) || 0;
      if (!v.last_closed_period || row.period > v.last_closed_period) v.last_closed_period = row.period;
    }
  }
  const closedPeriods = [...closed].sort();
  return { verticals, closedPeriods, closedThrough: closedPeriods[closedPeriods.length - 1] ?? null };
}

/** Status shared by every 2026/27 screen: goals are either from the books or unavailable. */
export type CorpVerticalsState =
  | { status: 'loading' }
  | { status: 'ok'; data: CorpVerticalsPayload }
  | { status: 'error'; message: string };

export function corpVertical(state: CorpVerticalsState | undefined, name: CorpVerticalName): CorpVerticalSummary | null {
  return state?.status === 'ok' ? state.data.verticals[name] ?? null : null;
}

/** Goals passed into target helpers: null means "the books could not be read". */
export interface CorpGoals {
  ticketing: number | null;
  gameDay: number | null;
  sponsorship: number | null;
}

export function corpGoalsFrom(state: CorpVerticalsState | undefined): CorpGoals {
  return {
    ticketing: corpVertical(state, 'Ticketing')?.goal_full_year ?? null,
    gameDay: corpVertical(state, 'GameDay')?.goal_full_year ?? null,
    sponsorship: corpVertical(state, 'Sponsorship')?.goal_full_year ?? null,
  };
}

export function isSeason2627(season: string | undefined | null): boolean {
  const normalized = String(season ?? '').trim().replace(/\//g, '-');
  return ['26-27', '2026-2027', '2026-27'].includes(normalized);
}

/** "Nov 2026" style label for a YYYY-MM-01 period. */
export function formatClosedMonth(period: string | null, language = 'en'): string {
  if (!period) return '—';
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'it' ? 'it-IT' : 'en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Month key (YYYY-MM-01) for a fixture or order date, using the club's timezone for ISO timestamps. */
export function periodOf(date: string): string | null {
  const text = String(date || '').trim();
  const italian = text.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:$|[ T])/);
  if (italian) {
    const year = Number(italian[3]) + (italian[3].length === 2 ? 2000 : 0);
    return `${year}-${String(Number(italian[2])).padStart(2, '0')}-01`;
  }
  if (/T\d{2}:\d{2}/.test(text)) {
    const d = new Date(text);
    if (!Number.isFinite(d.getTime())) return null;
    const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).formatToParts(d);
    return `${parts.find(p => p.type === 'year')?.value}-${parts.find(p => p.type === 'month')?.value}-01`;
  }
  const iso = text.match(/^(\d{4})-(\d{2})-\d{2}/);
  return iso ? `${iso[1]}-${iso[2]}-01` : null;
}

/** Page totals within this many euros of the books count as a match (source rounding). */
export const BOOKS_MATCH_TOLERANCE = 5;

/** Books vs page comparison: green tick when less than €5 apart, amber marker otherwise. */
export function compareWithBooks(books: number, page: number | null) {
  if (page === null || !Number.isFinite(page)) return { matches: false, difference: null as number | null };
  const difference = Math.round((page - books) * 100) / 100;
  return { matches: Math.abs(difference) < BOOKS_MATCH_TOLERANCE, difference };
}

/** "€ 1.234,56" — exact euros with Italian separators (grouping from four digits). */
export function formatBooksEuro(value: number): string {
  const sign = value < 0 ? '-' : '';
  const [whole, decimals] = Math.abs(value).toFixed(2).split('.');
  return `${sign}€ ${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimals}`;
}

/**
 * The books' cut-off: every prorated goal and every actual compared with it
 * covers exactly these closed months (never the open month or later).
 */
export interface ClosedCutoff {
  periods: string[];
  closedThrough: string;
  /** Last calendar day of the last closed month (YYYY-MM-DD). */
  lastDay: string;
}

export function closedCutoffFrom(state: CorpVerticalsState | undefined): ClosedCutoff | null {
  if (state?.status !== 'ok' || !state.data.closedThrough) return null;
  const [year, month] = state.data.closedThrough.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  return { periods: state.data.closedPeriods, closedThrough: state.data.closedThrough, lastDay };
}

/** True when a game or sale is dated inside the closed months. */
export function withinClosed(date: string, cutoff: ClosedCutoff): boolean {
  const period = periodOf(date);
  return !!period && cutoff.periods.includes(period);
}

/** Keeps only items dated inside the closed months (no open-month games or sales). */
export function filterToClosed<T>(items: readonly T[], dateOf: (item: T) => string, cutoff: ClosedCutoff | null): T[] {
  return cutoff ? items.filter(item => withinClosed(dateOf(item), cutoff)) : [...items];
}

/** "November 2026" for the small "through …" captions. */
export function formatCutoffMonth(period: string | null, language = 'en'): string {
  if (!period) return '—';
  const [year, month] = period.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'it' ? 'it-IT' : 'en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, 1)));
}

/** Name of the first open month after the cut-off ("December"), for "live, includes …" labels. */
export function openMonthName(cutoff: ClosedCutoff | null, language = 'en'): string {
  if (!cutoff) return '';
  const [year, month] = cutoff.closedThrough.split('-').map(Number);
  return new Intl.DateTimeFormat(language === 'it' ? 'it-IT' : 'en-GB', { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month, 1)));
}
