/** Ledger entries behind a P&L cell (`/api/finance/pl-detail`): types and pure helpers. */

export interface PlDetailRow {
  period: string; reportLine: string; entryType: string | null; bookedDate: string | null; company: string | null;
  description: string | null; sourceText: string | null; documentRef: string | null; accountCode: string | null; accountName: string | null;
  businessUnit: string | null; category: string | null; subcategory: string | null; accrualRule: string | null; ruleSource: string | null;
  amountBooked: number | null; amount: number; movementKey: string | null;
}
export interface PlDetailResponse {
  updatedAt: string; line: string; month: string; section?: string;
  total: number; count: number; truncated?: boolean; rows: PlDetailRow[];
}

/** What a clicked cell asks for; also the deep link `#finance?detail=…&month=…[&section=…]`. */
export interface PlDetailTarget { line: string; month: string; section?: string; }
export const PL_TOKENS = { section: '__section__', revenue: '__all_revenue__', ebitda: '__ebitda__', all: '__all__' } as const;

export function parseDetailHash(hash: string): PlDetailTarget | null {
  const p = new URLSearchParams(hash.replace(/^#?finance\??/, ''));
  const line = p.get('detail'); const month = p.get('month');
  if (!line || !month || !/^(\d{4}-\d{2}|ytd)$/.test(month)) return null;
  const section = p.get('section') || undefined;
  return section ? { line, month, section } : { line, month };
}
export function detailHash(t: PlDetailTarget): string {
  const p = new URLSearchParams({ detail: t.line, month: t.month });
  if (t.section) p.set('section', t.section);
  return `#finance?${p.toString()}`;
}
export const detailQuery = (t: PlDetailTarget) => {
  const p = new URLSearchParams({ line: t.line, month: t.month });
  if (t.section) p.set('section', t.section);
  return `/pl-detail?${p.toString()}`;
};
/** Several months or several lines: the drawer adds Month/Line columns and grouping. */
export const isMulti = (t: PlDetailTarget) => t.month === 'ytd' || t.line.startsWith('__');

/** €1.234,56, negatives in accounting parentheses. */
export function euro2(v: number): string {
  const [int, dec] = Math.abs(v).toFixed(2).split('.');
  const s = `€${int.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${dec}`;
  return v < 0 && Math.abs(v) >= 0.005 ? `(${s})` : s;
}

const norm = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
/** Every word must appear in description, source text, document or account (accent-insensitive). */
export function filterRows(rows: PlDetailRow[], query: string): PlDetailRow[] {
  const words = norm(query).split(/\s+/).filter(Boolean);
  if (!words.length) return rows;
  return rows.filter(r => {
    const hay = norm([r.description, r.sourceText, r.documentRef, r.accountCode, r.accountName].filter(Boolean).join(' '));
    return words.every(w => hay.includes(w));
  });
}

export type SortKey = 'date' | 'month' | 'line' | 'description' | 'type' | 'company' | 'unit' | 'rule' | 'amount';
const dateOf = (r: PlDetailRow) => r.bookedDate ?? r.period;
const keyOf: Record<SortKey, (r: PlDetailRow) => string | number> = {
  date: dateOf, month: r => r.period, line: r => r.reportLine, description: r => r.description ?? '', type: r => r.entryType ?? '',
  company: r => r.company ?? '', unit: r => r.businessUnit ?? '', rule: r => r.accrualRule ?? '', amount: r => Math.abs(r.amount),
};
export function sortRows(rows: PlDetailRow[], key: SortKey, dir: 'asc' | 'desc'): PlDetailRow[] {
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = keyOf[key](a); const vb = keyOf[key](b);
    const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'it', { numeric: true });
    return c * sign;
  });
}

export type Grouping = 'month' | 'line' | 'flat';
export interface Group { key: string; total: number; count: number; rows: PlDetailRow[]; }
/** Groups keep the current sort inside; groups are ordered by month, or by line total size. */
export function groupRows(rows: PlDetailRow[], by: Grouping): Group[] {
  if (by === 'flat') return [{ key: '', total: rows.reduce((s, r) => s + r.amount, 0), count: rows.length, rows }];
  const map = new Map<string, Group>();
  for (const r of rows) {
    const key = by === 'month' ? r.period.slice(0, 7) : r.reportLine;
    let g = map.get(key);
    if (!g) map.set(key, g = { key, total: 0, count: 0, rows: [] });
    g.total += r.amount; g.count += 1; g.rows.push(r);
  }
  const groups = [...map.values()];
  return by === 'month' ? groups.sort((a, b) => a.key.localeCompare(b.key)) : groups.sort((a, b) => Math.abs(b.total) - Math.abs(a.total) || a.key.localeCompare(b.key));
}

/** CSV cells: quoted, and formula-like text neutralised so spreadsheets never run it. */
const cell = (v: string | number | null) => {
  let s = v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};
export function detailCsv(rows: PlDetailRow[], lineLabel: (l: string) => string): string {
  const cols: [string, (r: PlDetailRow) => string | number | null][] = [
    ['Date', r => dateOf(r)], ['Month', r => r.period.slice(0, 7)], ['Line', r => lineLabel(r.reportLine)],
    ['Description', r => r.description], ['Source text', r => r.sourceText], ['Document', r => r.documentRef],
    ['Type', r => r.entryType], ['Company', r => r.company], ['Unit', r => r.businessUnit], ['Rule', r => r.accrualRule],
    ['Account', r => [r.accountCode, r.accountName].filter(Boolean).join(' ') || null], ['Amount', r => Math.round(r.amount * 100) / 100],
  ];
  return [cols.map(([h]) => cell(h)).join(','), ...rows.map(r => cols.map(([, f]) => cell(f(r))).join(','))].join('\r\n');
}
