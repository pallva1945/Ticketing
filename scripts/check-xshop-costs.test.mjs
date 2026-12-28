import test from 'node:test';
import assert from 'node:assert/strict';
import { costReport } from '../server/xshopCosts.ts';
import { compileProductMap } from '../src/utils/xshopTreatments.ts';
const map=compileProductMap([{ord:1,pattern:'shirt',treatment:'merchandise'}]);
test('COGS uses recorded line cost once, net of returned units, excluding gifts and unknown costs',()=>{
  const sale={name:'Shirt',month:'2026-12',units:3,original:3,cost:36};
  const {months:[m]}=costReport([], [sale,{...sale,units:2},{...sale,giveaway:true},{...sale,cost:0},{...sale,unsplit:true},{...sale,name:'Hospitality'}],map);
  assert.deepEqual(m,{month:'2026-12',sold:8,covered:5,cost:60,gifts:3,giftCost:36,giftCovered:3,unresolved:3});
});
test('stock cost never uses retail prices, negative or untracked units',()=>{
  const row={name:'Shirt',units:3,cost:12,price:40};
  const r=costReport([row,{...row,cost:null},{...row,units:null},{...row,units:-1}],[],map);
  assert.deepEqual([r.units,r.missing,r.value,r.untracked,r.negative],[6,3,36,1,1]);
});
