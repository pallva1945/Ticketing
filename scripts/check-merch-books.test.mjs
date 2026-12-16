import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { once } from 'node:events';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { registerCorpVerticalsRoutes } from '../server/corpVerticalsRoutes.ts';
import { merchBooksRevenue } from '../src/utils/merchBooks.ts';
import { MerchBooksRevenue } from '../src/components/MerchBooksRevenue.tsx';

const period = '2026-09-01';
const lines = [{period, detail:'Example kit', amount:10, estimate:true}, {period, detail:'Credit',amount:-2,estimate:false}];
test('only authorized users see descriptions; only closed lines counted; refresh and failures isolated', async t => {
  const app = express();
  let reads = 0;
  registerCorpVerticalsRoutes(app, undefined,
    async () => [{vertical:'Merchandising',period,closed_month:true,earned_revenue:108,goal_revenue:200}],
    async () => [], async () => [], async closed => {
      assert.deepEqual(closed,[period]);
      if (++reads === 2) throw Error('Unavailable');
      return [...lines,{...lines[0],period:'2026-10-01'}];
    }, req => req.query.role ? {role:req.query.role} : null);
  const server = app.listen(0,'127.0.0.1');
  t.after(()=>server.close());
  await once(server,'listening');
  const get = async q => (await fetch(`http://127.0.0.1:${server.address().port}/api/corp/verticals?${q}`)).json();
  assert.deepEqual((await get('role=admin')).otherMerchandise,lines);
  assert.equal((await get('role=user')).otherMerchandise,undefined);
  assert.deepEqual((await get('')).otherMerchandiseByMonth,{[period]:8});
  assert.equal(reads,1);
  const failed = await get('role=admin&refresh=1');
  assert.equal(failed.otherMerchandise,null);
  assert.equal(failed.otherMerchandiseByMonth,null);
  assert.equal(failed.verticals.Merchandising.earned_to_date,108);
  assert.deepEqual((await get('role=admin')).otherMerchandise,lines);
});

test('display distinguishes booked lines, empty reads, mismatches and unavailable data', () => {
  const render = (items,earned=108,language='en') => renderToStaticMarkup(React.createElement(MerchBooksRevenue,{
    language,through:period,store:100,earned,goal:200,lines:items,...merchBooksRevenue(100,items?.map(l=>l.amount))}));
  const html = render(lines);
  assert.match(html,/Example kit/);
  assert.equal(html.match(/>placeholder</g).length,1);
  assert.match(html,/merch-books-tick/);
  assert.match(html,/€ 108,00/);
  assert.doesNotMatch(render(lines,113),/merch-books-tick/);
  assert.match(render(lines,108,'it'),/Non sono vendite del negozio/);
  assert.match(render([],100),/merch-books-tick/);
  assert.match(render(null),/role="alert"/);
  assert.doesNotMatch(render(null,100),/merch-books-tick/);
});
