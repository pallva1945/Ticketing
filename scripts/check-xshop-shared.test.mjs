import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sharedSnapshot } from '../server/xshopShared.ts';
const time = '2026-12-27T15:00:00Z';
const sale = (id,status='completed') => ({ order_id:id, counted:status!=='cancelled', net:status==='refunded'?0:10,
  sale:JSON.stringify({id,status,date_created_gmt:time,total:'12',total_tax:'2',line_items:[{name:'Shirt',quantity:1,total:10,total_tax:2}]}), details:'[]' });
const read = rows => sharedSnapshot(rows,[{product:'{"id":"123"}'}],time);
test('shared reader replaces versions by ID, excludes cancellations and preserves sync time',()=>{
  const rows=[sale('1'),sale('2')];
  assert.equal(read(rows).orders.length,2);
  assert.deepEqual(read(rows).orders,read(rows).orders);
  const next=read([sale('1','refunded'),sale('2','cancelled')]);
  assert.equal(next.syncedAt,time);
  assert.equal(next.orders.length,1);
  assert.equal(next.orders[0].totalPrice,0);
  assert.equal(next.orders[0].financialStatus,'refunded');
  assert.equal(next.orders[0].customerEmail,'');
});
test('duplicates, empty and unreconciled reads cannot replace the saved snapshot',()=>{
  assert.throws(()=>read([]));
  assert.throws(()=>read([sale('1'),sale('1')]));
  assert.throws(()=>read([{...sale('1'),net:9}]));
});
