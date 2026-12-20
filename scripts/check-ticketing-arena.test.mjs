import assert from 'node:assert/strict';
import test from 'node:test';
import { calculateCapacity, parseRules, capacityHandler } from '../server/seatCapacity.ts';
import { byFixture, withCapacity, occupancyPercent } from '../src/config/arenaSeats.ts';
import { loadMap } from './seat-map-harness.mjs';
const header = [
  'Dal',
  'Al (vuoto = sempre)',
  'Partita (Game_ID, opzionale)',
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
const fixture = { date: '2026-10-12', gm: 'Test', gameId: '46307,5Test' };
const sale = new Map(seats.map((s) => [s.seat_label, 'TIX']));
const snapshot = (rows, game = fixture) =>
  calculateCapacity(seats, parseRules([header, ...rows], seats), game, sale);

test('Settore accepts Ospiti without broadening the rule to the zone or other fixtures', () => {
  const registry = [
    {seat_label:'A', sector:'SETTORE OSPITI', zone:'Ospiti'},
    {seat_label:'B', sector:'OTHER', zone:'Ospiti'},
  ];
  const rulesFor = name => parseRules([header,['','',fixture.gameId,'Settore',name,'No','Guest']], registry);
  const rules = rulesFor('Ospiti');
  assert.deepEqual(rules, rulesFor('SETTORE OSPITI'));
  assert.deepEqual(calculateCapacity(registry,rules,fixture).blocked.map(s=>s.seat_label), ['A']);
  assert.equal(calculateCapacity(registry,rules,{...fixture,gameId:'other'}).sellable, 2);
  assert.throws(()=>rulesFor('Ospit'));
});

test('Partita matches only the exact Game_ID, with no date bounds required', () => {
  const game = {gm:'Treviso', gameId:'46383,7292Treviso', date:'2026-12-27'};
  const rules = [['', '', game.gameId, 'Settore', 'TRIBUNA STAMPA', 'No', 'Press']];
  assert.equal(snapshot(rules, game).sellable, 0);
  assert.equal(snapshot(rules, {...game, gm:'Renamed', date:'2026-12-28'}).sellable, 0);
  for (const gameId of ['46383,7293Treviso', '46383.7292Treviso', null])
    assert.equal(snapshot(rules, {...game,gameId}).sellable, 3);
  for (const oldValue of ['Treviso', 'Treviso - LBA - 27/12/2026']) {
    rules[0][2] = oldValue;
    assert.equal(snapshot(rules, game).sellable, 3);
  }
  const dated = [['12/10/2026','12/10/2026','','Zona','Trib S','No','']];
  assert.equal(snapshot(dated).sellable, 1);
  assert.equal(snapshot(dated,game).sellable, 3);
});

test('no implicit blocks; inclusive dates, match scope, levels, later ties and explicit reopening', () => {
  const rules = [
    ['12/10/2026', '12/10/2026', fixture.gameId, 'Settore', 'TRIBUNA STAMPA', 'No', 'Press'],
    [46204, '', '', 'Posto', label(47), 'No', 'Old'],
    [46204, '', '', 'Posto', label(47), 'Sì', 'Reopen'],
    [46204, '', '', 'Zona', 'Trib S', 'Sì', 'Open'],
  ];
  assert.equal(snapshot([]).sellable, 3);
  assert.equal(snapshot(rules).sellable, 1);
  assert.equal(snapshot(rules).zones['Trib S'].reasons.Press, 1);
  assert.equal(snapshot(rules, { ...fixture, gameId: 'other' }).sellable, 3);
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

test('seat tier filters preserve sales, exclude blocked occupancy, and grey out absent zones', async () => {
  const { tierSummary } = await import('../src/utils/seatTiers.ts');
  const { SeatTierCards } = await import('../src/components/SeatTierCards.tsx');
  const { createElement } = await import('react');
  const { renderToStaticMarkup } = await import('react-dom/server');
  const registry = ['Select','Standard','Popular'].map((fascia,i) => ({seat_label:String(i),sector:'S',zone:i===2?'Curva':'Trib G',fascia}));
  const rules = parseRules([header,['','',fixture.gameId,'Posto','1','No','Blocked']],registry);
  const cap = calculateCapacity(registry,rules,fixture,new Map([['0','TIX'],['1','TIX'],['2','ABB']]));
  cap.tierSales = registry.map(({fascia},i)=>({fascia,zone:i===2?'Curva':'Tribuna Gold',channel:i===2?'ABB':'Tix',tickets:1,revenue:i===1?0:25,comps:i===1?1:0}));
  const game = withCapacity({season:'26-27',opponent:fixture.gm,date:fixture.date,attendance:3,salesBreakdown:cap.tierSales.map(s=>({...s,quantity:1}))},byFixture([cap]));
  const filters = {zones:['Tribuna Gold'],channels:['All'],ignoreOspiti:false,gameday:false};
  const {cards} = tierSummary([game],filters);
  assert.deepEqual(cards.map(c=>c.tickets),[0,1,1,0]);
  assert.equal(cards[1].occupancy,1);
  assert.equal(cards[2].occupied,0);
  assert.equal(cards[2].perPaid,null);
  assert.equal(cards[2].compShare,1);
  for(const overrides of [{channels:['Tix']},{gameday:true}]) {
    const result = tierSummary([game],{...filters,zones:['All'],...overrides});
    assert.equal(result.cards[3].tickets,0);
    assert.equal(result.totalRevenue,25);
  }
  const html = renderToStaticMarkup(createElement(SeatTierCards,{games:[game],filters,loading:false,upcoming:true}));
  assert.match(html,/Premium.*Select.*Standard.*Popular/);
  assert.equal(html.match(/<article/g)?.length,4);
  assert.match(html.split('Popular')[1],/—/);
  assert.match(html,/€25.00/);
});
