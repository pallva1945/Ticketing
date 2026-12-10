import type { CorpScreenRow } from './corpVerticals';

/**
 * Books summary for the cover of the monthly board report: each PV revenue area's goal and earned
 * for the chosen month and progressively (July → chosen month), only from closed months of the books.
 * The seven areas are the ones on the revenue home (EBP is not a PV revenue goal there).
 */

export const MONTHLY_AREAS: { vertical: string; label: string }[] = [
  { vertical: 'Ticketing', label: 'Ticketing' },
  { vertical: 'GameDay', label: 'GameDay' },
  { vertical: 'Sponsorship', label: 'Sponsorship' },
  { vertical: 'BOps', label: 'BOps' },
  { vertical: 'Venue Operations', label: 'Venue Ops' },
  { vertical: 'Merchandising', label: 'Merchandising' },
  { vertical: 'Varese Basketball', label: 'Varese Basketball' },
];

export interface AreaMonth {
  label: string;
  monthGoal: number; monthEarned: number | null;
  ytdGoal: number; ytdEarned: number;
  seasonGoal: number;
}

export interface BooksMonthSummary { month: string; areas: AreaMonth[]; total: AreaMonth; closed: boolean }

const cents = (v: number) => Math.round(v * 100);

export function booksMonthSummary(rows: CorpScreenRow[], month: string): BooksMonthSummary {
  const period = `${month}-01`;
  const closed = rows.some(r => r.period === period && r.closed_month);
  const areas = MONTHLY_AREAS.map(({ vertical, label }) => {
    const own = rows.filter(r => r.vertical === vertical);
    const at = own.find(r => r.period === period);
    const upTo = own.filter(r => r.period <= period && r.closed_month);
    return {
      label,
      monthGoal: at?.goal_revenue ?? 0,
      monthEarned: at?.closed_month ? at.earned_revenue ?? 0 : null,
      ytdGoal: upTo.reduce((s, r) => s + cents(r.goal_revenue), 0) / 100,
      ytdEarned: upTo.reduce((s, r) => s + cents(r.earned_revenue ?? 0), 0) / 100,
      seasonGoal: own.reduce((s, r) => s + cents(r.goal_revenue), 0) / 100,
    };
  });
  const add = (pick: (a: AreaMonth) => number | null) => areas.reduce((s, a) => s + cents(pick(a) ?? 0), 0) / 100;
  const total: AreaMonth = {
    label: 'Totale', monthGoal: add(a => a.monthGoal), monthEarned: closed ? add(a => a.monthEarned) : null,
    ytdGoal: add(a => a.ytdGoal), ytdEarned: add(a => a.ytdEarned), seasonGoal: add(a => a.seasonGoal),
  };
  return { month, areas, total, closed };
}
