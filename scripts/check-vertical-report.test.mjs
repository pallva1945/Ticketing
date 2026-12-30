import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareReport} from '../src/utils/verticalReport.ts';
import {reportCsv,verticalHtml} from '../src/components/verticalReportOutput.ts';
const report={season:'26-27',name:'Venue Operations',target:1500,projected:1600,rows:[{name:'Venue Operations'}],months:[{period:'2026-07-01',actual:100,goal:110},{period:'2026-08-01',actual:240,goal:200}]};
const inputs={games:[],gameDays:[],sponsors:[],store:{},books:report.months.map(m=>({vertical:report.name,period:m.period,cost:50,closed_month:true})),arena:[{key:'2026-08',games:2,used:3.8}]};
const opts={monthly:true,yoy:true,costs:true,insights:true,month:''};
test('YTD, costs, contribution and event KPIs use only the selected months',()=>{
 const r=prepareReport('venue_ops',report,inputs,opts);assert.equal(r.actual,340);assert.equal(r.goal,310);assert.equal(r.gap,30);
 assert.deepEqual(r.tables[0].rows[0].slice(0,2),[100,240]);assert.match(reportCsv(r),/3,80/);
 const month=prepareReport('venue_ops',report,inputs,{...opts,month:'2026-07-01'});assert.equal(month.actual,100);assert.equal(month.gap,-10);assert.equal(month.target,null);
 assert.doesNotMatch(verticalHtml(month),/Dettaglio mensile|giorni di attività|Proiezione/);
});
test('Missing costs are never zero; exports respect exclusions and escape source labels',()=>{
 const r=prepareReport('bops',report,{...inputs,books:inputs.books.slice(1)},opts,[{name:'=A1<script>',values:[8,2]}]);
 assert.equal(r.hasCost,false);assert.doesNotMatch(verticalHtml(r),/Costi|<script>/);assert.match(reportCsv(r),/'=A1/);
 const simple=prepareReport('venue_ops',report,inputs,{...opts,monthly:false,insights:false,costs:false});assert.equal(simple.tables.length,0);
});
test('Game YoY compares only corresponding months and separates per-game results',()=>{
 const games=['2025-07-01','2025-08-05','2026-07-10','2026-07-20'].map(date=>({date,totalRevenue:80,attendance:10}));
 const r=prepareReport('ticketing',{...report,name:'Ticketing',rows:[{name:'Ticketing'}]},{...inputs,games},{...opts,month:'2026-07-01'});
 assert.deepEqual(r.tables[0].rows[0].slice(1),[160,80,80,100]);assert.equal(r.tables[0].rows[2][4],0);assert.equal(r.hasCost,false);
});
test('Sponsor compares contracts only for whole seasons; store compares same months only',()=>{
 const sponsors=['26/27','25/26'].map(season=>({season,contractType:'CASH',sponsorReconciliation:100,csrReconciliation:20}));
 assert.equal(prepareReport('sponsorship',report,{...inputs,sponsors},opts).hasYoY,true);
 assert.equal(prepareReport('sponsorship',report,{...inputs,sponsors},{...opts,month:'2026-08-01'}).hasYoY,false);
 const store={'2025-08-01':{orders:2,net:50},'2026-08-01':{orders:3,net:75}};
 const r=prepareReport('merchandising',report,{...inputs,store},{...opts,month:'2026-08-01'});assert.equal(r.hasYoY,true);assert.match(reportCsv(r),/Scontrino medio/);
});

test('open periods: played game revenue, no closed-month goals or cost, no changes to YTD',()=>{
 const season={...report,season:'26-27',name:'Ticketing',through:'2026-08-01'};
 const game={season:'26-27',date:'01/09/2026',opponent:'Test',totalRevenue:200,attendance:10,occupied:10};
 const input={...inputs,games:[game],gameDays:[{...game,tixRevenue:80,reported:{fbRevenue:true}}]};
 const scope={...opts,month:'2026-09-01'};
 const r=prepareReport('ticketing',season,input,scope);
 assert.equal(r.actual,200);assert.equal(r.goal,null);assert.equal(r.hasCost,false);assert.equal(r.heatGames.length,1);
 assert.match(reportCsv(r),/mese non chiuso/);assert.match(verticalHtml(r),/Dati operativi/);
 assert.equal(prepareReport('ticketing',season,input,opts).actual,340);
 assert.equal(prepareReport('gameday',{...season,name:'GameDay'},input,scope).actual,120);
 assert.equal(prepareReport('gameday',{...season,name:'GameDay + Ticketing'},input,scope).actual,200);
 input.gameDays[0].reported.fbRevenue=false;
 assert.throws(()=>prepareReport('gameday',season,input,scope),/Incomplete/);
 assert.throws(()=>prepareReport('bops',season,input,scope),/Incomplete/);
});
test('arena purchase lead time weights paid ticket quantities and distinguishes zero days from no data',async()=>{
 const {heatPage}=await import('../src/components/ticketingHeatMap.ts');
 const seat={x:2200,y:2100,zone:'Par E',fascia:'Standard',available:1,filled:1,paid:true,tickets:1,revenue:15,ga:0,advanceTickets:0,advanceDays:0};
 const render=points=>heatPage({heatGames:[{}],title:'Game',subtitle:'Test',scope:{kind:'game'},generatedOn:'2026-12-30'},{points,crest:''});
 const html=render([seat,{...seat,advanceTickets:1},{...seat,advanceTickets:2,advanceDays:12}]);
 assert.equal((html.match(/<svg /g)||[]).length,3);assert.match(html,/Anticipo medio: 4,0 giorni · 3 biglietti/);
 assert.match(render([seat]),/Nessuna data valida/);
});
