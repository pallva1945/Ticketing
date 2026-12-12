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

/** 'dd/mm/yyyy hh.mm[.ss]' or ISO → ISO string ('' when unreadable). Times are kept as written (local). */
export const toIsoDateTime = (value: unknown): string => {
  const raw = value && typeof value === 'object' && 'value' in (value as object) ? (value as { value: unknown }).value : value;
  const s = String(raw ?? '').trim();
  if (!s) return '';
  const eu = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})(?:\s+(\d{1,2})[.:](\d{2}))?/.exec(s);
  if (eu) {
    let y = +eu[3];
    if (eu[3].length <= 2) y += 2000;
    const pad = (n: number) => String(n).padStart(2, '0');
    return `${y}-${pad(+eu[2])}-${pad(+eu[1])}T${pad(+(eu[4] ?? 0))}:${pad(+(eu[5] ?? 0))}:00`;
  }
  const iso = /^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}:\d{2}(?::\d{2})?))?/.exec(s);
  if (!iso) return '';
  return iso[2] ? `${iso[1]}T${iso[2].length === 5 ? `${iso[2]}:00` : iso[2]}` : `${iso[1]}T00:00:00`;
};

export const titleCase = (s: string) => s.toLowerCase().replace(/(^|[\s'’-])(\p{L})/gu, (_, p, c) => p + c.toUpperCase());
