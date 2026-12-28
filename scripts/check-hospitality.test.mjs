import assert from 'node:assert/strict';
import test from 'node:test';
import { loadHospitality, registerHospitality, summarizeHospitality } from '../server/hospitalityRoutes.ts';
import { csvCell } from '../src/utils/hospitality.ts';
import { BOOKS_MATCH_TOLERANCE } from '../src/utils/corpVerticals.ts';

const pass = {
  id: 'game-one',
  opponent: 'Opponent',
  date: '2026-10-01',
  competition: 'LBA',
  area: 'Corporate',
  sell: 'Sponsor',
  value: 20,
  category: 'Contract',
  company: 'Example Ltd',
  name: 'Sensitive Guest',
  email: 'hidden@example.invalid',
  phone: '123456789',
  loadedAt: '2026-10-01T11:00:00Z',
};
const sample = {
  passes: [pass, { ...pass, area: 'Panorama', value: 0, sell: 'Giveaway' }],
  accounts: [
    {
      company: pass.company,
      sponsor: true,
      passes: 2,
      paid: 1,
      giveaways: 1,
      revenue: 20,
      games: 1,
      guests: 1,
      areas: 'Corporate, Panorama',
    },
  ],
  ledger: [{ id: pass.id, amount: 20 }],
};

test('GameDay guard rechecks every request, including cache hits and admin downgrades', async () => {
  let route,
    loads = 0,
    allowed = true,
    signed = false,
    broken = false;
  const user = { id: 1, role: 'admin', access_level: 'limited', status: 'active' };
  registerHospitality(
    {
      get(path, fn) {
        assert.equal(path, '/api/hospitality/bigquery');
        route = fn;
      },
    },
    {
      authenticateUser: () => (signed ? { email: 'test@example.invalid' } : null),
      getUserByEmail: async () => user,
      getUserPermissions: async () => (allowed ? ['gameday'] : []),
      loadHospitality: async () => {
        loads++;
        if (broken) throw Error();
        return sample;
      },
    },
  );
  async function request(status = 200, query = {}) {
    let code = 200,
      body,
      cache;
    await route(
      { query },
      {
        set(k, v) {
          if (k === 'Cache-Control') cache = v;
        },
        status(s) {
          code = s;
          return this;
        },
        json(v) {
          body = JSON.parse(JSON.stringify(v));
        },
      },
    );
    assert.equal(code, status);
    assert.equal(cache, 'private, no-store');
    return body;
  }
  await request(401);
  signed = true;
  assert.equal((await request()).guests[0].name, pass.name);
  user.role = 'user';
  user.access_level = 'full';
  assert.equal((await request()).guests[0].email, pass.email);
  user.access_level = 'limited';
  const limited = await request(200, { personal: 'true', area: 'Panorama' });
  assert.ok(!('guests' in limited));
  assert.equal(limited.guestCount, 1);
  assert.equal(limited.companies[0].company, pass.company);
  const serialized = JSON.stringify(limited);
  for (const v of [pass.name, pass.email, pass.phone]) assert.ok(!serialized.includes(v));
  assert.doesNotMatch(
    serialized,
    /"(?:user_\w+|buyer_\w+|name|email|phone|address|dob|cell|seat|note|ticket_uid)":/i,
  );
  assert.equal(limited.games[0].listTotal, 20);
  assert.equal(limited.games[0].revenue, 0);
  assert.equal(limited.companies[0].giveaways, 1);
  assert.equal(loads, 1);
  allowed = false;
  await request(403);
  user.role = 'admin';
  user.status = 'inactive';
  await request(403);
  user.status = 'active';
  user.expires_at = '2020-01-01';
  await request(403);
  user.expires_at = null;
  await request(200, { refresh: '1' });
  assert.equal(loads, 2);
  broken = true;
  assert.equal((await request(503, { refresh: '1' })).totals, undefined);
});
test('formula-safe CSV preserves separators, quotes and multiline values', () => {
  for (const value of ['+1', ' -1', '@ref', '=1', '\tcmd', '\ncmd']) assert.ok(csvCell(value).startsWith(`"'`));
  assert.equal(csvCell('a;"b"\nc'), '"a;""b""\nc"');
});
let live;
async function snapshot() {
  try {
    return await (live ??= loadHospitality());
  } catch {
    throw Error('EU hospitality data unavailable');
  }
}
const sum = (rows) => rows.reduce((a, r) => a + r.revenue, 0);
test('live list, game, breakdown and account totals reconcile, including filtered scope', async () => {
  const s = await snapshot();
  const d = summarizeHospitality(s, {}, false);
  assert.ok(!('guests' in d));
  const total = s.passes.reduce((a, r) => a + r.value, 0);
  assert.equal(d.totals.passes, s.passes.length);
  assert.equal(d.totals.paid, s.passes.filter((p) => p.value > 0).length);
  assert.equal(d.totals.giveaways, s.passes.filter((p) => p.value === 0).length);
  assert.ok(Math.abs(d.totals.revenue - total) < 0.005);
  for (const rows of [d.games, d.areas, d.sells, d.categories]) {
    assert.equal(
      rows.reduce((a, r) => a + r.passes, 0),
      s.passes.length,
    );
    assert.ok(Math.abs(sum(rows) - total) < 0.005);
  }
  for (const g of d.games) {
    for (const sub of [g.areas, g.sells]) assert.ok(Math.abs(sum(sub) - g.revenue) < 0.005);
  }
  const assigned = s.passes.filter((p) => p.company);
  assert.equal(
    d.companies.reduce((a, r) => a + r.passes, 0),
    assigned.length,
  );
  assert.ok(Math.abs(sum(d.companies) - assigned.reduce((a, r) => a + r.value, 0)) < 0.01);
  const p = s.passes[0];
  const filtered = summarizeHospitality(
    s,
    { game: p.id, competition: p.competition, area: p.area, sell: p.sell },
    true,
  );
  const expected = s.passes.filter(
    (x) => x.id === p.id && x.area === p.area && x.sell === p.sell && x.competition === p.competition,
  );
  assert.equal(filtered.totals.passes, expected.length);
  assert.equal(filtered.guestCount, filtered.guests.length);
  console.log(
    'Pass totals',
    d.totals,
    'games',
    d.games.length,
    'companies',
    d.companies.length,
    'distinct guests',
    d.guestCount,
  );
});
test('whole-game hospitality vs gameday_db by Game_ID: differences must be under €5', async () => {
  const s = await snapshot();
  const d = summarizeHospitality(s, {}, false);
  const differences = [];
  for (const game of d.games) {
    const expected = s.passes.filter((p) => p.id === game.id).reduce((n, p) => n + p.value, 0);
    assert.ok(Math.abs(expected - game.listTotal) < 0.005);
    const refs = s.ledger.filter((r) => r.id === game.id);
    assert.equal(game.gameDay, refs.length === 1 ? refs[0].amount : null);
    if (game.gameDay == null || Math.abs(expected - game.gameDay) >= BOOKS_MATCH_TOLERANCE)
      differences.push(
        `${game.date} ${game.opponent}: list ${expected.toFixed(2)}, GameDay ${game.gameDay ?? 'missing'}`,
      );
  }
  assert.equal(differences.length, 0, differences.join('\n'));
});

import { parseLive, liveSnapshot } from '../server/hospitalityLive.ts';
import { registerLive } from '../server/hospitalityLiveRoutes.ts';

const during = new Date('2026-12-23T19:45:00Z');
function liveFixture() {
  const common = ['game_id','gm_date','gm','company','user_full_name','wristband','vip_area'];
  const guest = (band, area='Corporate') => ['a','23/12/2026','Demo','Company A','Private guest '+band,band,area];
  const scan = (band, time, event, area, received = time) => [time,event,...guest(band,area),band==='B'?'':'id'+band,received,'Private seat'];
  return parseLive([
    ['scan_time','event',...common,'hospitality_id','received_at','seat'],
    scan('A','20:30:00','in','Panorama','23/12/2026 20:31:00'),
    scan('A','20:00:00','arrivo','Corporate','20:33:00'),
    scan('B','20:12:00','in','Panorama'),
    scan('C','20:00:00','arrivo'), scan('C','20:05:00','in'), scan('C','20:15:00','out'),
    scan('D','20:11:00','arrivo'),
  ],[common,guest('A'),guest('B','Panorama'),guest('C'),guest('D'),guest('','Skybox'),
    ['b','27/12/2026','Next game','Company B','Other person','A','VIP Lounge']]);
}
test('Live: last scan, not upload order; actual room, wristband fallback, arrival and exit',()=>{
  const x=liveSnapshot(liveFixture(),'',true,new Date('2026-12-22T23:10:00Z'));
  assert.equal(x.game.id,'a');
  assert.equal(x.games[0].id,'b');
  assert.deepEqual(x.totals,{expected:4,inVip:2,inArena:2,notArrived:0,extras:0});
  assert.equal(x.rooms.Corporate.expected,3);
  assert.equal(x.rooms.Corporate.inside,0);
  assert.equal(x.rooms.Panorama.expected,1);
  assert.equal(x.rooms.Panorama.inside,2);
  assert.deepEqual(x.rooms.Panorama.people.map(p=>p.name),['Private guest A','Private guest B']);
  assert.equal(x.rooms.Panorama.people[0].enteredAt,'2026-12-23T19:30:00.000Z');
  assert.equal(x.lastScanAt,'2026-12-23T19:33:00.000Z');
  const next=liveSnapshot(liveFixture(),'b',false);
  assert.equal(next.lastScanAt,null);
  assert.equal(next.notArrived.count,1);
});
test('Live: guarded on cache hits, restricted company counts only, access error names viewer',async t=>{
  t.mock.timers.enable({apis:['Date'],now:+during});
  let handler,loads=0,allowed=true,broken=false;
  const user={id:1,role:'admin',status:'active'};
  const setup=()=>registerLive({get(path,fn){assert.equal(path,'/api/hospitality/live');handler=fn}}, {
    authenticateUser:()=>({email:'test@example.invalid'}),getUserByEmail:async()=>user,
    getUserPermissions:async()=>allowed?['gameday']:[],sheetViewerEmail:async()=>'viewer@example.invalid',
    readLive:async()=>{loads++;if(broken)throw Object.assign(Error(),{code:403});return liveFixture()},
  });
  const get=()=>handler({query:{game_id:'a'}},{set(k,v){assert.equal(v,'private, no-store')},status(){return this},json(v){return v},sendStatus(s){return s}});
  setup();assert.equal((await get()).rooms.Panorama.people.length,2);
  user.role='user';const limited=await get();assert.equal(loads,1);
  assert.doesNotMatch(JSON.stringify(limited),/Private|people|seat|enteredAt|wristband|hospitality_id/);
  assert.deepEqual(limited.rooms.Panorama.companies,[{company:'Company A',count:2}]);
  allowed=false;assert.equal(await get(),403);
  user.access_level='full';assert.equal((await get()).arena.people.length,2);
  broken=true;setup();assert.match((await get()).message,/viewer@example.invalid/);
});

test('Live seat join is scoped to game and hospitality ID, and only available to personal access',()=>{
 const raw=liveFixture();
 raw.passes=[{game_id:'a',hospitality_id:'idA',uid:'crm001',seat:'wrong label'},
 {game_id:'b',hospitality_id:'idA',uid:'other',seat:'other seat'},
 {game_id:'a',hospitality_id:'idC',uid:'',seat:'fallback seat'},
 {game_id:'a',hospitality_id:'idE',uid:'crm005',seat:'empty seat'}];
 const x=liveSnapshot(raw,'a',true,during);
 assert.equal(x.seats.length,3);
 assert.equal(x.rooms.Panorama.people[0].uid,'crm001');
 assert.deepEqual(x.seats[0],{source:'premium',uid:'crm001',seat:'wrong label',arrival:'2026-12-23T19:00:00.000Z',room:'Panorama',since:'2026-12-23T19:30:00.000Z',entries:1,status:'in'});
 assert.equal(x.seats[1].status,'arena');assert.equal(x.seats[1].entries,1);
 assert.equal(x.seats[2].status,'absent');
 assert.doesNotMatch(JSON.stringify(liveSnapshot(raw,'a',false)),/crm001|wrong label|seat|Private/);
});

import {loadMap} from './seat-map-harness.mjs';
test('Seat map: UID wins over text, no fallback on unknown UID, list click and Live off',async()=>{
 const {run,nodes}=await loadMap('26-27',[{uid:'ticket',seat_old:'GALLERIA C Posto 178',Gm_Date_time:'12/10/2026',sell:'CORP',name:'Buyer',user_name:'Holder'},{uid:'regular',seat_old:'GALLERIA C Posto 179',Gm_Date_time:'12/10/2026',sell:'CORP'}],{gameId:'a',gm:'Test',season:'26-27',date:'2026-10-12',occupied:2,sellable:5604});
 run('stage.clientWidth=780;cv.clientHeight=620;resize();k=0.26;tx=-481;ty=-201');
 const camera=()=>run('JSON.stringify([k,tx,ty])');
 const initial=camera();
 const before=run('JSON.stringify([occ,cols,sold,capacityForSelection])');
 const person={uid:'ticket',seat:'GALLERIA C Posto 179',status:'in',room:'Panorama',entries:2};
 const empty={count:0,people:[]};
 const room={...empty,expected:0,inside:0,remaining:empty,listed:empty};
 const data={success:true,game:{id:'a'},rooms:{Skybox:room,'VIP Lounge':room,
   Panorama:{...room,people:[person],count:1,inside:1},
   Corporate:{...room,expected:1,listed:{people:[person],count:1},remaining:{people:[person],count:1}}},
   totals:{inVip:1,inArena:0,notArrived:0,expected:1,extras:0},lastScanAt:new Date().toISOString(),
   generatedAt:new Date().toISOString(),seats:[person,{uid:'unknown',seat:'GALLERIA C Posto 179',status:'arena'},{uid:'',seat:'GALLERIA C Posto 180',status:'absent'}]};
 run(`fetch=async()=>({ok:true,json:async()=>(${JSON.stringify(data)})})`);
 nodes.liveSwitch.checked=true;nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
 assert.equal(camera(),initial,'Live switch preserves the manual viewport');
 const info=i=>run(`(()=>{const lines=[];live.tooltip(${i},lines);return lines.find(x=>x[0]==="Stato")?.[1]})()`);
 assert.equal(run(`(()=>{const lines=[];live.tooltip(0,lines);return lines.find(x=>x[0]==='VIP:')?.[1]})()`),'Corporate','VIP is the assigned room, not the scan room');
 assert.equal(run(`(()=>{const lines=[];live.tooltip(1,lines);return lines.flat().join(' ')})()`),'VIP: No');
 assert.equal(info(0),'In VIP');assert.equal(info(1),undefined);assert.equal(info(2),'Non arrivati');
 nodes.liveWest.children[1].onclick();assert.equal(camera(),initial,'map room');assert.equal(nodes.liveDirectory.children[2].disabled,false);nodes.liveDirectory.children[2].onclick();assert.equal(run('live.highlight'),0);
 assert.equal(camera(),initial,'guest highlight');
 run('stage.clientWidth=755;cv.clientHeight=480;resize()');
 assert.equal(camera(),initial,'panel resizing does not refit the map');
 nodes.liveSwitch.checked=false;nodes.liveSwitch.onchange();assert.equal(info(0),undefined);
 assert.equal(camera(),initial,'Live off');
 assert.equal(run('JSON.stringify([occ,cols,sold,capacityForSelection])'),before);
});

test('Premium: Liste counts stay static; presence includes unlisted walk-ins and shows remaining guests',()=>{
 const data=liveFixture();
 // B is a wristband-only walk-in. A visits Panorama instead of Corporate.
 data.scans.find(s=>s.wristband==='B').walk_in='yes';
 data.passes=['A','C','D','E','F'].map((letter,i)=>({game_id:'a',hospitality_id:'id'+letter,uid:'ticket'+letter,seat:'seat'+letter,user_full_name:'Private '+letter,company:'Host',vip_area:['Corporate','Panorama','Panorama','Skybox','VIP Lounge'][i]}));
 const off=liveSnapshot(data,'a',true,new Date(),true),on=liveSnapshot(data,'a',true,during);
 for(const [name,n] of Object.entries({Corporate:1,Panorama:2,Skybox:1,'VIP Lounge':1})){
   assert.equal(off.rooms[name].listed.count,n);assert.equal(off.rooms[name].expected,n);
   assert.equal(on.rooms[name].expected,n);
   assert.ok(on.rooms[name].inside<=n+(name==='Panorama'?1:0));
 }
 assert.equal(off.rooms.Corporate.listed.people[0].name,'Private A');
 assert.equal(off.seats,undefined);
 assert.equal(on.rooms.Panorama.inside,2);
 assert.equal(on.rooms.Corporate.remaining.people[0].room,'Panorama');
 assert.equal(on.rooms.Panorama.remaining.people.filter(p=>p.status==='arena').length,2);
 assert.equal(on.totals.inVip+on.totals.inArena+on.totals.notArrived,on.totals.expected);
 assert.equal(on.totals.extras,1);
 assert.ok(on.seats.every(p=>p.source==='premium'));
 const restricted=liveSnapshot(data,'a',false,new Date(),true);
 assert.deepEqual(restricted.rooms.Panorama.listed.companies,[{company:'Host',count:2}]);
 assert.doesNotMatch(JSON.stringify(restricted),/Private|seat|ticket|uid|enteredAt/);
});

test('Premium side panel: static list click highlights the seat without live colours or polling',async()=>{
 const {run,nodes}=await loadMap('26-27',[{uid:'ticket',seat_old:'GALLERIA C Posto 178',Gm_Date_time:'12/10/2026',sell:'CORP'},{uid:'regular',seat_old:'GALLERIA C Posto 179',Gm_Date_time:'12/10/2026',sell:'CORP'}],{gameId:'a',gm:'Test',season:'26-27',date:'2026-10-12',occupied:2,sellable:5604});
 const response={success:true,game:{id:'a'},rooms:{Corporate:{expected:1,listed:{count:1,people:[{uid:'ticket',name:'Guest',company:'Host',seat:'Seat 178'}]}}}};
 run(`let calls=[],timers=0;setInterval=()=>timers++;fetch=async url=>{calls.push(url);return {ok:true,json:async()=>(${JSON.stringify(response)})}}`);
 nodes.liveSwitch.checked=false;nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
 assert.equal(run('calls.length'),1);assert.match(run('calls[0]'),/mode=list/);assert.equal(run('timers'),0);
 run('k=0.31;tx=-821;ty=-506');
 const button=nodes.premiumRooms.children[0];assert.equal(button.children[1].textContent,1);button.onclick();
 assert.ok(run('k===0.31&&tx===-821&&ty===-506'));
 const item=nodes.liveDirectory.children[1];assert.equal(item.children.length,3);item.onclick();assert.equal(run('live.highlight'),0);
 assert.ok(run('k===0.31&&tx===-821&&ty===-506'));
 assert.equal(run('live.active'),false);
 assert.equal(run('(()=>{const lines=[];live.tooltip(0,lines);return lines.flat().join(" ")})()'),'VIP: Corporate');
 assert.equal(run('(()=>{const lines=[];live.tooltip(1,lines);return lines.flat().join(" ")})()'),'VIP: No');
 assert.equal(run('(()=>{const lines=[];live.tooltip(2,lines);return lines.length})()'),0);
 nodes.liveDirectory.children[0].children[0].onclick();
 assert.equal(run('live.highlight'),-1);
 assert.ok(run('k===0.31&&tx===-821&&ty===-506'));
 response.rooms.Corporate.listed={count:1,companies:[{company:'Host',count:1}]};
 run(`fetch=async()=>({ok:true,json:async()=>(${JSON.stringify(response)})})`);
 nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
 assert.equal(run('(()=>{const lines=[];live.tooltip(0,lines);return lines.flat().join(" ")})()'),'VIP: —','restricted company totals cannot expose VIP by seat');
});

test('Premium Live filters combine statuses, retain selection and only highlight visible guests', async () => {
  const data = liveFixture();
  const bands = ['A','C','D','E'];
  const tickets = bands.map((uid,i) => ({uid, seat_old:`GALLERIA C Posto ${178+i}`, Gm_Date_time:'12/10/2026', sell:'CORP'}));
  data.passes = tickets.map(({uid,seat_old}) => ({game_id:'a', hospitality_id:'id'+uid, uid, seat:seat_old,
    user_full_name:uid, company:'Host', vip_area:'Corporate'}));
  const {run,nodes} = await loadMap('26-27',tickets,{gameId:'a',gm:'Test',season:'26-27',date:'2026-10-12',occupied:4,sellable:5604});
  const mock = (personal) => {
    const snapshot = liveSnapshot(data,'a',personal,during);
    run(`fetch=async()=>({ok:true,json:async()=>(${JSON.stringify({...snapshot,success:true})})})`);
  };
  mock(true);
  run('let poll;setInterval=fn=>{poll=fn};k=0.23;tx=-22;ty=-321');
  nodes.liveSwitch.checked=true;
  nodes.liveSwitch.onchange();
  await new Promise(r=>setImmediate(r));
  nodes.premiumRooms.children[0].onclick();
  const list = () => nodes.liveDirectory.children;
  const chips = () => list()[1].children;
  const click = n => chips()[n].onclick();
  const names = () => list().filter(node=>node.className==='livePerson').map(node=>node.children[0].textContent).sort().join('');
  const highlights = () => run(`(()=>{let n=0;live.drawHighlights({save(){},restore(){},beginPath(){},stroke(){},arc(){n++},moveTo(){}},5);return n})()`);
  assert.equal(chips().map(node=>node.textContent).join('|'),'Tutti (4)|In VIP (1)|Nello stadio (2)|Non arrivati (1)');
  assert.equal(names(),'ACDE');
  click(1); // A is assigned Corporate but inside Panorama.
  assert.equal(names(),'A');assert.equal(highlights(),1);
  click(2);assert.equal(names(),'ACD');assert.equal(highlights(),3);
  nodes.liveWest.children[1].onclick();
  assert.equal(names(),'APrivate guest B');
  nodes.premiumRooms.children[0].onclick();
  assert.equal(names(),'ACD');
  data.scans = data.scans.filter(scan=>scan.wristband!=='D');
  mock(true);await run('poll()');
  assert.equal(names(),'AC');assert.equal(highlights(),2);
  click(1);assert.equal(names(),'C');
  click(2);assert.equal(names(),'ACDE');
  click(3);assert.equal(names(),'DE');
  click(0);assert.equal(names(),'ACDE');
  mock(false);await run('poll()');
  const counts = () => list().filter(n=>n.className==='liveRow').map(n=>n.children[0].textContent).join(',');
  assert.equal(names(),'');assert.equal(counts(),'4');assert.equal(highlights(),0);
  click(1);assert.equal(counts(),'1');click(2);assert.equal(counts(),'2');
  assert.ok(run('k===0.23&&tx===-22&&ty===-321'));
  mock(true);nodes.liveSwitch.checked=false;nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
  assert.equal(names(),'ACDE');assert.ok(!list().some(n=>n.className==='presenceFilters'));
});

test('Live route: failed refresh keeps last good snapshot, shares requests and rechecks permissions',async t=>{
  t.mock.timers.enable({apis:['Date'],now:+during});
  let now=Date.now(), handler, loads=0, result=liveFixture();
  t.mock.method(Date,'now',()=>now);
  const user={id:1,role:'admin',status:'active'};
  registerLive({get(_,fn){handler=fn}}, {
    authenticateUser:()=>({email:'test@example.invalid'}),getUserByEmail:async()=>user,
    getUserPermissions:async()=>['gameday'], readLive:async()=>{
      loads++;await new Promise(r=>setImmediate(r));if(!result)throw Error('timeout');return result;
    },
  });
  const get=()=>handler({query:{game_id:'a'}},{set(){},status(){return this},json(v){return v}});
  const [first,same]=await Promise.all([get(),get()]);
  assert.equal(first.success,true);assert.deepEqual(first,same);assert.equal(loads,1);
  now+=9000;await get();assert.equal(loads,1);
  now+=1100;result=null;
  const [stale,other]=await Promise.all([get(),get()]);
  assert.equal(loads,2);assert.deepEqual(stale,first);assert.deepEqual(other,first);
  user.role='user';result={...liveFixture(),scans:[]};now+=11000;
  const restricted=await get();assert.equal(restricted.generatedAt,first.generatedAt);
  assert.deepEqual(restricted.totals,first.totals);assert.doesNotMatch(JSON.stringify(restricted),/people|Private|seat|wristband/);
  result=liveFixture();now+=11000;result.scans.push({...result.scans[0],event:'out',scan_time:'21:02:00'});
  assert.equal((await get()).totals.inVip,1);
});

test('Live map: failed refresh keeps last good snapshot, counters, selected chips, list and camera',async()=>{
  const {run,nodes}=await loadMap('26-27',[],{gameId:'a',gm:'Test',season:'26-27',date:'2026-10-12',occupied:1,sellable:5604});
  const data=liveSnapshot(liveFixture(),'a',true,during,false,'',new Date());
  run(`let poll,clockNow=Date.now(),calls=0,resolve;Date.now=()=>clockNow;
    setInterval=fn=>{poll=fn};let response=${JSON.stringify({success:true,...data})};
    fetch=async()=>({ok:true,json:async()=>response});k=0.21;tx=-182;ty=-991`);
  nodes.liveSwitch.checked=true;nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
  nodes.liveWest.children[1].onclick();nodes.liveDirectory.children[1].children[1].onclick();
  const stamp=nodes.liveStamp.textContent, first=[...nodes.liveDirectory.children], numbers=[...nodes.liveTotals.children];
  const stable=()=>{
    assert.equal(nodes.liveDirectory.hidden,false);
    first.forEach((node,i)=>assert.equal(nodes.liveDirectory.children[i],node));
    numbers.forEach((node,i)=>assert.equal(nodes.liveTotals.children[i],node));
    assert.equal(first[1].children[1].getAttribute('aria-pressed'),'true');
    assert.ok(run('k===0.21&&tx===-182&&ty===-991'));
  };
  run('fetch=()=>{calls++;return new Promise(r=>resolve=r)};poll();poll()');
  assert.equal(run('calls'),1);stable();
  run('resolve({ok:false,status:503,json:async()=>({})})');await new Promise(r=>setImmediate(r));
  stable();assert.equal(nodes.liveStamp.textContent,stamp);
  await run('clockNow+=25000;fetch=async()=>({ok:true,json:async()=>({...response,rooms:{}})});poll()');
  assert.doesNotMatch(nodes.liveWarning.textContent,/ritardo/);stable();
  await run('clockNow+=40000;fetch=async()=>{throw Error("timeout")};poll()');
  assert.match(nodes.liveWarning.textContent,/ritardo/);assert.equal(nodes.liveStamp.textContent,stamp);stable();
  await run('response.generatedAt=new Date(clockNow).toISOString();fetch=async()=>({ok:true,json:async()=>response});poll()');
  stable();assert.notEqual(nodes.liveStamp.textContent,stamp);assert.doesNotMatch(nodes.liveWarning.textContent,/ritardo/);
});

test('Ticket background refresh preserves camera, search and Live selection', async () => {
  const {run,nodes}=await loadMap('26-27',[],{gameId:'a',gm:'Test',season:'26-27',date:'2026-10-12',occupied:0,sellable:5604});
  const snapshot=liveSnapshot(liveFixture(),'a',true,during);
  run(`const originalFetch=fetch;fetch=async url=>url.includes('/hospitality/')?{ok:true,json:async()=>(${JSON.stringify({...snapshot,success:true})})}:originalFetch(url)`);
  nodes.liveSwitch.checked=true;nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
  nodes.liveWest.children[1].onclick();nodes.liveDirectory.children[1].children[1].onclick();
  const chip=nodes.liveDirectory.children[1].children[1];
  run(`k=.32;tx=-43;ty=-189;document.getElementById('q').value='test';load([allGames[0]],true)`);
  await new Promise(r=>setImmediate(r));
  assert.ok(run('k===.32 && tx===-43 && ty===-189 && live.active && !ongoing'));
  assert.equal(nodes.q.value,'test');
  assert.equal(nodes.liveDirectory.children[1].children[1],chip);
  assert.equal(chip.getAttribute('aria-pressed'),'true');
});

function scannerRoster() {
  const data = liveFixture();
  data.passes = ['A','C','D','E','F'].map(id => ({
    game_id:'a', hospitality_id:'id'+id, uid:'seat'+id, gm_time:'19.30',
    vip_area: ['D','F'].includes(id) ? 'Skybox' : 'Corporate',
  }));
  return data;
}

test('Live Skybox is assignment only; its scanned guest counts in the actual room', () => {
  const data = scannerRoster();
  data.scans.push({...data.scans.at(-1), event:'in', vip_area:'VIP Lounge', scan_time:'20:20:00'});
  const v = liveSnapshot(data,'a',true,during);
  assert.deepEqual(v.totals,{expected:3,inVip:1,inArena:1,notArrived:1,extras:1});
  assert.equal(v.rooms.Skybox.listed.count,2);
  assert.equal(v.rooms['VIP Lounge'].inside,1);
  assert.equal(v.skyboxScanned,1);
  assert.equal(v.notArrived.count,1);
  const off = liveSnapshot(data,'a',true,during,true);
  assert.equal(off.rooms.Skybox.expected,2);
  assert.equal(off.totals,undefined);
});

test('Live extras count wristbands once, show company, and merge when linked', () => {
  const data = scannerRoster();
  const band = data.scans.find(r=>r.wristband==='B');
  data.scans.push({...band,walk_in:'si',scan_time:'20:13:00'},
    {...band,wristband:'anon',user_full_name:'',event:'arrivo'});
  const v = liveSnapshot(data,'a',true,during);
  assert.equal(v.totals.extras,2);
  assert.equal(v.rooms.Panorama.inside,2);
  assert.equal(v.rooms.Panorama.people.find(p=>p.extra).company,'Company A');
  const limited = liveSnapshot(data,'a',false,during);
  assert.equal(limited.rooms.Panorama.companies[0].extras,1);
  assert.doesNotMatch(JSON.stringify(limited),/people|Private|seat|wristband/);
  data.scans.push({...band,hospitality_id:'idE',event:'arrivo',scan_time:'20:01:00'});
  const linked = liveSnapshot(data,'a',true,during);
  assert.equal(linked.totals.extras,1);
  assert.equal(linked.totals.inVip,2);
  assert.equal(linked.totals.notArrived,0);
});

test('Live closes strictly after three hours or at Rome midnight, never invents an exit', () => {
  const data = scannerRoster();
  const at = (iso,tip='')=>liveSnapshot(data,'a',true,new Date(iso),false,tip);
  assert.equal(at('2026-12-23T21:30:00Z').closed,false);
  const final = at('2026-12-23T21:30:01Z');
  assert.equal(final.closed,true);
  assert.deepEqual(final.totals,{expected:3,inVip:0,inArena:2,notArrived:1,extras:1});
  assert.ok(Object.values(final.rooms).every(r=>r.inside===0));
  const guest = final.seats.find(p=>p.uid==='seatA');
  assert.equal(guest.status,'arena');assert.equal(guest.entries,1);
  assert.equal(guest.since,null);assert.equal(guest.room,null);
  assert.equal(guest.minutesInVip,undefined);
  assert.equal(at('2026-12-23T22:59:59Z','23/12/2026 22.00.00').closed,false);
  assert.equal(at('2026-12-23T23:00:00Z','23/12/2026 22.00.00').closed,true);
});

test('Live map labels extras, Skybox and final attendance without moving the camera',async()=>{
  const {run,nodes}=await loadMap('26-27',[],{gameId:'a',gm:'Test',season:'26-27',date:'2026-10-12',occupied:0,sellable:5604});
  const data=scannerRoster();
  const reply=now=>JSON.stringify({success:true,...liveSnapshot(data,'a',true,now)});
  run(`let poll,response=${reply(during)}; setInterval=f=>poll=f; fetch=async()=>({ok:true,json:async()=>response});k=.33;tx=-34;ty=12`);
  nodes.liveSwitch.checked=true;nodes.liveSwitch.onchange();await new Promise(r=>setImmediate(r));
  const sky=nodes.liveWest.children[0];
  assert.equal(sky.children[1].textContent,2);assert.equal(sky.children[2].textContent,'Senza scanner');
  sky.onclick();assert.equal(nodes.liveDirectory.children.length,3);
  nodes.liveWest.children[1].onclick();
  assert.ok(nodes.liveDirectory.children.some(n=>n.className==='livePerson'&&n.children[3].textContent.startsWith('Extra ·')));
  await run(`response=${reply(new Date('2026-12-24T00:00:00Z'))};poll()`);
  assert.equal(nodes.liveStamp.textContent,'Partita conclusa');assert.equal(nodes.liveWarning.hidden,true);
  const visible=nodes.liveTotals.children.filter(r=>!r.hidden).map(r=>r.children[1].textContent);
  assert.deepEqual(visible,[2,1,3,1]);
  assert.ok(run('k===.33&&tx===-34&&ty===12'));
});
