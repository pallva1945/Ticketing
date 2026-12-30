import test from 'node:test';
import assert from 'node:assert/strict';
import {parseEvents} from '../server/venueEvents.ts';
import {summarizeEvents} from '../src/utils/venueEvents.ts';

test('Venue activity ignores yellow rows and other seasons before every aggregation', () => {
  const row = (cells, yellow=false) => ({values:cells.map(value => ({formattedValue:String(value),
    effectiveValue:typeof value==='number'?{numberValue:value}:{},
    effectiveFormat:yellow?{backgroundColor:{red:1,green:1}}:{}
  }))});
  const events = parseEvents([
    row(['venue','event_name','stream','season','status','event_date','length (days)','revenue_net','customer']),
    row(['Arena','A','Event','26/27','Confirmed',46344,.8,150,'private']),
    row(['Arena','A','Other','26/27','Confirmed',46344,3,900],true),
    row(['Campus','B','Rental','26/27','To verify',46327,30,10]),
    row(['Campus','C','Other','25/26','Confirmed',46204,4,100]),
    row(['Foresteria','D','Rental','26/27','Estimate',46357,'',20]),
  ]);
  assert.equal(events.length,3);
  assert(!JSON.stringify(events).includes('private'));
  const summary = summarizeEvents(events);
  assert.deepEqual(summary.venues,['Arena','Campus','Foresteria']);
  assert.equal(summary.total,180);
  assert.deepEqual(summary.months.map(m=>[m.key,m.total,m.used]),[['2026-11',160,.8],['2026-12',20,0]]);
  assert.deepEqual(summary.types,[{name:'Event',value:1}]);
});

test('Only Arena activities count, never grants or recurring offsite rentals',()=>{
  const base={venue:'Arena',name:'A',date:'2026-11-30',days:1,revenue:20};
  const s=summarizeEvents([
    {...base,type:'Other',name:'Bulgheroni grant'},
    {...base,type:'Event',venue:'Campus',days:30},
    {...base,type:'Game',revenue:null},
    {...base,type:'Event',days:3},
    {...base,type:'Rental',date:'2026-12-09'},
    {...base,type:'Birthday',date:'2026-12-11',days:.8},
  ]);
  assert.equal(s.total,100);
  assert.deepEqual(s.months.map(m=>[m.used,m.available,m.eventRevenue]),[[1,29,20],[3.8,27.2,40]]);
  assert.deepEqual(s.types.map(t=>t.name),['Game','Event','Rental','Birthday']);
});
