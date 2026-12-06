const amountFormat = new Intl.NumberFormat('en-US', { useGrouping: true, minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Italian accounting format: € 1.234,56 and negatives in parentheses. */
export function formatAmount(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  // en-US gives 1,234.56; swap separators to Italian 1.234,56 (grouping always from 1.000).
  const body = amountFormat.format(Math.abs(value)).replace(/,/g, '\u0000').replace('.', ',').replace(/\u0000/g, '.');
  return value < 0 ? `(€ ${body})` : `€ ${body}`;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTHS_LONG = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/** "2026-10" → "Oct 2026"; "2026-06 (apertura)" → "Opening". */
export function formatMonth(month: string | null | undefined, long = false): string {
  if (!month) return '—';
  if (/apertura/i.test(month)) return long ? 'Opening balances' : 'Opening';
  const m = /^(\d{4})-(\d{2})/.exec(month);
  if (!m) return month;
  const name = (long ? MONTHS_LONG : MONTHS)[Number(m[2]) - 1];
  return long ? name : `${name} ${m[1].slice(2)}`;
}

/** "2026-10-14" → "14/10/2026". */
export function formatDate(date: string | null | undefined): string {
  if (!date) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(date);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : date;
}

export function formatDateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleString('it-IT', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' });
}

export function periodSpan(first: string | null, last: string | null): string {
  if (!first) return '—';
  const months = first && last
    ? (Number(last.slice(0, 4)) - Number(first.slice(0, 4))) * 12 + Number(last.slice(5, 7)) - Number(first.slice(5, 7)) + 1
    : 1;
  const a = formatMonth(first.slice(0, 7));
  const b = last ? formatMonth(last.slice(0, 7)) : a;
  return months <= 1 ? a : `${a} → ${b} · ${months} mo`;
}

/** Signed amount shown in the table: booked amount, else the ledger amount for ledger-only rows. */
export function displayAmount(row: { amount_booked: number | null; ledger_amount: number | null; debit: number | null; credit: number | null }): number | null {
  if (row.amount_booked !== null && row.amount_booked !== undefined) return row.amount_booked;
  if (row.ledger_amount !== null && row.ledger_amount !== undefined) return row.ledger_amount;
  if (row.debit || row.credit) return (row.debit ?? 0) - (row.credit ?? 0);
  return null;
}
