import assert from 'node:assert/strict';
import { capacityHandler } from '../server/seatCapacity.ts';
import { convertBigQueryToGameData } from '../src/utils/dataProcessor.ts';
import { getBigQueryClient, fetchTicketingFromBigQuery } from '../src/services/bigQueryService.ts';
import { byFixture, withCapacity, occupancySlice, fixtureKey } from '../src/config/arenaSeats.ts';
import { calculateKPIs } from '../src/components/StatsCards.tsx';
import { getFixedCapacityForSeason, GAMEDAY_CAPACITIES_26_27 } from '../src/constants.ts';
import { loadMap } from './seat-map-harness.mjs';
import { tierSummary } from '../src/utils/seatTiers.ts';
import { fixtureDay, playedFixtures } from '../src/utils/fixtureEligibility.ts';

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
    query: `SELECT gm,Gm_Date_time,seat_old,sell,comercial_value,buy_date,quantity,fascia FROM \`ticketing-migration.ticketing_migration.CRM_2526_enriched\` WHERE season='26-27' AND gm IS NOT NULL`,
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
  const filters = {zones:['All'],channels:['All'],gameday:false,ignoreOspiti:false};
  const all = [];
  const report = (name, games) => {
    const {cards,missing,noRecords,totalRevenue} = tierSummary(games,filters);
    console.log(name,games.length,missing,noRecords,totalRevenue);
    console.table(cards.map(c=>Object.fromEntries(Object.entries(c).map(([k,v])=>[k,typeof v==='number'?+v.toFixed(6):v]))));
  };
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
    all.push(game);
    const summary = tierSummary([game],filters);
    assert.ok(summary, `No tier data ${date} ${gm}`);
    const {cards,missing,noRecords} = summary;
    const sum = key => cards.reduce((n,c)=>n+c[key],0);
    const unassigned = gameRows.filter(r=>!r.fascia);
    assert.equal(missing.tickets,unassigned.reduce((n,r)=>n+r.quantity,0),gm);
    assert.ok(Math.abs(missing.revenue-unassigned.reduce((n,r)=>n+r.comercial_value,0))<.005,gm);
    const totals = raw.salesBreakdown.length ? raw.salesBreakdown.map(s=>[s.quantity,s.revenue]) :
      gameRows.length ? gameRows.map(r=>[r.quantity,r.comercial_value]) : [[raw.attendance,raw.totalRevenue]];
    const tickets = totals.reduce((n,r)=>n+r[0],0), revenue = totals.reduce((n,r)=>n+r[1],0);
    assert.equal(sum('tickets')+missing.tickets+noRecords.tickets,tickets,`${gm} tickets`);
    assert.ok(Math.abs(sum('revenue')+missing.revenue+noRecords.revenue-revenue)<.005,`${gm} revenue ${sum('revenue')} + ${missing.revenue} vs ${revenue}`);
    if (gameRows.length) {
      assert.equal(sum('seats'),cap.sellable,gm);
      assert.equal(sum('occupied'),cap.occupied,gm);
      for (const c of cards) {
        const tier = gameRows.filter(r=>r.fascia===c.name);
        assert.equal(c.tickets,tier.reduce((n,r)=>n+r.quantity,0),gm);
        assert.equal(c.comps,tier.reduce((n,r)=>n+(r.comercial_value===0?r.quantity:0),0),gm);
      }
    } else assert.equal(raw.salesBreakdown.length,0,`${gm} missing CRM rows`);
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
  const scheduled = all.filter(g=>page.has(fixtureKey(g.opponent,fixtureDay(g.date))));
  report('Page',playedFixtures(scheduled));
  report('All Ticketing fixtures',scheduled);
  report('All CRM fixtures',all.filter(g=>g.tierSales.length));
  report('Treviso',scheduled.filter(g=>g.opponent==='Treviso'));
  console.log(`PASS ${list.length} fixtures; ${records.size} with CRM seat records`);
}
check().catch((e) => {
  console.error(e.message?.slice(0, 260));
  process.exitCode = 1;
});
