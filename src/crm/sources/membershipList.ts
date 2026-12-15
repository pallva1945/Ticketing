import type { CRMContact } from '../types';
import { normalizeDob, normalizeEmail } from '../normalize';

export interface MembershipListRow {
  row_id: number; last_name: string | null; name: string | null; email: string | null;
  dob: string | null; gender: string | null; tier: string | null; package: string | null;
}

// Keep separate references until identity resolution. No purchase is implied by a tier.
export function membershipListContacts(rows: MembershipListRow[]): CRMContact[] {
  return rows.map(r => ({
    source: 'membership', role: 'member', ref: `list:${r.row_id}`,
    firstName: r.name?.trim() || '', lastName: r.last_name?.trim() || '',
    email: normalizeEmail(r.email || ''), dob: normalizeDob(r.dob || ''),
    gender: r.gender === 'F' || r.gender === 'M' ? r.gender : '',
    phone: '', province: '', city: '', isCompany: false,
    program: { tier: r.tier?.trim() || '', package: r.package?.trim() || '' },
  }));
}
