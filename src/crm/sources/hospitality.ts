import type { CRMSourceData, CRMTransaction } from '../types';
import {
  normalizeDob,
  normalizeEmail,
  normalizePhone,
  normalizeProvince,
  normalizeSeason,
} from '../normalize';
import { companyKey } from './sponsorship';

export interface HospitalityPass {
  game_date: string;
  game: string;
  season: string;
  vip_area: string;
  hospitality_value: number;
  hospitality_sell: string;
  company?: string;
  sponsor?: string;
  user_name?: string;
  user_last_name?: string;
  user_cell?: string;
  user_email?: string;
  user_dob?: string;
  user_province?: string;
  user_address?: string;
}
export interface HospitalityAccount {
  company_key: string;
  company_name: string;
  sponsor_key: string | null;
  passes: number;
  paid_passes: number;
  giveaway_passes: number;
  hospitality_value: number;
  games: number;
  guests: number;
  areas: string;
  sells: string;
}
export interface ServiceAccount {
  account_key: string;
  account_name: string;
  is_sponsor: boolean;
  sponsor_2627: boolean;
  sector: string | null;
  sponsorship_value_2627: number | null;
  in_ticketing: boolean;
  ticket_rows: number | null;
  corp_rows: number | null;
  free_rows: number | null;
  ticket_net: number | null;
  in_hospitality: boolean;
  hospitality_passes: number | null;
  hospitality_paid_passes: number | null;
  hospitality_giveaway_passes: number | null;
  hospitality_value: number | null;
  hospitality_games: number | null;
  hospitality_guests: number | null;
  n_services: number;
}
export type HospitalitySourceInfo = {
  accounts: HospitalityAccount[];
  referenceGuests: number;
  passes: number;
  paid: number;
};
const clean = (s?: string) => s?.trim() || '';
export function buildHospitalitySource(
  rows: HospitalityPass[],
  accounts: HospitalityAccount[] = [],
  referenceGuests = 0,
): CRMSourceData {
  const source = 'hospitality' as const;
  const data: CRMSourceData = {
    source,
    contacts: [],
    transactions: [],
    anonymous: [],
    totalNet: 0,
    warnings: [],
    hospitality: {
      accounts,
      referenceGuests,
      passes: rows.length,
      paid: rows.filter((r) => r.hospitality_value > 0).length,
    },
  };
  const lookup = new Map(accounts.map((a) => [a.company_name.trim().toLowerCase(), a]));
  const companies = new Set<string>();
  const base = { source, gender: '', city: '' } as const;
  for (const [i, r] of rows.entries()) {
    const amount = r.hospitality_value;
    if (!Number.isFinite(amount) || amount < 0) throw Error('Invalid hospitality amount');
    const season = normalizeSeason(r.season),
      date = r.game_date,
      category = clean(r.hospitality_sell);
    const company = clean(r.company) || clean(r.sponsor);
    const account = lookup.get(company.toLowerCase());
    const key = account?.sponsor_key || account?.company_key || companyKey(company) || company;
    const firstName = clean(r.user_name),
      lastName = clean(r.user_last_name),
      email = normalizeEmail(r.user_email);
    const ref = `guest:${i}`,
      address = clean(r.user_address);
    const event: Omit<CRMTransaction, 'contactRef' | 'kind' | 'amountNet'> = {
      source,
      date,
      season,
      category,
      quantity: 1,
      description: [r.game, r.vip_area, company].filter(Boolean).join(' · '),
      companyKey: key || undefined,
      passValue: amount,
    };
    // A host's buyer details are never guest identity anchors. Only the payer owns spend.
    const personal =
      !company && (category === 'Ticketing' || category === 'Store') && !!(firstName || lastName || email);
    if (firstName || lastName || email) {
      data.contacts.push({
        ...base,
        ref,
        role: 'guest',
        firstName,
        lastName,
        email,
        phone: normalizePhone(r.user_cell),
        dob: normalizeDob(r.user_dob),
        province: normalizeProvince(r.user_province, { address }),
        address,
        isCompany: false,
      });
      data.transactions.push({
        ...event,
        contactRef: ref,
        kind: personal && amount ? 'hospitality_paid' : 'hospitality_used',
        amountNet: personal ? amount : 0,
      });
    }
    if (company) {
      const host = `host:${key}`;
      if (!companies.has(host)) {
        companies.add(host);
        data.contacts.push({
          ...base,
          ref: host,
          role: 'hospitality company',
          firstName: '',
          lastName: account?.company_name || company,
          email: '',
          phone: '',
          dob: '',
          province: '',
          isCompany: true,
          hostKey: account?.sponsor_key || undefined,
        });
      }
      data.transactions.push({ ...event, contactRef: host, kind: 'hospitality_paid', amountNet: amount });
    } else if (!personal && amount) data.anonymous.push({ season, date, amountNet: amount });
    data.totalNet += amount;
  }
  return data;
}
