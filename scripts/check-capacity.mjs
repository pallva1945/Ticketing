import assert from 'node:assert/strict';
import { capacityHandler } from '../server/seatCapacity.ts';
import { convertBigQueryToGameData } from '../src/utils/dataProcessor.ts';
import { getBigQueryClient, fetchTicketingFromBigQuery } from '../src/services/bigQueryService.ts';
import { byFixture, withCapacity, occupancySlice, fixtureKey } from '../src/config/arenaSeats.ts';
import { calculateKPIs } from '../src/components/StatsCards.tsx';
import { getFixedCapacityForSeason, GAMEDAY_CAPACITIES_26_27 } from '../src/constants.ts';
import { loadMap } from './seat-map-harness.mjs';
import { fixtureDay } from '../src/utils/fixtureEligibility.ts';

// Same handlers and template as the portal; exercise the live sources without a login or any writes.
const handler = capacityHandler(async () => true);
async function request(query) {
  let data;
  await handler(
    { query },
    {
      set() {},
      status(code) {
        throw Error(`capacity HTTP ${code}`);
      },
      json(value) {
        data = JSON.parse(JSON.stringify(value));
      },
    },
  );
  return data;
}
async function check() {
  const list = await request({ season: '26-27' });
  const lookup = byFixture(list);
  const [rows] = await getBigQueryClient().query({
    location: 'EU',
    query: `SELECT gm,Gm_Date_time,seat_old,sell,comercial_value,buy_date FROM \`ticketing-migration.ticketing_migration.CRM_2526\` WHERE season='26-27' AND gm IS NOT NULL`,
  });
  const feed = await fetchTicketingFromBigQuery();
  assert.ok(feed.success);
  const dashboard = convertBigQueryToGameData(feed.data, feed.rawRows).filter((g) => g.season === '26-27');
  const page = new Map(dashboard.map((g) => [fixtureKey(g.opponent, fixtureDay(g.date)), g]));
  assert.ok(page.size > 0);
  for (const key of page.keys()) assert.ok(lookup.has(key), `Missing Ticketing fixture ${key}`);
  const records = new Map();
  for (const row of rows) {
    const key = fixtureKey(row.gm, fixtureDay(row.Gm_Date_time));
    assert.ok(lookup.has(key), `Missing CRM game ${key}`);
    if (!records.has(key)) records.set(key, []);
    records.get(key).push(row);
  }
  assert.ok(records.size > 0 && list.length === lookup.size);
  for (const { gm, date, season } of list) {
    const cap = await request({ game: gm, date });
    const gameRows = records.get(fixtureKey(gm, date)) ?? [];
    const raw = page.get(fixtureKey(gm, date)) ?? {
      season,
      opponent: gm,
      date,
      attendance: gameRows.length,
      salesBreakdown: [],
      totalRevenue: 0,
    };
    const game = withCapacity(raw, lookup);
    Object.assign(game, occupancySlice(game, game.zoneCapacities, ['All'], false));
    const { run, nodes } = await loadMap(season, gameRows, cap, gm, date.split('-').reverse().join('/'));
    const capacity = Object.values(game.zoneCapacities).reduce((a, b) => a + b, 0);
    assert.equal(capacity, run('sellableCount()'), gm);
    assert.equal(capacity, game.capacity, gm);
    assert.equal(run('unavailable.size'), cap.nonSellable, gm);
    assert.equal(run('seats.length-unavailable.size'), capacity, gm);
    assert.equal(game.attendance, raw.attendance);
    for (const [z, n] of Object.entries(GAMEDAY_CAPACITIES_26_27))
      assert.equal(game.zoneCapacities[z] - getFixedCapacityForSeason(season, z, game.zoneCapacities[z]), n);
    if (gameRows.length) {
      const mapped = run('occ.filter(Boolean).length');
      assert.equal(game.occupied, mapped, gm);
      assert.equal(run('sold'), mapped, gm);
      const pct = calculateKPIs([game]).occupancy;
      assert.equal(pct, capacity ? (mapped / capacity) * 100 : 0, gm);
      assert.equal(nodes.pct.textContent, capacity ? `${Math.round(pct)}%` : '—', gm);
    } else {
      assert.equal(game.occupied, null);
      assert.equal(nodes.pct.textContent, '—');
    }
    console.log(`${date} ${gm}: ${game.occupied ?? 'no seat records'}/${capacity}`);
    if (gm === 'Treviso')
      console.table(
        Object.values(cap.zones).map(({ name, total, nonSellable, sellable }) => ({
          name,
          total,
          nonSellable,
          sellable,
        })),
      );
  }
  console.log(`PASS ${list.length} fixtures; ${records.size} with CRM seat records`);
}
check().catch((e) => {
  console.error(e.message?.slice(0, 260));
  process.exitCode = 1;
});
