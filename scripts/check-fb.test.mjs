import assert from 'node:assert/strict';
import test from 'node:test';
import { once } from 'node:events';
import express from 'express';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerFBRoutes } from '../server/fbRoutes.ts';
import { fbItemsSql, fbXShopSql, fetchFBFromBigQuery, getBigQueryClient } from '../src/services/bigQueryService.ts';
import { byBar, metrics, mismatch, products } from '../src/utils/fb.ts';
import { FBAnalysis, GameDayFB } from '../src/components/fb/GameDayFB.tsx';
import { XShop } from '../src/components/fb/Detail.tsx';

const allowed = {
  games: 'Game_ID Season Liga Data Contro Tier Total_Attendance Total_Transactions GameDay_Sales GameDay_Page_FB_eur Fix_Rent Share_Revenue Source Estimated',
  bars: 'Game_ID Bar Bar_Name Transactions Sales Attendance Reach',
  items: 'Game_ID Bar Bar_Name Item Quantity Net',
  xshop: 'Season Liga kind label sales receipts identified anonymous holders buyers repeat',
};
function checkPrivacy(data) {
  for (const [key, fields] of Object.entries(allowed)) {
    const safe = fields.split(' ').sort();
    for (const r of data[key]) {
      assert.deepEqual(Object.keys(r).sort(), safe);
      assert.ok(Object.values(r).every(v => v == null || ['string','boolean','number'].includes(typeof v)));
    }
  }
  assert.doesNotMatch(JSON.stringify(data), /\b[^\s"@]+@[^\s"@]+\.[a-z]{2,}|customer_(id|email|hash|first_name|last_name)|pos_cashier|order_id|private-test/i);
}

test('real EU data via the F&B route, GameDay roles, cache, fixture reconciliation and privacy', async t => {
  const app = express();
  let reads = 0;
  const clear = registerFBRoutes(app, 86400000, {
    authenticateUser: req => req.query.user ? { email:req.query.user } : null,
    getUserByEmail: async id => ({ id, status:'active', role:id === 'admin' ? 'admin' : 'user', access_level:id === 'full' ? 'full' : 'partial' }),
    getUserPermissions: async id => [id],
    fetchFBFromBigQuery: async () => { if (++reads > 1) throw Error('unavailable'); return fetchFBFromBigQuery(); },
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const get = (user='') => fetch(`http://127.0.0.1:${server.address().port}/api/fb/bigquery?user=${user}`);
  assert.equal((await get()).status, 401);
  assert.equal((await get('ticketing')).status, 403);
  const res = await get('gameday');
  assert.equal(res.status,200);
  const data = await res.json();
  assert.equal(data.success,true);
  checkPrivacy(data);
  for (const user of ['admin','full']) assert.equal((await (await get(user)).json()).cached,true);
  assert.equal((await get('merchandising')).status,403);
  assert.equal(reads,1);
  assert.equal((await get('admin&refresh=true')).status,503);
  clear();
  assert.equal((await get('full')).status,503);
  const sold = data.games.filter(g => g.GameDay_Sales != null);
  for (const g of sold) {
    const bars = data.bars.filter(b => b.Game_ID === g.Game_ID && b.Sales != null);
    assert.ok(bars.length && Math.abs(bars.reduce((a,b) => a + b.Sales,0) - g.GameDay_Sales) <= 1, `Bar mismatch: ${g.Game_ID}`);
  }
  const season = data.games.filter(g => g.Season === '26-27');
  // Pin the supplied reference period without rejecting future till sales.
  const baseline = season.filter(g => g.Data <= '2026-12-13');
  const m = metrics(baseline);
  assert.equal(m.count,9);
  assert.equal(Math.round(m.sales * 100),4971545);
  const referenceItems = data.items.filter(i => baseline.some(g => g.Game_ID === i.Game_ID));
  assert.equal(new Set(referenceItems.map(i => i.Game_ID)).size,8);
  assert.ok(data.items.every(i => season.some(g => g.Game_ID === i.Game_ID)));
  assert.ok(data.games.some(g => g.GameDay_Sales === null));
  const html = renderToStaticMarkup(React.createElement(FBAnalysis,{data:{...data, games: [...baseline, {...baseline[0],Game_ID:'missing', GameDay_Sales:null, Total_Transactions:null, Fix_Rent:null, Share_Revenue:null, Estimated:true}], items:referenceItems}}));
  assert.match(renderToStaticMarkup(React.createElement(GameDayFB)), /set by attendance.*5% of net bar sales in every game/);
  assert.match(html, /F&amp;B store not connected yet/);
  assert.match(html,/estimated/);
  assert.match(html,/PV minus GameDay/);
  assert.match(html,/49\.715,45/);
  assert.match(html,/Item detail available for 8 games/);
  assert.match(html,/No data/);
  if (!data.xshop.length) assert.equal(html.split('Available from the first game sold through XShop').length - 1,3);
  console.log(`${sold.length} games with sales reconciled; ${m.count} games in 26/27, €${m.sales.toFixed(2)}; ${data.items.length} item rows`);
});

test('ratios omit missing games; Fan Zone, sector coverage, ALTRO and strict €5 tolerance', () => {
  const game = { Game_ID:'A', GameDay_Sales:500, Total_Attendance:200, Total_Transactions:20, Fix_Rent:100, Share_Revenue:5, GameDay_Page_FB_eur:100 };
  const m = metrics([game,{Game_ID:'B',GameDay_Sales:null,Total_Attendance:2000,Total_Transactions:null}]);
  assert.deepEqual([m.average,m.perHead,m.ticket,m.penetration,m.revenue],[500,2.5,25,0.1,105]);
  assert.equal(mismatch(game),false);
  assert.equal(mismatch({...game, Share_Revenue:5.01}),true);
  const bar = { Game_ID:'A', Sales:250, Transactions:10, Attendance:50 };
  const bars = byBar([{...bar, Bar:'B1'},{...bar,Bar:'FZ'},{...bar,Bar:'ALTRO',Sales:null}], [game]);
  assert.deepEqual(bars.map(b=>b.penetration),[0.2,0.05]);
});

test('future XShop data: aggregate SQL counts receipts, repeat buyers, league scope and replaces sheet items', async () => {
  const lines = `(SELECT '26-27' Season, DATE '2020-01-01' Data, 'Example' Contro, 'B1' Bar, 'Sud' Bar_Name,
    'Card' payment_method_title, 'card' payment_method, CAST(NULL AS STRING) customer_hash,
    CAST(NULL AS INT64) customer_id, IF(known,'private-test@example.org',NULL) customer_email,
    IF(known,'private-test',NULL) fan_membership, known identified, 'Water' Item, 1 Quantity, 2 Net, *
    FROM UNNEST([STRUCT('LBA' AS Liga, 'a' AS order_id, -1 AS minutes_from_tip_off, TRUE AS known),
    ('LBA','a',-1,TRUE),('BCL','b',16,TRUE),('LBA','c',0,FALSE)]))`;
  const games = `(SELECT '26-27' Season, DATE '2020-01-01' Data, 'Example' Contro, 'fixture' Game_ID, 'xshop' Source)`;
  const read = async query => (await getBigQueryClient().query({ query,location:'EU' }))[0];
  const [xshop,items] = await Promise.all([read(fbXShopSql(lines)),read(fbItemsSql(games,lines,lines))]);
  checkPrivacy({games:[],bars:[],items,xshop});
  const all = xshop.filter(r=>r.Liga==='All');
  const c = all.find(r=>r.kind==='customers');
  assert.deepEqual([c.receipts,c.sales,c.identified,c.anonymous,c.buyers,c.repeat,c.holders],[3,8,2,1,1,1,1]);
  assert.equal(xshop.find(r=>r.Liga==='LBA' && r.kind==='customers').repeat,0);
  assert.deepEqual(all.filter(r=>r.kind==='time').map(r=>Number(r.label)).sort((a,b)=>a-b),[-15,0,15]);
  for (const kind of ['bar','payment']) assert.equal(all.find(r=>r.kind===kind).sales,8);
  assert.equal(items.length,1);
  assert.equal(products(items)[0].units,4);
  const html = renderToStaticMarkup(React.createElement(XShop,{rows:all}));
  assert.match(html,/Repeat buyers/);
  assert.match(html,/Card \(3\)/);
  assert.doesNotMatch(html,/Available from the first game/);
});
