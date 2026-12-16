import { companyKey } from './sponsorship';
import type { CRMContact, CRMSourceData, CRMTransaction } from '../types';
import { foldText, normalizeCity, normalizeDob, normalizeEmail, normalizePhone, normalizeProvince, normalizeSeason, seasonOfDate, toIsoDateTime } from '../normalize';
import { hasHolderData, normalizeGender } from '../../utils/crmHolder';

/**
 * Ticketing (BigQuery CRM_2526, full rows from the server CRM loader).
 * Revenue is exactly the CRM page's rule (computeCRMStats): abbonamento/pack events use
 * abb_mp_price_gm when > 0, otherwise price; × quantity (default 1, negatives are returns).
 * Plain columns = BUYER (gets the spend), user_* = TICKET HOLDER (gets "tickets used").
 */

/** Same parser as server/index.ts parseNumber (European and American formats). */
export const crmNumber = (val: unknown): number => {
  if (val === null || val === undefined) return 0;
  if (typeof val === 'number') return val;
  const str = String(val).replace(/[€\s]/g, '');
  if (!str) return 0;
  const lastComma = str.lastIndexOf(','), lastDot = str.lastIndexOf('.');
  let clean = str;
  if (lastComma > lastDot) clean = str.replace(/\./g, '').replace(',', '.');
  else if (lastDot > lastComma) clean = str.replace(/,/g, '');
  const num = parseFloat(clean);
  return isNaN(num) ? 0 : num;
};

export const ticketRowQuantity = (row: any): number => Number(row.quantity ?? row.Quantity ?? row.QUANTITY ?? 1) || 1;

export const ticketRowRevenue = (row: any): number => {
  const eventLower = String(row.event || '').toLowerCase();
  const isSeasonOrPack = eventLower.includes('abbonamento') || eventLower.includes('pack');
  const perGame = crmNumber(row.abb_mp_price_gm);
  const price = isSeasonOrPack && perGame > 0 ? perGame : crmNumber(row.price);
  return price * ticketRowQuantity(row);
};

const str = (v: unknown) => (v === null || v === undefined ? '' : String(v).trim());
const gender = (v: unknown): 'M' | 'F' | '' => { const g = normalizeGender(v); return g === 'Unknown' ? '' : g; };

export function buildTicketingSource(rows: any[]): CRMSourceData {
  const contacts = new Map<string, CRMContact>();
  const transactions: CRMTransaction[] = [];
  const anonymous: CRMSourceData['anonymous'] = [];
  let totalNet = 0;

  const upsert = (c: CRMContact) => {
    const existing = contacts.get(c.ref);
    if (!existing) { contacts.set(c.ref, c); return; }
    for (const k of ['phone', 'province', 'city', 'gender', 'email', 'dob'] as const) {
      if (!existing[k] && c[k]) (existing as any)[k] = c[k];
    }
  };

  for (const row of rows) {
    const amount = ticketRowRevenue(row);
    const qty = ticketRowQuantity(row);
    totalNet += amount;
    const sell = str(row.sell || row.Sell || row.SELL || row.type || row.Type || 'Unknown').toUpperCase();
    const bought = toIsoDateTime(row.buy_date);
    const game = toIsoDateTime(row.Gm_Date_time);
    const season = normalizeSeason(row.season) || seasonOfDate(game || bought);
    const description = [str(row.event), str(row.gm)].filter(Boolean).join(' · ');

    // Buyer
    const last = str(row.last_name), first = str(row.name), group = str(row.group);
    const email = normalizeEmail(row.email), dob = normalizeDob(row.dob);
    let buyerRef = '';
    if (sell === 'CORP' && !first && (last || group)) {
      const companyName = last || group;
      buyerRef = `co:${foldText(companyName)}`;
      upsert({ source: 'ticketing', ref: buyerRef, role: 'buyer', firstName: '', lastName: companyName, email, phone: normalizePhone(row.cell ?? row.phone_number),
        dob: '', gender: '', province: normalizeProvince(row.province, { address: row.address }), city: '', isCompany: true });
    } else if (first || last || email) {
      buyerRef = `b:${foldText(last)}|${foldText(first)}|${dob}|${dob ? '' : email}`;
      upsert({ source: 'ticketing', ref: buyerRef, role: 'buyer', firstName: first, lastName: last, email, phone: normalizePhone(row.cell ?? row.phone_number),
        dob, gender: gender(row.buyer_gender), province: normalizeProvince(row.province, { address: row.address }), city: normalizeCity(row.city, { address: row.address }), isCompany: false });
    }
    if (buyerRef) {
      transactions.push({ source: 'ticketing', contactRef: buyerRef, kind: 'ticket_bought', date: bought || game, season, description,
        category: sell, companyKey: group ? companyKey(group) : undefined, quantity: qty, amountNet: amount });
    } else {
      anonymous.push({ season, date: bought || game, amountNet: amount });
    }

    // Ticket holder (who attends): only rows with holder data.
    if (hasHolderData(row.user_last_name, row.user_name)) {
      const hl = str(row.user_last_name), hf = str(row.user_name);
      const he = normalizeEmail(row.user_email), hd = normalizeDob(row.user_dob);
      const holderRef = `h:${foldText(hl)}|${foldText(hf)}|${hd}|${hd ? '' : he}`;
      upsert({ source: 'ticketing', ref: holderRef, role: 'holder', firstName: hf, lastName: hl, email: he, phone: normalizePhone(row.user_cell ?? row.user_phone),
        dob: hd, gender: gender(row.user_gender), province: normalizeProvince(row.user_province), city: '', isCompany: false });
      transactions.push({ source: 'ticketing', contactRef: holderRef, kind: 'ticket_used', date: bought || game, season, description,
        category: sell, companyKey: group ? companyKey(group) : undefined, quantity: qty, amountNet: 0 });
    }
  }
  return { source: 'ticketing', contacts: [...contacts.values()], transactions, anonymous, totalNet, warnings: [] };
}
