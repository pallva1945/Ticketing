import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { RevenueHeader, RevenueReports } from '../src/components/RevenueHeader.tsx';
import { booksReport, pastReport, verticalNames, revenueCsv } from '../src/utils/revenueCenter.ts';

const books={status:'ok',data:{closedPeriods:['2026-07-01'],closedThrough:'2026-07-01',
  verticals:Object.fromEntries(Object.values(verticalNames).map(vertical=>[vertical,{vertical,closed_months:1,earned_to_date:120,goal_to_date:100,goal_full_year:1200}])),
  rows:Object.values(verticalNames).flatMap(vertical=>[
    {vertical,period:'2026-07-01',closed_month:true,goal_revenue:100,earned_revenue:120,cost:99999},
    {vertical,period:'2026-08-01',closed_month:false,goal_revenue:100,earned_revenue:99999}]),
  phases:[{goal:2000,contingent:false},{goal:400,contingent:true,first_period:'2027-04-01',last_period:'2027-05-01'}]}};
for (const page of ['home',...Object.keys(verticalNames)]) test(`${page} shares season, pacing, AI and download`,()=>{
  const report=booksReport(page,books);
  const html=renderToStaticMarkup(React.createElement(RevenueHeader,{page,label:page,report,options:['26-27','25-26'],season:'26-27'}));
  assert.match(html,/Season Pacing/);assert.match(html,/AI Advisor/);assert.doesNotMatch(html,/Download report/);
  const sidebar=renderToStaticMarkup(React.createElement(RevenueReports,{page,season:'26-27',report,board:()=>{},close:()=>{}}));
  assert.equal((sidebar.match(/<button/g)||[]).length,1);
  assert.equal(sidebar.includes('Download report'),page!=='home');
  assert.equal(sidebar.includes('Board report'),page==='home');
  assert.match(html,/Season 25\/26/);assert.equal((html.match(/<button/g)||[]).length,4);
  const cards=[...html.matchAll(/<article class="([^"]+)"/g)];assert.equal(cards.length,2);assert.equal(cards[0][1],cards[1][1]);
  assert.equal(report.actual,page==='home'?840:120);assert.equal(report.months[0].actual,report.actual);
  assert.ok(Math.abs(report.projected-report.target*1.2)<.01);
  const csv=revenueCsv(report,false);assert.ok(csv.includes(report.actual.toFixed(2)));
  assert.doesNotMatch(JSON.stringify(report)+csv,/99999|2026-08|cost/);
});
test('GameDay toggle and deferred phases do not double count',()=>{
  assert.equal(booksReport('gameday',books,true).actual,240);
  assert.equal(booksReport('gameday',books,true).target,2000);
  assert.equal(booksReport('home',books,true).target,8000);
});
test('No history or missing books never reuse another season',()=>{
  assert.equal(booksReport('bops',{status:'error'}),null);
  assert.equal(pastReport('25-26','BOps',[]),null);
  const past=pastReport('25-26','Ticketing',[{name:'Ticketing',actual:300,target:600,goal:300,projected:600}]);
  assert.doesNotMatch(revenueCsv(past,true),/26-27/);
});
