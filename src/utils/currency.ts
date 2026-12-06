// Italian Intl defaults can suppress grouping for four-digit amounts. Group explicitly
// with a locale that groups from 1,000, then use Italian dots; values remain unchanged.
const wholeEuros = new Intl.NumberFormat('en-US', { useGrouping: true, maximumFractionDigits: 0 });

export function formatEuro(value: number, options: { absolute?: boolean; accounting?: boolean } = {}): string {
  const magnitude = wholeEuros.format(Math.abs(value)).replace(/,/g, '.');
  if (value < 0 && !options.absolute) return options.accounting ? `(€${magnitude})` : `€-${magnitude}`;
  return `€${magnitude}`;
}
