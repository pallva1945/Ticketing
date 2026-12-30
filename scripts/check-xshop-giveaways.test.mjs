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
