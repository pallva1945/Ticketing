import type { CRMContact, CRMSourceData } from '../types';
import { normalizeEmail } from '../normalize';

export type SponsorRelation = 'sponsor_contact' | 'company_email' | 'seat_user';
export type SponsorBadge = { key: string; name: string; relation: SponsorRelation };
export interface SponsorAccount {
  sponsor_key: string; sponsor_name: string; sector: string; level: string; size: string;
  seasons: number; season_list: string; active_2627: boolean; value_2627: number | null;
  value_to_date: number | null; has_cambio_merce: boolean;
}
export interface Company { company_key: string; company_name: string; net_total: number; ticket_rows: number }
export interface SponsorCounts { employees: number; buyers: number; members: number; shoppers: number; users: number }
export interface SponsorData {
  reference?: { contacts:number; employees:number; users:number };
  accounts: SponsorAccount[];
  domains: { sponsor_key: string; domain: string }[];
  companies: Company[];
  links: { sponsor_key: string; company_key: string; method: string; status: string }[];
  counts: (SponsorCounts & {sponsor_key:string})[];
}
export type SponsorContact = { sponsor_key:string; name:string; last_name:string; email:string; contact_name:string; last_season:string };

// Same group key as crm.build_companies. A key is not a sponsor match without a confirmed pair.
export function companyKey(group: string) {
  return group.trim().normalize('NFD').replace(/\p{M}/gu,'').toLowerCase().replace(/^sky ?box /,'')
    .replace(/[ .](s\.?r\.?l\.?s?|s\.?p\.?a\.?|s\.?n\.?c\.?|s\.?a\.?s\.?|sagl|gmbh)$/,'').replace(/[^a-z0-9]/g,'');
}

export function buildSponsorshipSource(data: SponsorData, rows: SponsorContact[]): CRMSourceData {
  const base = {source:'sponsorship', phone:'', dob:'', gender:'', province:'', city:''} as const;
  const contacts: CRMContact[] = data.accounts.map(a => ({...base, isCompany:true, role:'sponsor company',
    firstName:'', email:'', lastName:a.sponsor_name, ref:`account:${a.sponsor_key}`, sponsorKey:a.sponsor_key}));
  rows.forEach((r,i) => {
    const email = normalizeEmail(r.email || '');
    const firstName = r.name?.trim() || (!r.last_name ? r.contact_name?.trim() : '') || '';
    const lastName = r.last_name?.trim() || '';
    if (email || firstName || lastName) contacts.push({...base, ref:`contact:${i}`,role:'sponsor contact',
      isCompany:false, firstName, lastName, email, sponsorKey:r.sponsor_key, sponsorSeason:r.last_season});
  });
  return {source:'sponsorship', sponsors:data, contacts, transactions:[], anonymous:[], totalNet:0, warnings:[]};
}
