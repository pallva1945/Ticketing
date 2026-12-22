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
