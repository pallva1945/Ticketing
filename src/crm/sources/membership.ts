import type { CRMContact, CRMSourceData, CRMTransaction } from '../types';
import { foldText, normalizeProvince, normalizeDob, normalizeEmail, normalizePhone, normalizeSeason, toIsoDateTime } from '../normalize';
import { membershipListContacts, type MembershipListRow } from './membershipList';
import { membershipCents, type MembershipRow } from '../../utils/membership';

/**
 * Membership (BigQuery membership_db, the rows behind the Membership CRM section).
 * Member = the holder columns and gets the spend (membership_net); payer = buyer_* and gets a
 * zero-amount "paid" entry, so each euro counts once. Status: paid / included_sponsorship.
 */
export function buildMembershipSource(rows: MembershipRow[], list: MembershipListRow[] = []): CRMSourceData {
  const contacts = new Map<string, CRMContact>();
  const transactions: CRMTransaction[] = [];
  const anonymous: CRMSourceData['anonymous'] = [];
  let totalCents = 0;
  const add = (c: CRMContact) => { if (!contacts.has(c.ref)) contacts.set(c.ref, c); };

  for (const r of rows) {
    const cents = membershipCents(r.membership_net);
    const amount = cents / 100;
    totalCents += cents;
    const season = normalizeSeason(r.season);
    const date = toIsoDateTime(r.buy_date);
    const isCompany = r.holder_type === 'company';
    const email = normalizeEmail(r.email), dob = normalizeDob(r.dob);
    const g = String(r.gender || '').trim().toUpperCase();
    let memberRef = '';
    if (isCompany && (r.last_name || r.name)) {
      const companyName = [r.name, r.last_name].filter(Boolean).join(' ').trim();
      memberRef = `co:${foldText(companyName)}`;
      add({ source: 'membership', ref: memberRef, role: 'member', firstName: '', lastName: companyName, email, phone: normalizePhone(r.cell || r.phone),
        dob: '', gender: '', province: normalizeProvince(r.province, { address: r.address }), city: '', isCompany: true });
    } else if (r.last_name || r.name || email) {
      memberRef = `m:${foldText(r.last_name)}|${foldText(r.name)}|${dob}|${dob ? '' : email}`;
      add({ source: 'membership', ref: memberRef, role: 'member', firstName: r.name, lastName: r.last_name, email, phone: normalizePhone(r.cell || r.phone),
        dob, gender: g === 'M' || g === 'F' ? g : '', province: normalizeProvince(r.province, { address: r.address }), city: '', isCompany: false });
    }
    const description = [r.package, r.pv_zone, r.seat ? `#${r.seat}` : ''].filter(Boolean).join(' · ');
    if (memberRef) {
      const holder=contacts.get(memberRef)!;
      if (!isCompany && r.membership_id && r.membership_id!=='0') (holder.cardIds??=[]).push(String(r.membership_id));
      transactions.push({ source: 'membership', contactRef: memberRef, kind: 'membership', date, season, description,
        category: r.package || '—', quantity: 1, amountNet: amount, status: r.status });
    } else {
      anonymous.push({ season, date, amountNet: amount });
    }
    // Payer, when the buyer is a different person from the member.
    const pe = normalizeEmail(r.buyer_email);
    if (r.buyer_last_name || r.buyer_name || pe) {
      const payerRef = `p:${foldText(r.buyer_last_name)}|${foldText(r.buyer_name)}|${pe}`;
      const same = foldText(r.buyer_last_name) === foldText(r.last_name) && foldText(r.buyer_name) === foldText(r.name);
      if (!same) {
        add({ source: 'membership', ref: payerRef, role: 'buyer', firstName: r.buyer_name, lastName: r.buyer_last_name, email: pe,
          phone: normalizePhone(r.buyer_cell), dob: '', gender: '', province: '', city: '', isCompany: false });
        transactions.push({ source: 'membership', contactRef: payerRef, kind: 'membership_paid', date, season, description,
          category: r.package || '—', quantity: 1, amountNet: 0, status: r.status });
      }
    }
  }
  return { source: 'membership', contacts: [...contacts.values(), ...membershipListContacts(list)], transactions, anonymous, totalNet: totalCents / 100, warnings: [] };
}
