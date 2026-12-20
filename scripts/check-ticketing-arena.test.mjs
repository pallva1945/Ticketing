import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { nonSellableSeats, seatLabel, sellableCapacity } from '../src/config/arenaSeats.ts';
import { CAPACITIES_26_27, GAMEDAY_CAPACITIES_26_27, getFixedCapacityForSeason } from '../src/constants.ts';
import { convertBigQueryToGameData } from '../src/utils/dataProcessor.ts';

const read = file => readFileSync(new URL(`../public/seatmap/${file}`, import.meta.url), 'utf8');
const seats = JSON.parse(read('seats.json'));
const sum = o => Object.values(o).reduce((a,b) => a+b, 0);

test('Total uses the registry; GameDay retains every supplied zone allocation', () => {
  const [game] = convertBigQueryToGameData([{season:'26-27',capacity:123}]);
  assert.equal(game.capacity, seats.length - nonSellableSeats.size);
  assert.equal(sum(game.zoneCapacities), sellableCapacity);
  assert.equal(sum(GAMEDAY_CAPACITIES_26_27), 2618);
  for (const [zone, cap] of Object.entries(CAPACITIES_26_27)) {
    assert.equal(cap - getFixedCapacityForSeason('26-27',zone), GAMEDAY_CAPACITIES_26_27[zone]);
  }
  assert.deepEqual(nonSellableSeats, new Set(seats.filter(s=>s[5]==='Stampa').map(seatLabel)));
  assert.equal(CAPACITIES_26_27['Tribuna Silver'], seats.filter(s=>s[5]==='Trib S').length);
});

// Exercise the shipped iframe with synthetic sales, without a browser or any customer data.
async function loadMap(season, rows) {
  const nodes = {};
  const element = () => ({
    children: [], style: {}, dataset: {}, classList: {add() {}},
    append(...items) { this.children.push(...items); }, replaceChildren() { this.children = []; },
    querySelectorAll: () => [], addEventListener() {}, setAttribute() {}, getContext() {},
  });
  const document = { documentElement: {}, getElementById: id => nodes[id] ??= element(),
    createElement: element, querySelector: element, querySelectorAll: () => [] };
  const fetch = async url => ({ok:true, json: async () => url.endsWith('.json') ? JSON.parse(read(url))
    : url.includes('seat-games') ? [{season,gm:'Test',date:'12/10/2026'}] : rows});
  const context = vm.createContext({document,fetch,URLSearchParams,window:{},innerWidth:1024,innerHeight:780,
    location:{search:`?season=${season}&lang=it`},Image:class {},ResizeObserver:class {observe(){}}});
  const run = code => vm.runInContext(code,context);
  run(read('index.html').split('<script>')[1].split('</script>')[0] + '\ndraw=()=>{};');
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(nodes.title.textContent,'VAR - TES');
  return {run,nodes};
}

test('Press records cannot change sold, occupancy, empty filter, hover or legend',async()=>{
  const ticket = n => ({seat_old:`TRIBUNA STAMPA Posto ${n}`,sell:'TIX',comercial_value:25});
  const rows=[ticket(1),ticket(46),ticket(47),ticket(66)];
  const {run,nodes}=await loadMap('26-27',rows);
  assert.equal(run('sellableCount()'),sum(CAPACITIES_26_27));
  assert.equal(run('sold'),2);
  assert.ok(nodes.count.textContent.includes(sellableCapacity.toLocaleString('it-IT')));
  assert.equal(run('seats.map(crmName).join("|")'),seats.map(seatLabel).join('|'));
  const label='Stampa – non in vendita';
  assert.ok(nodes.legend.children.some(chip=>chip.dataset.f===label));
  run(`const pressSeat=seatIdx.get('TRIBUNA STAMPA Posto 46');showTip(pressSeat,100,100)`);
  assert.equal(nodes.tip.children[0].textContent,label);
  assert.notEqual(run('cols[pressSeat]'),run('EMPTY'));
  assert.equal(run("filter.add('Libre');isDim(pressSeat)"),true);
  run(`const full=seats.map(s=>({seat_old:crmName(s),sell:'TIX',comercial_value:0}));
       applyGames([{g:allGames[0],rows:full},{g:allGames[0],rows:[]}]);`);
  assert.equal(run('sold'),sellableCapacity);
  assert.equal(nodes.pct.textContent,'50%');
  const old=await loadMap('25-26',rows);
  assert.equal(old.run('sellableCount()'),seats.length);
  assert.equal(old.run('sold'),4);
});
