import { getBigQueryClient } from '../src/services/bigQueryService';
import {
  buildHospitalitySource,
  type HospitalityPass,
  type HospitalityAccount,
  type ServiceAccount,
} from '../src/crm/sources/hospitality';
const read = async <T>(query: string) =>
  (await getBigQueryClient().query({ query, location: 'EU' }))[0] as T[];
// Source cache and refresh are managed by the permission-scoped unified DB.
export async function loadCRMHospitality() {
  const [passes, accounts, [reference]] = await Promise.all([
    read<HospitalityPass>(`SELECT CAST(game_date AS STRING) AS game_date,game,season,vip_area,hospitality_value,hospitality_sell,
 company,sponsor,user_name,user_last_name,user_email,user_cell,CAST(user_dob AS STRING) AS user_dob,user_province,user_address
 FROM \`ticketing-migration.crm.src_hospitality\` WHERE season='26/27' ORDER BY game_date,row_id`),
    read<HospitalityAccount>(
      `SELECT company_key,company_name,sponsor_key,passes,paid_passes,giveaway_passes,hospitality_value,games,guests,areas,sells FROM \`ticketing-migration.crm.hospitality_accounts\` ORDER BY hospitality_value DESC`,
    ),
    // Warehouse identity counts are a reference only, never a way around portal identity/permissions.
    read<{ guests: number }>(
      'SELECT COUNT(DISTINCT guest_id) guests FROM `ticketing-migration.crm.hospitality_people`',
    ),
  ]);
  if (!passes.length) throw Error('Hospitality unavailable');
  return buildHospitalitySource(passes, accounts, reference.guests);
}
export const loadAccountServices = () =>
  read<ServiceAccount>(`SELECT account_key,account_name,is_sponsor,sponsor_2627,sector,sponsorship_value_2627,
 in_ticketing,ticket_rows,corp_rows,free_rows,ticket_net,in_hospitality,hospitality_passes,hospitality_paid_passes,hospitality_giveaway_passes,hospitality_value,hospitality_games,hospitality_guests,n_services FROM \`ticketing-migration.crm.account_services\` ORDER BY account_name`);
