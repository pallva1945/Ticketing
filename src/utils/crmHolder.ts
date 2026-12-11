/**
 * Buyer vs ticket holder (CRM_2526).
 * The plain columns (last_name, name, email, dob, province, cell, address) are the BUYER (who paid);
 * the user_* columns are the TICKET HOLDER (named on the ticket, who attends). Older rows have no
 * holder data (NULL), so every use falls back and never fails on empty values.
 * Shared by the server stats (server/index.ts) and the CRM page so both give the same numbers.
 */

/** Same discount rule the Fake 18 widget has always used. */
export const isUnder18Discount = (discountType: string | null | undefined): boolean => {
  const d = String(discountType || '').toLowerCase();
  return d.includes('18') || d.includes('under') || d.includes('ridotto') || d.includes('minor');
};

/** DD/MM/YYYY (two-digit years: > 30 → 1900s), the same logic used for the buyer's dob. */
export const parseCRMDob = (value: string | null | undefined): Date | null => {
  const s = String(value || '').trim();
  if (!s || !s.includes('/')) return null;
  const parts = s.split(' ')[0].split('/').map(Number);
  if (parts.length < 3 || parts.some(isNaN)) return null;
  const [d, m, y] = parts;
  const fullYear = y < 100 ? (y > 30 ? 1900 + y : 2000 + y) : y;
  const date = new Date(fullYear, m - 1, d);
  return isNaN(date.getTime()) ? null : date;
};

export const ageOnDate = (dob: Date, ref: Date): number => {
  let age = ref.getFullYear() - dob.getFullYear();
  const monthDiff = ref.getMonth() - dob.getMonth();
  if (monthDiff < 0 || (monthDiff === 0 && ref.getDate() < dob.getDate())) age--;
  return age;
};

const clean = (v: unknown): string => (v === null || v === undefined ? '' : String(v).trim());

/** A row "has holder data" when the holder's last name or first name is filled. */
export const hasHolderData = (holderLastName: unknown, holderFirstName: unknown): boolean =>
  clean(holderLastName) !== '' || clean(holderFirstName) !== '';

export type Under18Check = 'fake' | 'valid' | 'unverifiable';

/**
 * Under 18 ticket check on the TICKET HOLDER, never the buyer.
 * - null: not an Under 18 ticket.
 * - 'fake': holder data present and the holder is 18 or older on the game date.
 * - 'unverifiable': no holder data, or the holder's birth date / game date cannot be read.
 * - 'valid': holder under 18 on the game date.
 */
export const checkUnder18 = (input: {
  discountType: string | null | undefined;
  holderLastName: unknown;
  holderFirstName: unknown;
  holderDob: string | null | undefined;
  gameDate: Date | null;
}): { status: Under18Check; holderAge: number | null } | null => {
  if (!isUnder18Discount(input.discountType)) return null;
  if (!hasHolderData(input.holderLastName, input.holderFirstName)) return { status: 'unverifiable', holderAge: null };
  const dob = parseCRMDob(input.holderDob);
  if (!dob || !input.gameDate || isNaN(input.gameDate.getTime())) return { status: 'unverifiable', holderAge: null };
  const holderAge = ageOnDate(dob, input.gameDate);
  return { status: holderAge >= 18 ? 'fake' : 'valid', holderAge };
};

/** Person key for a ticket holder, same shape as the buyer customer key. */
export const holderKey = (last: unknown, first: unknown, dob: unknown, email: unknown): string => {
  const l = clean(last).toLowerCase();
  const f = clean(first).toLowerCase();
  const d = clean(dob);
  const e = clean(email).toLowerCase();
  if (l && f && d) return `${l}|${f}|${d}`;
  if (l && f && e) return `${l}|${f}|${e}`;
  if (e) return `email:${e}`;
  return `name:${[f, l].filter(Boolean).join(' ')}`;
};

/** M / F / Unknown. */
export const normalizeGender = (v: unknown): 'M' | 'F' | 'Unknown' => {
  const g = clean(v).toUpperCase();
  return g === 'M' ? 'M' : g === 'F' ? 'F' : 'Unknown';
};

/** True when 0/1/'1'/'true'/true says yes. */
export const isFlagSet = (v: unknown): boolean => {
  const s = clean(v).toLowerCase();
  return s === '1' || s === 'true' || s === 'yes';
};
