import type { CRMSourceData } from '../src/crm/types';
import { normalizeEmail } from '../src/crm/normalize';
import { getBigQueryClient } from '../src/services/bigQueryService';

// The warehouse is evidence only for already-visible contacts, never a source of
// profile fields. Ignore ambiguous emails and never mutate cached source objects.
export async function linkShopContacts(sources: CRMSourceData[]) {
  const visible = sources
    .map((s) => s.source)
    .filter((id) => ['ticketing', 'membership', 'hospitality', 'merchandising'].includes(id));
  if (!visible.includes('merchandising') || visible.length < 2) return sources;
  const [rows] = await getBigQueryClient().query({
    location: 'EU',
    params: { visible },
    query: `
    WITH refs AS (
      SELECT source,IF(role='user','holder',role) role,LOWER(TRIM(email)) email,contact_id,shared_email
      FROM \`ticketing-migration.crm.contact_sources\` WHERE source IN UNNEST(@visible)
      UNION ALL
      SELECT 'hospitality','guest',LOWER(TRIM(email)),contact_id,FALSE
      FROM \`ticketing-migration.crm.hospitality_people\` WHERE 'hospitality' IN UNNEST(@visible)
    )
    SELECT source,role,email,MIN(contact_id) id FROM refs
    WHERE email LIKE '%@%' AND contact_id IS NOT NULL
    GROUP BY source,role,email HAVING COUNT(DISTINCT contact_id)=1 AND COUNTIF(shared_email)=0`,
  });
  const keys = new Map(rows.map((r) => [`${r.source}:${r.role}:${r.email}`, String(r.id)]));
  const shopIds = new Set(rows.filter((r) => r.source === 'merchandising').map((r) => String(r.id)));
  return sources.map((s) => ({
    ...s,
    contacts: s.contacts.map((c) => {
      const id = keys.get(`${c.source}:${c.role}:${normalizeEmail(c.email)}`);
      return id && shopIds.has(id) && !c.isCompany ? { ...c, warehouseContactId: id } : c;
    }),
  }));
}
