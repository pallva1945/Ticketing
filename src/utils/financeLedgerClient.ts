export type VerticalRevenueData = Record<'gameday' | 'sponsorship' | 'merchandising' | 'ebp', number>;

/** Ledger-backed financial reads never use a local or Sheet fallback. */
export async function readFinanceLedger(path: string) {
  const response = await fetch(path);
  const result = await response.json();
  if (!response.ok || !result.success) throw new Error(result.message || 'Finance ledger data is unavailable.');
  return result;
}

export function financePeriodLabel(periods: string[]): string {
  if (!periods.length) return 'No published months';
  const format = (period: string) => new Date(`${period}T00:00:00Z`).toLocaleDateString('en-GB', {
    month: 'short', year: 'numeric', timeZone: 'UTC',
  });
  return `${format(periods[0])} – ${format(periods[periods.length - 1])}`;
}
