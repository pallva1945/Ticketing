import { getBigQueryClient } from '../src/services/bigQueryService';
import { buildSponsorshipSource, type SponsorData, type SponsorContact } from '../src/crm/sources/sponsorship';

// The unified route caches the result per permission set. Never load hidden-source identities
// for a restricted user: only aggregate counts cross that boundary.
export async function loadCRMSponsors() {
  const read = async <T>(query:string):Promise<T[]> => (await getBigQueryClient().query({query, location:'EU'}))[0] as T[];
  const [accounts, contacts, domains, companies, links, [reference], counts] = await Promise.all([
    read<SponsorData['accounts'][number]>(`SELECT sponsor_key,sponsor_name,sector,size,level,seasons,season_list,active_2627,value_2627,value_to_date,has_cambio_merce
      FROM \`ticketing-migration.crm.sponsor_accounts\` ORDER BY sponsor_name`),
    read<SponsorContact>(`SELECT sponsor_key,contact_name,name,last_name,email,last_season FROM \`ticketing-migration.crm.sponsor_contacts\` ORDER BY sponsor_key,email,contact_name`),
    read<SponsorData['domains'][number]>(`SELECT sponsor_key,domain FROM \`ticketing-migration.crm.sponsor_domains\``),
    read<SponsorData['companies'][number]>(`SELECT company_key,company_name,net_total,ticket_rows FROM \`ticketing-migration.crm.company_accounts\` WHERE kind='company'`),
    read<SponsorData['links'][number]>(`SELECT sponsor_key,company_key,method,status FROM \`ticketing-migration.crm.sponsor_company_links\` WHERE status IN ('linked','review')`),
    read<NonNullable<SponsorData['reference']>>(`SELECT
        COUNT(DISTINCT IF(relation='sponsor_contact', contact_id, NULL)) AS contacts,
        COUNT(DISTINCT IF(relation='company_email', contact_id, NULL)) AS employees,
        COUNT(DISTINCT IF(relation='seat_user', contact_id, NULL)) AS users
      FROM \`ticketing-migration.crm.contact_sponsor_links\``),
    read<SponsorData['counts'][number]>(`WITH flags AS (
        SELECT contact_id, LOGICAL_OR(source='ticketing' AND role='buyer') buyer,
          LOGICAL_OR(source IN ('membership','membership_list')) member,
          LOGICAL_OR(source='merchandising' AND email IN (SELECT DISTINCT LOWER(customer_email) FROM \`ticketing-migration.ticketing_migration.xshop_orders\` WHERE counted)) shopper
        FROM \`ticketing-migration.crm.contact_sources\` GROUP BY contact_id)
      SELECT sponsor_key, COUNTIF(relation='company_email') employees, COUNTIF(relation='company_email' AND buyer) buyers,
        COUNTIF(relation='company_email' AND member) members, COUNTIF(relation='company_email' AND shopper) shoppers,
        COUNTIF(relation='seat_user') users
      FROM \`ticketing-migration.crm.contact_sponsor_links\` LEFT JOIN flags USING(contact_id) GROUP BY sponsor_key`),
  ]);
  return buildSponsorshipSource({accounts,domains,companies,links,counts,reference}, contacts);
}
