import type { CRMSourceData } from '../types';
import { normalizeEmail, normalizeSeason } from '../normalize';

export interface SchoolCupRow {
  row_id: number; last_name: string | null; name: string | null; email: string | null;
  school: string | null; attended_pv: boolean | null; entries: number; edition: string;
}
export function buildSchoolCupSource(rows: SchoolCupRow[]): CRMSourceData {
  return {
    source: 'schoolCup', totalNet: 0, transactions: [], anonymous: [], warnings: [],
    contacts: rows.map(r => ({
      source: 'schoolCup', role: 'student', ref: `student:${r.row_id}`,
      firstName: r.name?.trim() || '', lastName: r.last_name?.trim() || '',
      email: normalizeEmail(r.email || ''), phone: '', dob: '', gender: '', province: '', city: '', isCompany: false,
      student: { school: r.school?.trim().replace(/\s+/g, ' ') || '', attended: r.attended_pv,
        entries: r.entries, edition: normalizeSeason(r.edition) },
    })),
  };
}
