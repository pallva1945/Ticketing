import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { registerBookkeepingRoutes } from '../server/bookkeepingRoutes.ts';
import { resolveGrantedPages, impliedPages, BOOKKEEPING_PAGE } from '../server/bookkeepingAccess.ts';
import { buildWhere, buildListQuery, buildReviewInsert, parseFilters, toCsv, BK_STATUS_VIEW } from '../server/bookkeepingQuery.ts';

// Synthetic users only.
const USERS = {
  'admin@example.invalid': { id: 1, email: 'admin@example.invalid', role: 'admin', access_level: 'full', status: 'active', is_external: false, perms: ['hub', 'cost', 'pnl'] },
  'full@example.invalid': { id: 2, email: 'full@example.invalid', role: 'user', access_level: 'full', status: 'active', is_external: false, perms: ['hub', 'revenue', 'cost'] },
  'granted@example.invalid': { id: 3, email: 'granted@example.invalid', role: 'user', access_level: 'partial', status: 'active', is_external: false, perms: ['hub', 'bookkeeping'] },
  'external@example.invalid': { id: 4, email: 'external@example.invalid', role: 'user', access_level: 'partial', status: 'active', is_external: true, perms: ['bookkeeping'] },
  'expired@example.invalid': { id: 5, email: 'expired@example.invalid', role: 'user', access_level: 'partial', status: 'active', is_external: false, expires_at: '2020-01-01', perms: ['bookkeeping'] },
  'revoked@example.invalid': { id: 6, email: 'revoked@example.invalid', role: 'user', access_level: 'partial', status: 'revoked', is_external: false, perms: ['bookkeeping'] },
};

function makeStore() {
  const calls = [];
  const row = { movement_key: 'k1', description: 'SYNTHETIC', review_status: 'unreviewed', reviewed_by: null, debit: 10, credit: 0, amount_booked: 10 };
  return {
    calls,
    list: async (...a) => { calls.push(['list', ...a]); return [row]; },
    totals: async () => ({ n: 1, debit: 10, credit: 0 }),
    summary: async scope => { calls.push(['summary', scope]); return [{ booked_month: '2026-07', review_status: 'unreviewed', n: 3 }]; },
    facets: async () => ({ companies: [] }),
    movement: async key => ({ movement: key === 'k1' ? row : null, lines: [], reviews: [] }),
    existingKeys: async keys => keys.filter(k => k.startsWith('k')),
    insertReviews: async (...a) => { calls.push(['insert', ...a]); return a[0].length; },
    exportRows: async () => [row],
  };
}

async function withApp(fn, store = makeStore()) {
  const app = express();
  app.use(express.json());
  registerBookkeepingRoutes(app, {
    store,
    // The session token claims bookkeeping for everyone: the server must ignore it and use the database.
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['bookkeeping'], accessLevel: 'full' } : null),
    getUserByEmail: async email => USERS[email] ?? null,
    getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [],
    getUserNamesByEmails: async () => ({}),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try { await fn(base, store); } finally { server.close(); }
}

const get = (base, path, user) => fetch(base + path, { headers: user ? { 'x-test-user': user } : {} });

test('permission matrix: bookkeeping is never implied by admin or full access', async () => {
  await withApp(async base => {
    const expect = { 'admin@example.invalid': 403, 'full@example.invalid': 403, 'granted@example.invalid': 200, 'external@example.invalid': 403, 'expired@example.invalid': 403, 'revoked@example.invalid': 403 };
    for (const path of ['/api/bookkeeping/access', '/api/bookkeeping/movements', '/api/bookkeeping/summary', '/api/bookkeeping/movements/k1', '/api/bookkeeping/export.csv', '/api/bookkeeping/facets']) {
      assert.equal((await get(base, path)).status, 401, `${path} anonymous`);
      for (const [user, status] of Object.entries(expect)) {
        const res = await get(base, path, user);
        assert.equal(res.status, status, `${path} as ${user}`);
        assert.match(res.headers.get('cache-control') ?? '', /no-store/);
      }
    }
    const post = await fetch(`${base}/api/bookkeeping/reviews`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'admin@example.invalid' }, body: JSON.stringify({ keys: ['k1'], action: 'review' }) });
    assert.equal(post.status, 403);
  });
});

test('grants: full access implies every page except bookkeeping; externals can never hold it', () => {
  const all = ['hub', 'cost', BOOKKEEPING_PAGE];
  assert.deepEqual(impliedPages(all), ['hub', 'cost']);
  assert.deepEqual(resolveGrantedPages(all, 'full', all, { external: false }).sort(), ['bookkeeping', 'cost', 'hub']);
  assert.deepEqual(resolveGrantedPages(all, 'full', ['hub'], { external: false }).sort(), ['cost', 'hub']);
  assert.deepEqual(resolveGrantedPages(all, 'full', all, { external: true }).sort(), ['cost', 'hub']);
  assert.deepEqual(resolveGrantedPages(all, 'partial', ['hub', 'bookkeeping', 'bogus'], { external: true }), ['hub']);
  assert.deepEqual(resolveGrantedPages(all, 'partial', ['bookkeeping'], { external: false }), ['bookkeeping']);
});

test('review insert reads the treatment hash server-side and ignores any client hash', async () => {
  const built = buildReviewInsert(['k1', 'k2'], 'reviewed', 'granted@example.invalid', 'ok');
  assert.match(built.query, /SELECT m\.movement_key, @status, m\.treatment_hash, @reviewer/);
  assert.match(built.query, new RegExp(`FROM ${BK_STATUS_VIEW.replace(/[.`-]/g, '\\$&')} m`));
  assert.match(built.query, /^INSERT INTO /);
  assert.doesNotMatch(built.query, /UPDATE|DELETE/);
  assert.deepEqual(Object.keys(built.params).sort(), ['comment', 'keys', 'reviewer', 'status']);

  await withApp(async (base, store) => {
    const res = await fetch(`${base}/api/bookkeeping/reviews`, {
      method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'granted@example.invalid' },
      body: JSON.stringify({ keys: ['k1', 'k2'], action: 'review', treatment_hash: 'FORGED', reviewed_by: 'someone@else', comment: ' fine ' }),
    });
    assert.equal(res.status, 200);
    const insert = store.calls.find(c => c[0] === 'insert');
    // Reviewer comes from the database user, never from the request; no hash is passed through.
    assert.deepEqual(insert.slice(1), [['k1', 'k2'], 'reviewed', 'granted@example.invalid', 'fine']);
    assert.ok(!JSON.stringify(insert).includes('FORGED'));
    const undo = await fetch(`${base}/api/bookkeeping/reviews`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'granted@example.invalid' }, body: JSON.stringify({ keys: ['k1'], action: 'unreview' }) });
    assert.equal(undo.status, 200);
    assert.equal(store.calls.filter(c => c[0] === 'insert').at(-1)[2], 'unreviewed');
    const tooMany = await fetch(`${base}/api/bookkeeping/reviews`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'granted@example.invalid' }, body: JSON.stringify({ keys: Array.from({ length: 201 }, (_, i) => `k${i}`), action: 'review' }) });
    assert.equal(tooMany.status, 400);
    const unknown = await fetch(`${base}/api/bookkeeping/reviews`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': 'granted@example.invalid' }, body: JSON.stringify({ keys: ['zz'], action: 'review' }) });
    assert.equal(unknown.status, 400);
  });
});

test('summary counts are cached briefly and invalidated by a write', async () => {
  await withApp(async (base, store) => {
    const user = 'granted@example.invalid';
    await get(base, '/api/bookkeeping/summary', user);
    await get(base, '/api/bookkeeping/summary', user);
    assert.equal(store.calls.filter(c => c[0] === 'summary').length, 1);
    await fetch(`${base}/api/bookkeeping/reviews`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': user }, body: JSON.stringify({ keys: ['k1'], action: 'review' }) });
    await get(base, '/api/bookkeeping/summary', user);
    assert.equal(store.calls.filter(c => c[0] === 'summary').length, 2);
  });
});

test('search query builder is parameterised: no user value is ever inlined in SQL', () => {
  const hostile = "x' OR 1=1; DROP TABLE bk_reviews; --";
  const { filters, sort, page } = parseFilters({
    q: `Società  ${hostile}`, company: hostile, reportLine: hostile, businessUnit: hostile, accrualRule: hostile,
    account: hostile, plSection: hostile, bookedMonth: hostile, status: 'reviewed', inLedger: 'yes', flagged: 'yes',
    amountMin: '10', amountMax: '1000', dateFrom: '2026-07-01', dateTo: "2026-10-31'", side: 'debit', period: '2026-09',
    sort: 'amount_desc; DROP', page: '3', evil: hostile,
  });
  assert.equal(sort, 'date_desc', 'unknown sort falls back to the whitelist');
  assert.equal(page, 3);
  assert.equal(filters.dateTo, undefined, 'malformed dates are dropped');
  const { query, params } = buildListQuery(filters, 'amount_desc', page);
  assert.ok(!query.includes('DROP'), 'no user value in SQL text');
  assert.ok(!query.includes('Società') && !query.includes('societa'));
  assert.equal(params.q0, 'societa', 'accent- and case-insensitive');
  assert.equal(params.company, hostile);
  assert.equal(params.offset, 100);
  assert.equal(params.limit, 50);
  for (const name of Object.keys(params)) assert.ok(query.includes(`@${name}`), `@${name} is referenced`);
  // Multiple words are ANDed.
  const words = buildWhere({ q: 'alpha beta' });
  assert.equal((words.where.match(/STRPOS/g) || []).length, 2);
  assert.match(words.where, / AND /);
});

test('CSV export neutralises spreadsheet formulas', () => {
  const csv = toCsv([{ description: '=HYPERLINK("x")', debit: -5, movement_key: 'k' }]);
  assert.ok(csv.includes(`"'=HYPERLINK(""x"")"`));
  assert.ok(csv.includes(',-5,'));
});
