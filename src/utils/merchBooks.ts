export interface MerchBookLine {
  period: string;
  detail: string;
  amount: number;
  estimate: boolean;
}

const cents = (amount: number) => Math.round(amount * 100);

/** No inferred residual: missing data disables the comparison, a successful empty read means zero. */
export function merchBooksRevenue(store: number | null, other: readonly number[] | null | undefined) {
  if (!other) return { other: null, total: null };
  const sum = other.reduce((n, amount) => n + cents(amount), 0);
  return { other: sum / 100, total: store == null ? null : (cents(store) + sum) / 100 };
}

export function merchByPeriod(periods: string[], lines: MerchBookLine[]) {
  return Object.fromEntries(periods.map(period => [period,
    merchBooksRevenue(null, lines.filter(line => line.period === period).map(line => line.amount)).other!]));
}
