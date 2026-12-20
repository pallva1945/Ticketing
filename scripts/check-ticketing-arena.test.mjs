import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateCapacity, parseRules, capacityHandler } from '../server/seatCapacity.ts';
import { byFixture, withCapacity, occupancyPercent } from '../src/config/arenaSeats.ts';
import { loadMap } from './seat-map-harness.mjs';
const header = [
  'Dal',
  'Al (vuoto = sempre)',
  'Partita (opzionale)',
  'Livello',
  'Valore',
  'In vendita',
  'Motivo',
];
const label = (n) => `TRIBUNA STAMPA Posto ${n}`;
const seats = [1, 47, 49].map((n) => ({
  seat_label: label(n),
  sector: 'TRIBUNA STAMPA',
  zone: n === 1 ? 'Stampa' : 'Trib S',
}));
const fixture = { date: '2026-10-12', gm: 'Test', league: 'LBA' };
const sale = new Map(seats.map((s) => [s.seat_label, 'TIX']));
const snapshot = (rows, game = fixture) =>
  calculateCapacity(seats, parseRules([header, ...rows], seats), game, sale);

test('Partita alone identifies the exact fixture; column K is not a rule', () => {
  const game = {gm:'Treviso', league:'LBA', date:'2026-12-27'};
  const choice = 'Treviso - LBA - 27/12/2026';
  const rules = [['', '', choice, 'Settore', 'TRIBUNA STAMPA', 'No', 'Press'], [...Array(10), choice]];
  assert.equal(snapshot(rules, game).sellable, 0);
  for (const diff of [{league:'BCL'}, {date:'2026-12-28'}, {gm:'Other'}])
    assert.equal(snapshot(rules, {...game,...diff}).sellable, 3);
  rules[0][2] = 'Treviso';
  assert.equal(snapshot(rules, game).sellable, 3);
  rules[0][2] = 'Maxima - LBA - Pre Season - 19/09/2026';
  assert.equal(snapshot(rules, {gm:'Maxima', league:'LBA - Pre Season', date:'2026-09-19'}).sellable, 0);
  const dated = [['12/10/2026','12/10/2026','','Zona','Trib S','No','']];
  assert.equal(snapshot(dated).sellable, 1);
  assert.equal(snapshot(dated,game).sellable, 3);
});

test('no implicit blocks; inclusive dates, match scope, levels, later ties and explicit reopening', () => {
  const rules = [
    ['12/10/2026', '12/10/2026', 'Test - LBA - 12/10/2026', 'Settore', 'TRIBUNA STAMPA', 'No', 'Press'],
    [46204, '', '', 'Posto', label(47), 'No', 'Old'],
    [46204, '', '', 'Posto', label(47), 'Sì', 'Reopen'],
    [46204, '', '', 'Zona', 'Trib S', 'Sì', 'Open'],
  ];
  assert.equal(snapshot([]).sellable, 3);
  assert.equal(snapshot(rules).sellable, 1);
  assert.equal(snapshot(rules).zones['Trib S'].reasons.Press, 1);
  assert.equal(snapshot(rules, { ...fixture, gm: 'Other' }).sellable, 3);
  for (const date of ['2026-10-11', '2026-10-13'])
    assert.equal(snapshot(rules, { ...fixture, date }).sellable, 3);
  assert.throws(() => snapshot([[46204, '', '', 'Zona', 'typo', 'No']]));
});

test('blocked tickets remain attendance, never occupied, even in Silver; map hover and legend show the rule', async () => {
  const cap = snapshot([
    [46204, '', '', 'Settore', 'TRIBUNA STAMPA', 'No', 'Media'],
    [46204, '', '', 'Posto', label(49), 'Sì', ''],
  ]);
  const game = withCapacity(
    { season: '26-27', opponent: 'Test', date: fixture.date, attendance: 3 },
    byFixture([cap]),
  );
  assert.equal(game.attendance, 3);
  assert.equal(game.occupied, 1);
  assert.equal(occupancyPercent([game]), 100);
  const rows = seats.map((s) => ({
    seat_old: s.seat_label,
    sell: 'TIX',
    comercial_value: 25,
    Gm_Date_time: '12/10/2026',
  }));
  const { run, nodes } = await loadMap('26-27', rows, cap);
  assert.equal(run('sold'), 1);
  assert.equal(run('occ.filter(Boolean).length'), 1);
  assert.equal(run('sellableCount()'), 1);
  assert.ok(nodes.legend.children.some((c) => c.dataset.f === 'Non in vendita'));
  run(`const i=seatIdx.get('${label(47)}');showTip(i,100,100)`);
  assert.equal(nodes.tip.children[0].textContent, 'Non in vendita – Media');
  assert.notEqual(run('cols[i]'), run('EMPTY'));
  assert.equal(run("filter.add('Libre');isDim(i)"), true);
  const old = await loadMap('25-26', rows);
  assert.equal(old.run('sellableCount()'), old.run('seats.length'));
  assert.equal(old.run('sold'), 3);
});

test('the seat route refuses unauthorized requests before loading the sheet', async () => {
  for (const code of [401, 403]) {
    let status;
    await capacityHandler(async () => code)(
      {},
      {
        set(k, v) {
          assert.equal(v, 'private, no-store');
        },
        sendStatus(s) {
          status = s;
        },
      },
    );
    assert.equal(status, code);
  }
});
