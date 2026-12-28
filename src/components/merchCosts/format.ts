export const box = 'rounded-xl border border-gray-200 bg-white dark:bg-gray-900 dark:border-gray-800';
export const table =
  'w-full text-xs text-right whitespace-nowrap tabular-nums [&_td]:px-3 [&_td]:py-2.5 [&_th]:p-3 [&_th]:font-medium [&_th]:text-gray-500 [&_tr]:border-b [&_tr]:border-gray-100 dark:[&_tr]:border-gray-800';
export const head = 'sticky top-0 bg-gray-50 dark:bg-gray-800 z-10';
export function labels(it: boolean) {
  const fmt = new Intl.NumberFormat(it ? 'it-IT' : 'en-IE', { style: 'currency', currency: 'EUR' });
  const percent = new Intl.NumberFormat(it ? 'it-IT' : 'en-IE', { style: 'percent', maximumFractionDigits: 2 });
  return {
    l: (en: string, italian: string) => (it ? italian : en),
    eur: (cents: number | null) => (cents == null ? '—' : fmt.format(cents / 100)),
    pct: (ratio: number | null) => (ratio == null ? '—' : percent.format(ratio)),
  };
}
export const tone = (rate: number | null) =>
  rate == null
    ? ''
    : rate < 0.2
      ? 'text-red-600 dark:text-red-400'
      : rate >= 0.4
        ? 'text-emerald-700 dark:text-emerald-400'
        : '';
