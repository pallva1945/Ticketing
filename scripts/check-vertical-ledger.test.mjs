import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import express from 'express';
import { buildVerticalRevenueData } from '../server/financeLedger.ts';
import { registerFinanceLedgerRoutes } from '../server/financeLedgerRoutes.ts';
import { renderCostVerticals } from './cost-center-render-harness.mjs';

const periods = ['2026-07-01','2026-08-01','2026-09-01','2026-10-01'];
const rows = periods.flatMap(period => Object.entries({
  GameDay: 214428.5, Sponsorship: 160371.67, Merchandising: 2926, EBP: 2537,
}).map(([site_section, amount]) => ({ site_tab:'vertical_rev',site_section,site_line:'Published line',period,amount })));
const expected = { gameday:857714,sponsorship:641486.68,merchandising:11704,ebp:10148 };

test('P&L revenue aggregates every published line/month by vertical, without rounding away cents or mixing other tabs', () => {
  assert.deepEqual(buildVerticalRevenueData([...rows].reverse()),expected);
  const nonVertical = {site_tab:'bops_rev',site_section:'BOps',site_line:'Distribution',period:'2026-10-01',amount:34000};
  assert.deepEqual(buildVerticalRevenueData([...rows,nonVertical]),expected);
  const credits = [...rows,{...rows[0],site_line:'Credit',amount:-0.13},{...rows[0],period:'2026-11-01',amount:100.12}];
  assert.equal(buildVerticalRevenueData(credits).gameday,857813.99);
  assert.throws(()=>buildVerticalRevenueData([]),/No vertical revenue data/);
  assert.throws(()=>buildVerticalRevenueData([{...rows[0],site_section:'Unexpected'}]),/Invalid vertical revenue/);
  assert.throws(()=>buildVerticalRevenueData([{...rows[0],amount:NaN}]),/Invalid vertical revenue/);
});

test('P&L-only endpoint shares the finance cache and fails explicitly without legacy or zero-value fallbacks', async () => {
  let reads=0,legacy=0;
  const app=express();
  registerFinanceLedgerRoutes(app,async()=>{reads++;return rows;});
  app.use((_req,res)=>{legacy++;res.status(418).json({legacy:true});});
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  try {
    const base=`http://127.0.0.1:${server.address().port}`;
    const [revenue,costs]=await Promise.all([fetch(base+'/api/finance/vertical-revenue'),fetch(base+'/api/costs/data')]);
    assert.equal(revenue.status,200);assert.equal(costs.status,200);
    const body=await revenue.json();
    assert.equal(body.source,'bigquery-finance');assert.deepEqual(body.periods,periods);assert.deepEqual(body.data,expected);
    assert.equal(reads,1);assert.equal(legacy,0);
  } finally {await new Promise(resolve=>server.close(resolve));}
  for (const provider of [async()=>{throw new Error('Finance provider unavailable');},async()=>[]]) {
    const failed=express();registerFinanceLedgerRoutes(failed,provider);
    failed.use((_req,res)=>{legacy++;res.json({fallback:true});});
    const listener=failed.listen(0,'127.0.0.1');await new Promise(resolve=>listener.once('listening',resolve));
    try {
      const response=await fetch(`http://127.0.0.1:${listener.address().port}/api/finance/vertical-revenue`);
      assert.equal(response.status,503);
      const body=await response.json();assert.equal(body.success,false);assert.ok(body.message);assert.equal(body.data,undefined);
      assert.equal(legacy,0);
    }finally{await new Promise(resolve=>listener.close(resolve));}
  }
});

test('actual P&L renders six ledger verticals, expected totals, unchanged allocation and signed red losses', () => {
  const line=(total)=>[{name:'Ledger cost',total,values:[total]}];
  const html=renderCostVerticals({
    costs:{gameday:line(115344),sponsorship:line(28971),merchandising:line(26341),venue_ops:line(8504),office:line(424543)},
    bops:{data:[{season:'26/27',totalBops:1587557}]},labor:{data:{totals:{total:222260}}},periods,
    revenue:expected,bopsRevenue:34000,venueRevenue:86859,
    vbPnl:{revenueSections:[{total:194293}],cosSections:[{total:127958}],sga:[{total:117896}]},
  });
  const text=html.replace(/<[^>]*>/g,' ').replace(/&amp;/g,'&').replace(/\s+/g,' ');
  for(const amount of ['€891.714','€641.487','€11.704','€10.148','€86.859','€194.293','€1.836.205','€1.894.675','(€58.470)','€764.699','(€823.169)']) assert.ok(text.includes(amount),amount);
  assert.match(text,/6 verticals/);assert.match(text,/Ledger/);assert.doesNotMatch(text,/Google Sheet|NaN|Infinity/);
  assert.match(text,/SG&A \(60%\)/);assert.match(text,/SG&A \(30%\)/);assert.equal((text.match(/SG&A \(5%\)/g)||[]).length,2);
  assert.match(html,/text-xl font-bold text-red-600[^>]*>\(€58\.470\)/);
  assert.match(html,/text-xl font-bold text-red-600[^>]*>\(€823\.169\)/);
  assert.match(html,/text-emerald-600/);
  const ebp=text.slice(text.indexOf('EBP',text.indexOf('P&L by Vertical')));
  assert.match(ebp,/€10\.148/);
});

test('P&L calls only finance reads; old revenue constants/providers are gone, without remapping sales dashboards', () => {
  const source=fs.readFileSync(new URL('../src/components/VerticalsPnL.tsx',import.meta.url),'utf8');
  assert.match(source,/readFinanceLedger\('\/api\/finance\/vertical-revenue'\)/);
  assert.doesNotMatch(source,/1177289|1097254|91742|1211289|21417|2025|\/api\/merch|\/api\/gameday|Google Sheet|\.catch\(\(\) => \(\{ success: false/);
  assert.match(source,/id: 'ebp'.*cos: 0, sgaPct: null, sgaFixed: 0/);
  assert.match(source,/Promise\.all/);assert.match(source,/Finance ledger unavailable/);
  const query=fs.readFileSync(new URL('../src/services/bigQueryService.ts',import.meta.url),'utf8');
  assert.match(query,/WHERE site_tab IN \('sga', 'vb', 'venue_rev', 'bops_rev', 'vertical_rev'\)/);
});
