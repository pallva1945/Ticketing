import assert from 'node:assert/strict';
import test, { after } from 'node:test';
import { randomBytes, createHmac } from 'node:crypto';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import express from 'express';
import { pool } from '../server/db.ts';
import { createXShopStore } from '../server/xshopStore.ts';
import { registerXShopWebhook } from '../server/xshopWebhook.ts';
import { registerFBStore, FB_IMPORT } from '../server/xshopFB.ts';
import { FB_STORE, MERCH_STORE, fbConfigured, fbRoot } from '../server/xshopConfig.ts';
import { FB_TABLES, TABLES } from '../server/xshopBigQuerySchema.ts';
import { syncFBToBigQuery } from '../server/xshopBigQuery.ts';
import { xshopStore } from '../server/xshopApi.ts';

// Synthetic orders in disposable PostgreSQL tables only. Capture actual warehouse statements
// and their parameters at the driver boundary: no test data is sent to either BigQuery store.
const prefix = `xshop_check_fb_${process.pid}_`;
const merch = createXShopStore(pool, prefix + 'm_');
const fb = createXShopStore(pool, prefix + 'f_');
const key = () => randomBytes(32).toString('hex');
const merchKey = key(), fbKey = key();
const example = {
  id: 45, number:'45', status:'completed', currency:'EUR', created_via:'xshop-pos',
  date_created_gmt:'2026-12-13T13:30:00', date_modified_gmt:'2026-12-13T13:31:00', date_paid_gmt:'2026-12-13T13:30:00',
  payment_method:'cash', payment_method_title:'Cash', customer_id:7, billing:{email:'sample@example.invalid'},
  total:'11.00',total_tax:'1.00',shipping_total:'0',shipping_tax:'0', discount_total:'0',discount_tax:'0',
  meta_data:['register','cashier','session','fan_membership'].map(k => ({key:`_xpos_${k}`, value:`test-${k}`})),
  line_items:[{id:2,product_id:8,name:'Water',sku:'W',quantity:2,subtotal:'10',subtotal_tax:'1',total:'10',total_tax:'1'}],
  refunds:[],fee_lines:[],shipping_lines:[],coupon_lines:[],
};
after(async () => { await Promise.all([merch.drop(),fb.drop()]); await pool.end(); });
async function server(t, deps) {
  const app = express();
  registerXShopWebhook(app, merch, () => {}, () => merchKey);
  const feature = registerFBStore(app,deps);
  app.use(express.json());
  const instance = app.listen(0,'127.0.0.1');
  t.after(() => instance.close());
  await once(instance,'listening');
  await feature.catchUp();
  const base = `http://127.0.0.1:${instance.address().port}`;
  const send = async (path, secret, row, delivery = 'same-delivery') => {
    const body = JSON.stringify(row);
    return (await fetch(base + path, {method:'POST', body, headers:{'content-type':'application/json',
      'x-wc-webhook-topic':'order.created','x-wc-webhook-delivery-id':delivery,
      'x-wc-webhook-signature':createHmac('sha256',secret).update(body).digest('base64')}})).status;
  };
  return {send, base, feature};
}
async function until(fn) {
  for (let n=0;n<100;n++) { if (await fn()) return; await delay(100); }
  assert.fail('Expected delivery or sync did not complete');
}

test('missing or partial F&B configuration: no F&B storage, sync or webhook; original store still accepts signed orders', async t => {
  const env = { XSHOP_FB_URL:'https://fb.example.invalid/', XSHOP_FB_CONSUMER_KEY:key(), XSHOP_FB_CONSUMER_SECRET:key(), XSHOP_FB_WEBHOOK_SECRET:fbKey };
  assert.equal(fbConfigured(env),true);
  assert.equal(fbRoot(env),'https://fb.example.invalid/wp-json/wc/v3/');
  assert.equal(fbConfigured({...env, XSHOP_FB_URL:MERCH_STORE.root}),false);
  for (const k of Object.keys(env)) assert.equal(fbConfigured({...env,[k]:undefined}),false);
  const {send,feature} = await server(t, {configured:()=>fbConfigured({}),open:()=>assert.fail('opened disabled store')});
  assert.equal(feature.connected,false);
  assert.equal(xshopStore.tables.orders,'xshop_raw_orders');
  assert.equal(TABLES.orders,'ticketing-migration.ticketing_migration.xshop_orders');
  assert.equal(TABLES.lines,'ticketing-migration.ticketing_migration.xshop_order_lines');
  assert.equal(await send(FB_STORE.webhookPath,fbKey,example),503);
  assert.equal(await send('/api/xshop/webhook',merchKey,{...example,number:'merch'}),200);
  await until(async () => (await merch.loadOrders()).length===1);
  assert.equal((await merch.loadOrders())[0].payload.number,'merch');
});

test('F&B rejects bad signatures, isolates identical IDs, and writes only the four xshop_fb_* destinations', async t => {
  const writes=[];
  const {send,base} = await server(t, {configured:()=>true,open:()=>fb,secret:()=>fbKey,admin:async req=>req.headers['x-test-admin']==='1',
    flush: store=>syncFBToBigQuery(store,async (sql,params)=>{writes.push({sql,params});})});
  assert.equal(await send(FB_STORE.webhookPath,merchKey,example),401);
  assert.equal(await send('/api/xshop/webhook',fbKey,example,'wrong'),401);
  assert.equal((await fb.loadOrders()).length,0);
  assert.equal(await send(FB_STORE.webhookPath,fbKey,example),200);
  await until(async () => writes.some(w => w.params.orders) && (await fb.counts()).dirty===0);
  assert.equal((await fb.loadOrders())[0].payload.number,'45');
  assert.equal((await merch.loadOrders())[0].payload.number,'merch');
  const {sql,params} = writes.find(w=>w.params.orders);
  assert.ok(sql.includes('INSERT INTO `'+FB_TABLES.orders+'`'));
  assert.ok(sql.includes('INSERT INTO `'+FB_TABLES.lines+'`'));
  assert.equal(params.orders.length,1);
  assert.equal(params.lines[0].product_name,'Water');
  const o = params.orders[0];
  assert.equal(o.order_id,'45');
  assert.match(o.paid_at,/13:30:00/);
  assert.equal(o.customer_email,example.billing.email);
  assert.equal(o.customer_id,'7');
  assert.equal(o.payment_method_id,'cash');
  for (const k of ['pos_register','pos_cashier','pos_session','fan_membership']) assert.equal(o[k],`test-${k.replace('pos_','')}`);
  const post = admin=>fetch(base+FB_IMPORT,{method:'POST',headers:{'content-type':'application/json','x-test-admin':admin},
    body:JSON.stringify({products:[{id:8,name:'Water',type:'simple',price:'5'}],customers:[{id:7,email:example.billing.email}],final:true})});
  assert.equal((await post('0')).status,403);
  assert.equal((await post('1')).status,200);
  const destinations=new Set();
  for (const {sql} of writes) {
    assert.doesNotMatch(sql,/finance\.|xshop_product_map|crm\.|xshop_sales_monthly/);
    for(const [,table] of sql.matchAll(/`([^`]+)`/g)) destinations.add(table);
  }
  assert.deepEqual(destinations,new Set(Object.values(FB_TABLES)));
  assert.equal((await merch.counts()).products,0);
});
