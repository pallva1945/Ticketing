import { ITALIAN_PROVINCES, PROVINCE_BY_NAME, provinceNameKey } from './provinces';

/** Normalisation shared by the identity step, the server search and the page. */

/** Lower case, accents removed, spaces collapsed. */
export const foldText = (value: unknown): string => String(value ?? '')
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .toLowerCase().replace(/\s+/g, ' ').trim();

export const normalizeEmail = (value: unknown): string => {
  const e = String(value ?? '').trim().toLowerCase();
  return e.includes('@') ? e : '';
};

/** Digits only, Italian 0039/+39 prefix removed; '' when too short to be a number. */
export const normalizePhone = (value: unknown): string => {
  let d = String(value ?? '').replace(/[^\d]/g, '');
  if (d.startsWith('0039')) d = d.slice(4);
  else if (d.startsWith('39') && d.length >= 11) d = d.slice(2);
  return d.length >= 6 ? d : '';
};

/**
 * Birth date to ISO YYYY-MM-DD. Accepts dd/mm/yyyy (CRM_2526; two-digit years > 30 → 1900s),
 * yyyy-mm-dd (membership, XShop) and BigQuery {value} objects. '' when unreadable.
 */
export const normalizeDob = (value: unknown): string => {
  const raw = value && typeof value === 'object' && 'value' in (value as object) ? (value as { value: unknown }).value : value;
  const s = String(raw ?? '').trim();
  if (!s) return '';
  let y: number, m: number, d: number;
  const iso = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  const eu = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/.exec(s);
  if (iso) { y = +iso[1]; m = +iso[2]; d = +iso[3]; }
  else if (eu) {
    d = +eu[1]; m = +eu[2]; y = +eu[3];
    if (eu[3].length <= 2) y = y > 30 ? 1900 + y : 2000 + y;
  } else return '';
  if (m < 1 || m > 12 || d < 1 || d > 31 || y < 1900 || y > 2100) return '';
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCMonth() !== m - 1) return '';
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
};

/** Whole years on `today` (ISO) for an ISO birth date; null when unknown or implausible. */
export const ageFromIso = (dob: string, today: string): number | null => {
  const a = /^(\d{4})-(\d{2})-(\d{2})/.exec(dob), b = /^(\d{4})-(\d{2})-(\d{2})/.exec(today);
  if (!a || !b) return null;
  let age = +b[1] - +a[1];
  if (+b[2] < +a[2] || (+b[2] === +a[2] && +b[3] < +a[3])) age -= 1;
  return age >= 0 && age < 120 ? age : null;
};

/** '25-26', '2025/26', '25/26' → '25/26'. */
export const normalizeSeason = (value: unknown): string => {
  const m = String(value ?? '').match(/(?:20)?(\d{2})\s*[-/]\s*(?:20)?(\d{2})/);
  return m ? `${m[1]}/${m[2]}` : '';
};

/** Club season (July–June) of an ISO date in Rome time, e.g. '26/27'. */
export const seasonOfDate = (iso: string): string => {
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return '';
  const parts = new Intl.DateTimeFormat('en', { timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric' }).formatToParts(new Date(t));
  let year = Number(parts.find(p => p.type === 'year')?.value);
  if (Number(parts.find(p => p.type === 'month')?.value) < 7) year--;
  return `${String(year).slice(-2)}/${String(year + 1).slice(-2)}`;
};

const pad2 = (n: number) => String(n).padStart(2, '0');
/** ISO string for a calendar date and time, or '' when any part is out of range (31/02, month 14, 25:00…). */
const validIso = (y: number, m: number, d: number, h = 0, min = 0, sec = 0): string => {
  if (!(y >= 1900 && y <= 2100) || !(m >= 1 && m <= 12) || !(d >= 1 && d <= 31)) return '';
  if (!(h >= 0 && h <= 23) || !(min >= 0 && min <= 59) || !(sec >= 0 && sec <= 59)) return '';
  if (new Date(Date.UTC(y, m - 1, d)).getUTCMonth() !== m - 1) return '';
  return `${y}-${pad2(m)}-${pad2(d)}T${pad2(h)}:${pad2(min)}:${pad2(sec)}`;
};

/**
 * Date-time to ISO (local time as written). CRM_2526 writes dd/mm/yyyy hh.mm[.ss]; ISO and
 * BigQuery {value} objects are accepted too. Returns '' (no date) when the value cannot be read
 * as a real date in that order — e.g. 1/14/2026 (month first) is never turned into month 14.
 */
export const toIsoDateTime = (value: unknown): string => {
  const raw = value && typeof value === 'object' && 'value' in (value as object) ? (value as { value: unknown }).value : value;
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const eu = /^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})(?:[\sT]+(\d{1,2})[.:](\d{2})(?:[.:](\d{2}))?)?$/.exec(s);
  if (eu) {
    const y = eu[3].length === 2 ? 2000 + +eu[3] : +eu[3];
    return validIso(y, +eu[2], +eu[1], +(eu[4] ?? 0), +(eu[5] ?? 0), +(eu[6] ?? 0));
  }
  const iso = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  if (!iso) return '';
  return validIso(+iso[1], +iso[2], +iso[3], +(iso[4] ?? 0), +(iso[5] ?? 0), +(iso[6] ?? 0));
};

/** Values people type when they have nothing to say: they mean "unknown". */
const PLACEHOLDERS = new Set(['', '-', '--', '---', '.', '/', '?', '0', 'NA', 'N A', 'N/A', 'N.A.', 'N.A', 'ND', 'N.D.', 'N.D', 'N/D',
  'NULL', 'NONE', 'NIL', 'UNDEFINED', 'NAN', 'XX', 'X', 'NESSUNO', 'NESSUNA', 'SCONOSCIUTO', 'UNKNOWN']);
export const isPlaceholder = (value: unknown): boolean => PLACEHOLDERS.has(String(value ?? '').trim().toUpperCase());

/** Address context that can confirm Napoli: a 80xxx postcode or the word Napoli. */
export interface AddressContext { address?: unknown; postcode?: unknown; city?: unknown }
const supportsNapoli = (ctx: AddressContext = {}): boolean => {
  const text = [ctx.address, ctx.postcode, ctx.city].map(v => String(v ?? '')).join(' ');
  return /\b8\d{4}\b/.test(text) || /\bnapoli\b/i.test(text) || /\(\s*na\s*\)/i.test(text);
};

/**
 * Province as an upper-case Italian code ('VA'), or '' (unknown). Full names map to codes;
 * placeholders are unknown; 'NA' is Napoli only when the address or postcode supports it,
 * otherwise it is the usual "not available". Anything else that is not a province is unknown.
 */
export const normalizeProvince = (value: unknown, ctx?: AddressContext): string => {
  const raw = String(value ?? '').trim();
  const code = raw.toUpperCase().replace(/[().]/g, '').trim();
  if (code === 'NA') return supportsNapoli(ctx) ? 'NA' : '';
  if (isPlaceholder(raw)) return '';
  if (code.length === 2 && ITALIAN_PROVINCES[code]) return code;
  return PROVINCE_BY_NAME.get(provinceNameKey(raw)) ?? '';
};

/** City name, or '' (unknown) for placeholders; 'NA' becomes Napoli only when the postcode or address supports it. */
export const normalizeCity = (value: unknown, ctx?: AddressContext): string => {
  const raw = String(value ?? '').trim();
  if (raw.toUpperCase().replace(/[().]/g, '') === 'NA') return supportsNapoli({ ...ctx, city: '' }) ? 'Napoli' : '';
  if (isPlaceholder(raw) || /^\d+$/.test(raw)) return '';
  return raw;
};

export const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, p, c) => p + c.toUpperCase());
