/**
 * BOps memberships (BigQuery `ticketing_migration.membership_db`, one row per member):
 * summary, filters, sorting and CSV for the Membership CRM section of the BOps revenue page.
 */

export interface MembershipRow {
  membership_id: string; season: string; status: string;
  last_name: string; name: string; holder_type: string; gender: string;
  email: string; cell: string; phone: string; dob: string; pob: string; nationality: string; province: string; address: string;
  buyer_last_name: string; buyer_name: string; buyer_email: string; buyer_cell: string;
  group: string; zone: string; pv_zone: string; seat: string; package: string; price_type: string; sell: string;
  payment: string; channel: string; event: string; buy_date: string;
  pass_price_gross: number | null; pass_net: number | null;
  membership_gross: number | null; membership_net: number | null; membership_vat: number | null;
  source: string;
}

export const membershipCents = (v: number | null) => Math.round((v ?? 0) * 100);
const sum = (rows: MembershipRow[], pick: (r: MembershipRow) => number | null) => rows.reduce((s, r) => s + membershipCents(pick(r)), 0) / 100;

/** Whole years on `today` (YYYY-MM-DD) for a YYYY-MM-DD birth date; null when unknown. */
export function ageOn(dob: string, today: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob);
  if (!m) return null;
  const [ty, tm, td] = today.split('-').map(Number);
  let age = ty - Number(m[1]);
  if (tm < Number(m[2]) || (tm === Number(m[2]) && td < Number(m[3]))) age -= 1;
  return age >= 0 && age < 130 ? age : null;
}

export interface Breakdown { key: string; members: number; gross: number }

function breakdown(rows: MembershipRow[], pick: (r: MembershipRow) => string): Breakdown[] {
  const map = new Map<string, MembershipRow[]>();
  for (const r of rows) {
    const k = pick(r) || '—';
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(r);
  }
  return [...map].map(([key, list]) => ({ key, members: list.length, gross: sum(list, r => r.membership_gross) }))
    .sort((a, b) => b.members - a.members || a.key.localeCompare(b.key));
}

export interface MembershipSummary {
  members: number; paid: number; includedSponsorship: number;
  gross: number; net: number;
  byPackage: Breakdown[]; byZone: Breakdown[]; bySell: Breakdown[]; byHolder: Breakdown[];
}

export function membershipSummary(rows: MembershipRow[]): MembershipSummary {
  return {
    members: rows.length,
    paid: rows.filter(r => r.status === 'paid').length,
    includedSponsorship: rows.filter(r => r.status === 'included_sponsorship').length,
    gross: sum(rows, r => r.membership_gross),
    net: sum(rows, r => r.membership_net),
    byPackage: breakdown(rows, r => r.package),
    byZone: breakdown(rows, r => r.pv_zone),
    bySell: breakdown(rows, r => r.sell),
    byHolder: breakdown(rows, r => r.holder_type === 'person' ? 'Persons' : r.holder_type === 'company' ? 'Companies' : r.holder_type ? 'Unassigned' : '—'),
  };
}

export interface MembershipFilters { q: string; status: string; package: string; zone: string; sell: string; holder: string }
export const NO_FILTERS: MembershipFilters = { q: '', status: '', package: '', zone: '', sell: '', holder: '' };

const fold = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

/** Search by name, email, seat or group (every word must match); exact filters on the other fields. */
export function filterMemberships(rows: MembershipRow[], f: MembershipFilters): MembershipRow[] {
  const words = fold(f.q).split(/\s+/).filter(Boolean);
  return rows.filter(r => {
    if (f.status && r.status !== f.status) return false;
    if (f.package && r.package !== f.package) return false;
    if (f.zone && r.pv_zone !== f.zone) return false;
    if (f.sell && r.sell !== f.sell) return false;
    if (f.holder && r.holder_type !== f.holder) return false;
    if (!words.length) return true;
    const hay = fold([r.last_name, r.name, r.email, r.seat, r.group].join(' '));
    return words.every(w => hay.includes(w));
  });
}

export type SortKey = 'last_name' | 'name' | 'email' | 'cell' | 'age' | 'province' | 'pv_zone' | 'seat' | 'package' | 'sell' | 'pass_price_gross' | 'membership_gross' | 'buy_date';

export function sortMemberships(rows: MembershipRow[], key: SortKey, dir: 'asc' | 'desc', today: string): MembershipRow[] {
  const value = (r: MembershipRow): string | number | null =>
    key === 'age' ? ageOn(r.dob, today) : key === 'pass_price_gross' || key === 'membership_gross' ? r[key] : r[key] || null;
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = value(a); const vb = value(b);
    if (va === null && vb === null) return 0;
    if (va === null) return 1; // empty values always last
    if (vb === null) return -1;
    const c = typeof va === 'number' && typeof vb === 'number' ? va - vb : String(va).localeCompare(String(vb), 'it', { numeric: true });
    return c * sign;
  });
}

/** CSV cells: quoted, and formula-like text neutralised so spreadsheets never run it. */
const cell = (v: string | number | null) => {
  let s = v === null ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s) && typeof v === 'string') s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
};

export function membershipsCsv(rows: MembershipRow[], today: string): string {
  const cols: [string, (r: MembershipRow) => string | number | null][] = [
    ['membership_id', r => r.membership_id], ['season', r => r.season], ['status', r => r.status],
    ['last_name', r => r.last_name], ['name', r => r.name], ['holder_type', r => r.holder_type],
    ['email', r => r.email], ['cell', r => r.cell], ['age', r => ageOn(r.dob, today)], ['province', r => r.province],
    ['group', r => r.group], ['zone', r => r.zone], ['pv_zone', r => r.pv_zone], ['seat', r => r.seat],
    ['package', r => r.package], ['sell', r => r.sell], ['pass_price_gross', r => r.pass_price_gross],
    ['membership_gross', r => r.membership_gross], ['membership_net', r => r.membership_net], ['buy_date', r => r.buy_date],
  ];
  return [cols.map(([h]) => cell(h)).join(','), ...rows.map(r => cols.map(([, f]) => cell(f(r))).join(','))].join('\r\n');
}
