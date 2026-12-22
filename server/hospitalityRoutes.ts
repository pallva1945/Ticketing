import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions } from './db.js';
import { getBigQueryClient } from '../src/services/bigQueryService.js';
import type { Account, HospitalityData, HospitalityFilters } from '../src/utils/hospitality.js';

interface Pass {
  id: string;
  date: string;
  opponent: string;
  competition: string;
  area: string;
  sell: string;
  category: string;
  company: string;
  value: number;
  name: string;
  email: string;
  phone: string;
  loadedAt: string;
}
interface Snapshot {
  passes: Pass[];
  accounts: Account[];
  ledger: { id: string; amount: number | null }[];
}
export async function loadHospitality(): Promise<Snapshot> {
  const bq = getBigQueryClient();
  const read = async <T>(query: string) => (await bq.query({ location: 'EU', query }))[0] as T[];
  const [passes, accounts, ledger] = await Promise.all([
    read<Pass>(`SELECT TRIM(game_id) AS id,CAST(game_date AS STRING) AS date,game AS opponent,competition,
 vip_area AS area,hospitality_sell AS sell,COALESCE(value_category,'—') AS category,
 COALESCE(NULLIF(TRIM(company),''),TRIM(sponsor),'') AS company,hospitality_value AS value,
 COALESCE(TRIM(user_full_name),'') AS name,COALESCE(TRIM(user_email),'') AS email,COALESCE(TRIM(user_cell),'') AS phone,
 FORMAT_TIMESTAMP('%FT%TZ',loaded_at,'UTC') AS loadedAt
 FROM \`ticketing-migration.crm.src_hospitality\` WHERE season='26/27' ORDER BY game_date,row_id`),
    read<Account>(`SELECT company_name AS company,NULLIF(TRIM(sponsor_key),'') IS NOT NULL AS sponsor,
 passes,paid_passes AS paid,giveaway_passes AS giveaways,hospitality_value AS revenue,games,guests,areas
 FROM \`ticketing-migration.crm.hospitality_accounts\``),
    read<Snapshot['ledger'][number]>(
      `SELECT TRIM(Game_ID) AS id,Hospitality_eur AS amount FROM \`ticketing-migration.ticketing_migration.gameday_db\` WHERE REPLACE(Season,'/','-') IN ('26-27','2026-27')`,
    ),
  ]);
  if (
    !passes.length ||
    !accounts.length ||
    !passes.some((p) => p.loadedAt) ||
    passes.some((p) => !p.id || !p.date || !p.area || !p.sell || !Number.isFinite(p.value) || p.value < 0)
  )
    throw Error('Invalid hospitality data');
  return { passes, accounts, ledger };
}
function group(rows: Pass[], key: (p: Pass) => string) {
  const groups = new Map<string, Pass[]>();
  for (const row of rows) {
    const k = key(row);
    if (!k) continue;
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(row);
  }
  return groups;
}
function metrics(rows: Pass[]) {
  const paid = rows.filter((p) => p.value > 0).length;
  return {
    passes: rows.length,
    paid,
    giveaways: rows.length - paid,
    revenue: rows.reduce((sum, p) => sum + p.value, 0),
  };
}
const breakdown = (rows: Pass[], key: 'area' | 'sell' | 'category') =>
  Array.from(
    group(rows, (p) => p[key]),
    ([label, list]) => ({ label, ...metrics(list) }),
  );
const values = (list: string[]) => [...new Set(list.filter(Boolean))].sort();
const combine = (list: string[]) => values(list).join(', ');
const guestKey = (p: Pass) => p.name.trim().replace(/\s+/g, ' ').toLowerCase();
const companyKey = (name: string) => name.trim().toLowerCase();

// Cache the source snapshot only. Always aggregate and project after checking the current user's permissions.
export function summarizeHospitality(
  source: Snapshot,
  filters: HospitalityFilters,
  personal: boolean,
): HospitalityData {
  const { passes, ledger, accounts } = source;
  const allGames = group(passes, (p) => p.id);
  const rows = passes.filter(
    (p) =>
      (!filters.game || p.id === filters.game) &&
      (!filters.competition || p.competition === filters.competition) &&
      (!filters.area || p.area === filters.area) &&
      (!filters.sell || p.sell === filters.sell),
  );
  const people = group(rows, guestKey);
  const byCompany = group(rows, (p) => companyKey(p.company));
  const filtered = Object.values(filters).some(Boolean);
  const companies = accounts.flatMap((a) => {
    const list = byCompany.get(companyKey(a.company));
    if (filtered && !list) return [];
    const totals =
      filtered && list
        ? {
            ...metrics(list),
            games: group(list, (p) => p.id).size,
            guests: group(list, guestKey).size,
            areas: combine(list.map((p) => p.area)),
          }
        : a;
    return [
      {
        company: a.company,
        sponsor: a.sponsor,
        passes: totals.passes,
        paid: totals.paid,
        giveaways: totals.giveaways,
        revenue: totals.revenue,
        games: totals.games,
        guests: totals.guests,
        areas: totals.areas,
      },
    ];
  });
  const result: HospitalityData = {
    loadedAt: values(passes.map((p) => p.loadedAt)).at(-1)!,
    options: {
      competition: values(passes.map((p) => p.competition)),
      area: values(passes.map((p) => p.area)),
      sell: values(passes.map((p) => p.sell)),
      game: Array.from(allGames, ([id, [p]]) => ({
        id,
        label: `${p.date.split('-').reverse().join('/')} · ${p.opponent}`,
        competition: p.competition,
      })),
    },
    totals: metrics(rows),
    guestCount: people.size,
    companies,
    areas: breakdown(rows, 'area'),
    sells: breakdown(rows, 'sell'),
    categories: breakdown(rows, 'category'),
    games: Array.from(
      group(rows, (p) => p.id),
      ([id, list]) => {
        const { date, opponent, competition } = list[0];
        const refs = ledger.filter((g) => g.id === id);
        return {
          id,
          date,
          opponent,
          competition,
          ...metrics(list),
          listTotal: metrics(allGames.get(id)!).revenue,
          gameDay: refs.length === 1 ? refs[0].amount : null,
          areas: breakdown(list, 'area'),
          sells: breakdown(list, 'sell'),
        };
      },
    ),
  };
  if (personal)
    result.guests = Array.from(people.values(), (list) => ({
      name: list[0].name,
      company: combine(list.map((p) => p.company)),
      areas: combine(list.map((p) => p.area)),
      sells: combine(list.map((p) => p.sell)),
      games: group(list, (p) => p.id).size,
      passes: list.length,
      revenue: metrics(list).revenue,
      email: combine(list.map((p) => p.email)),
      phone: combine(list.map((p) => p.phone)),
    }));
  return result;
}
const defaults = { authenticateUser, getUserByEmail, getUserPermissions, loadHospitality };
export function registerHospitality(app: express.Application, deps = defaults) {
  let cache: Snapshot | undefined,
    expires = 0,
    pending: Promise<Snapshot> | undefined;
  app.get('/api/hospitality/bigquery', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const session = deps.authenticateUser(req);
      if (!session?.email) return res.status(401).json({ success: false, code: 'not_authenticated' });
      const user = await deps.getUserByEmail(String(session.email));
      if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date()))
        return res.status(403).json({ success: false, code: 'gameday_access_required' });
      const personal = user.role === 'admin' || user.access_level === 'full';
      if (!personal && !(await deps.getUserPermissions(user.id)).includes('gameday'))
        return res.status(403).json({ success: false, code: 'gameday_access_required' });
      const filters: HospitalityFilters = {};
      for (const key of ['competition', 'game', 'area', 'sell'] as const) {
        const value = req.query[key];
        if (value !== undefined) {
          if (typeof value !== 'string' || value.length > 200) return res.sendStatus(400);
          filters[key] = value;
        }
      }
      if (!cache || Date.now() >= expires || req.query.refresh === '1') {
        pending ??= deps
          .loadHospitality()
          .then((data) => {
            cache = data;
            expires = Date.now() + 600000;
            return data;
          })
          .finally(() => {
            pending = undefined;
          });
        await pending;
      }
      return res.json({ success: true, ...summarizeHospitality(cache!, filters, personal) });
    } catch {
      return res.status(503).json({ success: false, code: 'hospitality_unavailable' });
    }
  });
  return () => {
    expires = 0;
    cache = undefined;
  };
}
