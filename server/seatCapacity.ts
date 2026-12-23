import type { Request, RequestHandler } from 'express';
import { getBigQueryClient, TICKETING_DB_SPREADSHEET_URL } from '../src/services/bigQueryService';
import { getUncachableGoogleSheetClient } from './googleSheets';
import { fixtureDay } from '../src/utils/fixtureEligibility';
import { fixtureKey, zoneNames, type SeatCapacity, type ZoneCapacity, type TierSale } from '../src/config/arenaSeats';
import { SalesChannel } from '../src/types';

export type Seat = { seat_label: string; sector: string; zone: string; fascia?: string };
type Fixture = { gm: string; date: string; gameId: string | null };
type Assignment = Fixture & { label: string; channel: string };
const normalize = (v: unknown) =>
  String(v ?? '')
    .trim()
    .toLowerCase();
function day(value: unknown) {
  const date =
    typeof value === 'number'
      ? new Date((Math.floor(value) - 25569) * 86400000).toISOString().slice(0, 10)
      : fixtureDay(normalize(value));
  if (!date) throw new Error('Invalid Seat Rules date');
  return date;
}
export function parseRules(rows: unknown[][], seats: Seat[]) {
  const [header, ...rules] = rows;
  if (
    !['dal', 'al', 'partita', 'livello', 'valore', 'in vendita', 'motivo'].every((s, i) =>
      normalize(header?.[i]).startsWith(s),
    )
  )
    throw new Error('Invalid Seat Rules header');
  const fields = ['zone', 'sector', 'seat_label'] as const;
  const keys = fields.map((field) => new Set(seats.map((s) => normalize(s[field]))));
  return rules
    .filter((row) => row.slice(0, 7).some((v) => normalize(v)))
    .map(([dal, al, partita, livello, valore, vendita, motivo]) => {
      const level = ['zona', 'settore', 'posto'].indexOf(normalize(livello));
      // The sheet may omit "Settore" when the level already supplies it.
      // Prefer exact sector names and never broaden a sector rule to a zone.
      const raw = normalize(valore);
      const value = level === 1 && raw && !keys[1].has(raw) && keys[1].has(`settore ${raw}`)
        ? `settore ${raw}` : raw;
      const sale = normalize(vendita),
        gameId = String(partita ?? '').trim(),
        from = gameId && !normalize(dal) ? '0001-01-01' : day(dal),
        to = normalize(al) ? day(al) : '9999-12-31';
      if (!keys[level]?.has(value) || !['si', 'sì', 'no'].includes(sale) || to < from)
        throw new Error('Invalid Seat Rules row');
      return {
        from,
        to,
        gameId,
        level,
        value,
        sellable: sale !== 'no',
        reason: String(motivo ?? '').trim(),
      };
    });
}
const channels: Record<string, string> = {
  PROTOCOL: SalesChannel.PROTOCOL,
  TIX: SalesChannel.TIX,
  CORP: SalesChannel.CORP,
  GIVEAWAY: SalesChannel.GIVEAWAY,
};
export function calculateCapacity(
  seats: Seat[],
  rules: ReturnType<typeof parseRules>,
  fixture: Fixture,
  assigned?: Map<string, string>,
): SeatCapacity {
  // Treat Game_ID as opaque text, preserving decimal commas and the original case.
  const { gm, date, gameId } = fixture;
  // Last matching row wins at each level. Resolve most specific first, including explicit Sì.
  const levels = [0, 1, 2].map(() => new Map<string, (typeof rules)[number]>());
  for (const rule of rules)
    if (date >= rule.from && date <= rule.to && (!rule.gameId || rule.gameId === gameId))
      levels[rule.level].set(rule.value, rule);
  const zones: Record<string, ZoneCapacity> = Object.create(null);
  const blocked: SeatCapacity['blocked'] = [];
  let occupied = 0;
  for (const { seat_label, sector, zone, fascia } of seats) {
    const name = zoneNames.get(zone);
    if (!name) throw new Error('Unmapped registry zone');
    const z: ZoneCapacity = (zones[zone] ??= {
      name,
      total: 0,
      sellable: 0,
      nonSellable: 0,
      reasons: Object.create(null),
      occupied: 0,
      channels: Object.create(null),
    });
    z.total++;
    const rule =
      levels[2].get(normalize(seat_label)) ??
      levels[1].get(normalize(sector)) ??
      levels[0].get(normalize(zone));
    if (rule && !rule.sellable) {
      z.nonSellable++;
      z.reasons[rule.reason] = (z.reasons[rule.reason] ?? 0) + 1;
      blocked.push({ seat_label, zone, motivo: rule.reason });
      continue;
    }
    z.sellable++;
    const tiers: NonNullable<ZoneCapacity['tiers']> = (z.tiers ??= {});
    const tier = fascia ? (tiers[fascia] ??= { sellable: 0, channels: {} }) : null;
    if (tier) tier.sellable++;
    if (assigned?.has(seat_label)) {
      const sell = assigned.get(seat_label)!.toUpperCase();
      const channel = channels[sell] ?? sell;
      z.channels[channel] = (z.channels[channel] ?? 0) + 1;
      if (tier) tier.channels[channel] = (tier.channels[channel] ?? 0) + 1;
      z.occupied++;
      occupied++;
    }
  }
  return {
    gm,
    date,
    season: '26-27',
    total: seats.length,
    sellable: seats.length - blocked.length,
    nonSellable: blocked.length,
    occupied: assigned ? occupied : null,
    zones,
    blocked,
  };
}

async function load() {
  const query = async <T>(query: string) =>
    (await getBigQueryClient().query({ query, location: 'EU' }))[0] as T[];
  const [seats, source, fixtures, tickets, tierRows] = await Promise.all([
    query<Seat>(
      'SELECT seat_label,sector,zone,fascia FROM `ticketing-migration.ticketing_migration.seat_registry_raw`',
    ),
    getUncachableGoogleSheetClient().then((s) =>
      s.spreadsheets.values.get({
        spreadsheetId: TICKETING_DB_SPREADSHEET_URL.split('/').pop(),
        range: "'seat_rules_calc'!A:G",
        valueRenderOption: 'UNFORMATTED_VALUE',
      }),
    ),
    query<Fixture>(
      "SELECT DISTINCT Contro AS gm, TRIM(Game_ID) AS gameId, CAST(Data AS STRING) AS date FROM `ticketing-migration.ticketing_migration.extended_db_final` WHERE Season='26-27' AND Contro IS NOT NULL AND Data IS NOT NULL",
    ),
    query<Assignment>(`SELECT TRIM(gm) AS gm, CAST(PARSE_DATE('%d/%m/%Y',SPLIT(TRIM(Gm_Date_time),' ')[OFFSET(0)]) AS STRING) AS date,
      TRIM(game_id) AS gameId,
      TRIM(seat_old) AS label, COALESCE(sell,'') AS channel FROM \`ticketing-migration.ticketing_migration.CRM_2526\`
      WHERE season='26-27' AND gm IS NOT NULL
      QUALIFY ROW_NUMBER() OVER(PARTITION BY gm,Gm_Date_time,TRIM(seat_old) ORDER BY SAFE.PARSE_DATE('%d/%m/%Y',SPLIT(buy_date,' ')[OFFSET(0)]) DESC,buy_date DESC,sell)=1`),
    // Count every ticket for sales, not the deduplicated seat assignments used for occupancy.
    query<TierSale & { gm: string; date: string }>(`SELECT TRIM(gm) AS gm,
      CAST(PARSE_DATE('%d/%m/%Y', SPLIT(TRIM(Gm_Date_time),' ')[OFFSET(0)]) AS STRING) AS date,
      UPPER(TRIM(pv_zone)) AS zone, UPPER(TRIM(sell)) AS channel, fascia,
      SUM(quantity) AS tickets, SUM(comercial_value) AS revenue,
      SUM(IF(comercial_value = 0, quantity, 0)) AS comps
      FROM \`ticketing-migration.ticketing_migration.CRM_2526_enriched\`
      WHERE season='26-27' AND gm IS NOT NULL GROUP BY 1,2,3,4,5`).catch(() => {
        console.warn('Ticketing tier aggregates unavailable');
        return null;
      }),
  ]);
  if (
    !seats.length ||
    seats.some((s) => !s.seat_label || !s.sector) ||
    new Set(seats.map((s) => s.seat_label)).size !== seats.length
  )
    throw new Error('Invalid registry');
  const rules = parseRules(source.data.values ?? [], seats);
  const games = new Map(fixtures.map((g) => [fixtureKey(g.gm, g.date), g]));
  const sales = new Map<string, Map<string, string>>();
  for (const { gm, date, gameId, label, channel } of tickets) {
    const key = fixtureKey(gm, date);
    // Extended DB owns the ID. Use CRM's ID for future fixtures not in Extended DB yet.
    if (!games.has(key)) games.set(key, { gm, date, gameId });
    if (!sales.has(key)) sales.set(key, new Map());
    if (label) sales.get(key)!.set(label, channel);
  }
  const tiers = new Map<string, TierSale[]>();
  const names = new Map([...zoneNames].map(([code, name]) => [code.toUpperCase(), name]));
  for (const { gm, date, zone, channel, ...sale } of tierRows ?? []) {
    const key = fixtureKey(gm, date);
    if (!tiers.has(key)) tiers.set(key, []);
    tiers.get(key)!.push({ ...sale, zone: names.get(zone) ?? zone, channel: channels[channel] ?? channel });
  }
  const forGame = (fixture: Fixture) => {
    const key = fixtureKey(fixture.gm, fixture.date);
    const cap = calculateCapacity(seats, rules, fixture, sales.get(key));
    if (tierRows) cap.tierSales = tiers.get(key) ?? [];
    return { ...cap, gameId: fixture.gameId };
  };
  return { games: [...games.values()].sort((a, b) => a.date.localeCompare(b.date)).map(forGame), forGame };
}
let cached: Awaited<ReturnType<typeof load>> | undefined,
  expires = 0,
  pending: ReturnType<typeof load> | undefined;
export async function seatCapacity() {
  if (cached && Date.now() < expires) return cached;
  return (pending ??= load()
    .then((value) => {
      expires = Date.now() + 600000;
      return (cached = value);
    })
    .finally(() => {
      pending = undefined;
    }));
}
export function capacityHandler(access: (req: Request) => Promise<true | 401 | 403>): RequestHandler {
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const allowed = await access(req);
      if (allowed !== true) {
        res.sendStatus(allowed);
        return;
      }
      const { game, date, season } = req.query;
      if (season && season !== '26-27') {
        res.sendStatus(400);
        return;
      }
      const { games } = await seatCapacity();
      if (!game) {
        res.json(games);
        return;
      }
      const matches = games.filter((g) => normalize(g.gm) === normalize(game) && (!date || g.date === date));
      if (matches.length !== 1) {
        res
          .status(matches.length ? 409 : 404)
          .json({ code: matches.length ? 'date_required' : 'fixture_not_found' });
        return;
      }
      res.json(matches[0]);
    } catch {
      res.status(503).json({ code: 'seat_capacity_unavailable' });
    }
  };
}
