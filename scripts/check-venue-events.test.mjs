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
  assert.deepEqual(summary.months.map(m=>[m.key,m.total,m.usage]),[['2026-11',160,[.8,30,0]],['2026-12',20,[0,0,0]]]);
  assert.deepEqual(summary.types,[{name:'Rental',value:2},{name:'Event',value:1}]);
});
