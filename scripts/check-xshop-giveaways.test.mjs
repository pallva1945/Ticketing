import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { approval } from '../server/xshopGiveawayApproval.ts';
import { wantsGiveawayNotes } from '../server/xshopOrderNotes.ts';
import { giftTotals, groupGifts } from '../src/utils/giveaways.ts';
import { GiveawayReport } from '../src/components/GiveawayReview.tsx';
import { readGiveaways } from '../server/xshopGiveawayWarehouse.ts';

const parse = (...texts) => approval(texts.map((text) => ({ text })));
test('only configured ELT with both tags; no inferred authority', () => {
  for (const [code, person] of [
    ['m.z.', 'Marco Zamberletti'],
    ['Mz', 'Marco Zamberletti'],
    ['F B', 'Federico Bellotto'],
    ['Luis Scola', 'Luis Scola'],
    ['z. S.', 'Zach Sogolow'],
    ['Zach', 'Zach Sogolow'],
    ['sogolow', 'Zach Sogolow'],
    ['M H', 'Max Horowitz'],
    ['Max', 'Max Horowitz'],
    ['Horowitz', 'Max Horowitz'],
    ['Fede', 'Federico Bellotto'],
    ['Bellotto', 'Federico Bellotto'],
    ['Zamberletti', 'Marco Zamberletti'],
    ['Scola', 'Luis Scola'],
  ]) {
    const a = parse(`AUT: ${code} MOT: test`);
    assert.equal(a.authorized_by_name, person);
    assert.equal(a.status, 'approved');
    assert.equal(a.reason, 'test');
  }
  assert.equal(parse('AUT: MZ', 'DET: unrelated').status, 'missing');
  assert.equal(parse('MOT: test').status, 'missing');
  assert.equal(parse('MOT: test', 'AUT: ZZ').status, 'outside');
  assert.equal(parse('AUT: X').status, 'outside');
  assert.equal(parse('AUT: Max Other', 'MOT: test').authorized_by_is_elt, false);
  assert.equal(parse('AUT: Max').status, 'missing');
  assert.equal(parse('MOT: test', 'AUT: MZ', 'AUT: Someone Else').status, 'outside');
  assert.equal(parse('MOT: test', 'AUT: MZ', 'AUT:').status, 'missing');
});
test('recognized non-ELT and invalid signatures remain outside even with a reason', () => {
  for (const [raw, label] of [
    ['r. D.', 'Raffaela (RD)'], ['Raffaela', 'Raffaela (RD)'],
    ['x', 'X (firma no válida)'], ['GIVEAWAY', 'Giveaway (firma no válida)'],
    ['omaggio', 'Firma no válida'],
  ]) {
    const result = parse(`AUT: ${raw}`, 'MOT: test');
    assert.equal(result.authorized_by_name, label);
    assert.equal(result.authorized_by_raw, raw);
    assert.equal(result.authorized_by_is_elt, false);
    assert.equal(result.status, 'outside');
  }
});
test('eligible on paid, imported and fully discounted orders', () => {
  const items = { line_items: [{ total: 10 }, { total: 0 }] };
  assert.ok(wantsGiveawayNotes({ ...items, total: 10 }));
  assert.ok(wantsGiveawayNotes({ ...items, total: 0, created_via: 'shopify-import' }));
  assert.ok(
    wantsGiveawayNotes({
      line_items: [{ total: 1 }],
      total: 1,
      coupon_lines: [{ discount_type: 'percent', nominal_amount: 100 }],
    }),
  );
});
test('review groups once per order and never substitutes retail for missing costs', () => {
  const line = {
    id: '1',
    number: '1',
    day: '2026-12-01',
    units: 2,
    product: 'Test',
    cost: 12.1,
    status: 'approved',
    approver: 'MZ',
    reason: 'Test',
    fetched: true,
  };
  const lines = [
    line,
    { ...line, cost: null },
    { ...line, id: '2', number: '2', status: 'missing', approver: null },
  ];
  assert.equal(groupGifts(lines, 'id').length, 2);
  assert.equal(giftTotals(lines).missing, 2);
  assert.equal(giftTotals(lines).cents, 2420);
  const html = renderToStaticMarkup(React.createElement(GiveawayReport, { lines, it: false }));
  assert.equal(html.split('#1').length, 2);
  assert.equal(html.split('#2').length, 3);
  assert.match(html, /Approved \(ELT\)/);
  assert.match(html, /Missing tag/);
});
test('shared projection is restricted to giveaway fields and reconciles costs', async () => {
  const rows = await readGiveaways();
  assert.ok(rows.length > 0);
  assert.ok(
    rows.every((r) => !Object.keys(r).some((k) => /staff_notes|email|customer|payload|address|phone/i.test(k))),
  );
  for (const k of ['approver', 'reason', 'id'])
    assert.equal(
      groupGifts(rows, k).reduce((s, g) => s + g.cents, 0),
      giftTotals(rows).cents,
    );
});

test('reference costs reach every breakdown; cards carry nominal value only', () => {
  const rows = ['recorded', 'estimated', 'reference'].map((source, i) => ({
    id:'1', number:'1', day:'2026-12-01', department:'Marketing', status:'approved',
    fetched:true, units:1, cost:i+1, product:'Test', kind:'merchandise', source,
  }));
  rows.push({...rows[0], kind:'gift_card',id:'2',number:'2',status:'missing',cost:null,nominal:100});
  const total=giftTotals(rows);
  assert.deepEqual(total.bySource,{recorded:100,estimated:200,reference:300});
  assert.equal(total.missing,0);
  assert.equal(total.units,3);
  for (const key of ['reason','approver','department','id']) {
    const groups=groupGifts(rows,key);
    assert.equal(groups.length,1);
    assert.equal(groups[0].cents,600);
  }
  const html=renderToStaticMarkup(React.createElement(GiveawayReport,{lines:rows,it:true}));
  assert.match(html,/Gift card regalata/);
  assert.match(html,/Stimato per riferimento/);
  assert.match(html,/Addebito al reparto/);
  assert.equal(html.split('#2').length,2);
});

test('shared rules preserve every sale, recorded and catalogue cost, exclude exceptions and never duplicate lines',async()=>{
  const {getBigQueryClient}=await import('../src/services/bigQueryService.ts');
  const [[r]]=await getBigQueryClient().query({location:'EU',query:`
    SELECT COUNT(*)-COUNT(DISTINCT FORMAT('%s:%d',order_id,seq)) duplicates,
      COUNTIF(a.source IS NULL OR b.source IS NULL OR a.net_revenue IS DISTINCT FROM b.net_revenue
        OR a.units IS DISTINCT FROM b.units OR ((NOT a.gift OR a.cost IS NOT NULL) AND
         (a.cost IS DISTINCT FROM b.cost OR a.source IS DISTINCT FROM b.source))) changed,
      COUNTIF(b.source='reference' AND (a.cost IS NOT NULL OR NOT b.gift OR b.cost IS NULL)) bad,
      COUNTIF(order_id='9057' AND b.kind='test') test_rows,
      COUNTIF(order_id='3723' AND b.kind='internal' AND b.units=115) transfers,
      COUNTIF(order_id='9278' AND b.kind='gift_card' AND b.nominal=100 AND NOT b.gift) cards,
      COUNTIF(STARTS_WITH(LOWER(b.product_name),'pre-game warm up silver') AND b.gift) experiences
    FROM ticketing_migration.xshop_line_costs_v1 a FULL JOIN ticketing_migration.xshop_line_costs_v2 b USING(order_id,seq)`});
  assert.deepEqual(r,{duplicates:0,changed:0,bad:0,test_rows:1,transfers:1,cards:1,experiences:0});
});
