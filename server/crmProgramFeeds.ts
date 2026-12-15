import { getBigQueryClient } from '../src/services/bigQueryService.js';
import type { MembershipListRow } from '../src/crm/sources/membershipList.js';
import type { SchoolCupRow } from '../src/crm/sources/schoolCup.js';

// Shared across permission-specific CRM snapshots. Cache only successful EU reads.
function feed<T>(query: string) {
  let cached: { at: number; rows: T[] } | undefined;
  let pending: Promise<T[]> | undefined;
  return (refresh = false) => {
    if (!refresh && cached && Date.now() - cached.at < 600_000) return Promise.resolve(cached.rows);
    if (!pending) pending = getBigQueryClient().query({ query, location: 'EU' }).then(([rows]) => {
      cached = { rows: rows as T[], at: Date.now() };
      return cached.rows;
    }).finally(() => { pending = undefined; });
    return pending;
  };
}
export const loadMembershipList = feed<MembershipListRow>(`SELECT row_id, last_name, name, email, tier, package, CAST(dob AS STRING) dob, gender
  FROM \`ticketing-migration.crm.src_membership_list\` ORDER BY row_id`);
export const loadSchoolCup = feed<SchoolCupRow>(`SELECT row_id, last_name, name, email, school, attended_pv, entries, edition
  FROM \`ticketing-migration.crm.src_school_cup\` ORDER BY row_id`);
