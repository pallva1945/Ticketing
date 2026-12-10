import assert from 'node:assert/strict';
import test from 'node:test';
import express from 'express';
import { registerBookkeepingRoutes } from '../server/bookkeepingRoutes.ts';
import { resolveGrantedPages, impliedPages, BOOKKEEPING_PAGE } from '../server/bookkeepingAccess.ts';
import {
  buildWhere, buildListQuery, buildReviewInsert, parseFilters, toCsv, BK_STATUS_VIEW,
  buildExplanationInsert, buildExplanationHistoryQuery, buildGroupQuery, buildSameEntryQuery, SEARCH_FIELDS, BK_EXPLANATIONS_TABLE, CSV_COLUMNS,
  buildAiFeedbackInsert, buildAiFeedbackLatestQuery, BK_AI_FEEDBACK_TABLE, BK_AI_FEEDBACK_DDL, buildDetailQuery,
} from '../server/bookkeepingQuery.ts';
import { parseHash, buildHash, isBookkeepingHash } from '../src/components/bookkeeping/hashState.ts';
import { translate, vocab, translateAutoSummary, monthLabel } from '../src/components/bookkeeping/i18n.ts';
import { excerpt, lineOf, EXCERPT_CHARS } from '../src/components/bookkeeping/MovementTable.tsx';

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
    explanations: [],
    feedback: [],
    async movement(key) {
      if (key !== 'k1') return { movement: null, lines: [], reviews: [], explanations: [], entry: [], aiFeedback: null };
      // Mirrors the view: newest version wins, history newest first.
      const history = [...this.explanations].sort((a, b) => b.written_at.localeCompare(a.written_at));
      const latest = history[0];
      return {
        movement: { ...row, explanation: latest?.explanation ?? null, explanation_author: latest?.author ?? null, explanation_author_kind: latest?.author_kind ?? null },
        lines: [], reviews: [], explanations: history, entry: [row], aiFeedback: this.feedback.at(-1) ?? null,
      };
    },
    groups: async (...a) => { calls.push(['groups', ...a]); return { rows: [{ group_key: 'SYN|1', registration_no: '1', n: 2, debit: 10, credit: 4 }], total: 1 }; },
    async insertExplanation(key, explanation, language, author) {
      calls.push(['explanation', key, explanation, language, author]);
      if (key !== 'k1') return 0;
      this.explanations.push({ explanation, language, author, author_kind: 'person', written_at: new Date(Date.UTC(2026, 11, 6, 0, 0, this.explanations.length)).toISOString() });
      return 1;
    },
    async insertAiFeedback(key, verdict, comment, userEmail) {
      calls.push(['feedback', key, verdict, comment, userEmail]);
      if (key !== 'k1') return 0;
      this.feedback.push({ verdict, comment: comment || null, user_email: userEmail, created_at: '2026-12-06T00:00:00Z' });
      return 1;
    },
    existingKeys: async keys => keys.filter(k => k.startsWith('k')),
    insertReviews: async (...a) => { calls.push(['insert', ...a]); return a[0].length; },
    exportRows: async () => [row],
    movementMonths: async keys => (keys.some(k => k === 'k3') ? ['2026-10', '2026-11'] : ['2026-11']),
    published: null,
    async publishedThrough() { return this.published; },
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
    assert.deepEqual(insert.slice(1, 4), [['k1', 'k2'], 'reviewed', 'granted@example.invalid']);
    // Bulk approvals carry a batch id (for "Undo this batch") followed by the comment.
    assert.match(insert[4], /^batch:[0-9a-f-]{36} fine$/);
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

const postJson = (base, path, user, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', 'x-test-user': user }, body: JSON.stringify(body) });

test('explanations: append-only insert by the database user, latest version is read back', async () => {
  const built = buildExplanationInsert('k1', 'Second', 'it', 'granted@example.invalid');
  assert.match(built.query, new RegExp(`^INSERT INTO ${BK_EXPLANATIONS_TABLE.replace(/[.`]/g, m => `\\${m}`)}`));
  assert.match(built.query, /'person'/);
  assert.doesNotMatch(built.query, /UPDATE|DELETE|MERGE/i);
  assert.doesNotMatch(built.query, /Second|granted@/);
  assert.deepEqual(built.params, { key: 'k1', explanation: 'Second', language: 'it', author: 'granted@example.invalid' });
  assert.match(buildExplanationHistoryQuery('k1').query, /author_kind = 'person' ORDER BY written_at DESC/);

  await withApp(async (base, store) => {
    const user = 'granted@example.invalid';
    assert.equal((await postJson(base, '/api/bookkeeping/explanations', 'admin@example.invalid', { key: 'k1', explanation: 'x' })).status, 403);
    assert.equal((await postJson(base, '/api/bookkeeping/explanations', user, { key: 'k1', explanation: '   ' })).status, 400);
    assert.equal((await postJson(base, '/api/bookkeeping/explanations', user, { key: 'k1', explanation: 'x'.repeat(4001) })).status, 400);
    assert.equal((await postJson(base, '/api/bookkeeping/explanations', user, { key: 'nope', explanation: 'x' })).status, 404);
    // Client-supplied author / author_kind are ignored.
    for (const text of ['First version', 'Second version']) {
      const res = await postJson(base, '/api/bookkeeping/explanations', user, { key: 'k1', explanation: text, language: 'it', author: 'evil@x', author_kind: 'assistant' });
      assert.equal(res.status, 200);
    }
    const inserts = store.calls.filter(c => c[0] === 'explanation' && c[1] === 'k1');
    assert.ok(inserts.every(c => c[4] === user));
    const detail = await (await get(base, '/api/bookkeeping/movements/k1', user)).json();
    assert.equal(detail.movement.explanation, 'Second version');
    assert.equal(detail.movement.explanation_author_kind, 'person');
    assert.deepEqual(detail.explanations.map(e => e.explanation), ['Second version', 'First version']);
    assert.equal(detail.entry.length, 1);
  });
});

test('deep links: tab, filters, movement and grouping survive a round trip', () => {
  const s = parseHash('#bookkeeping?tab=search&q=Lavazza%20caff%C3%A8&reportLine=Marketing&inLedger=no&group=entry&counterparty=Lavazza&aiOpinion=low');
  assert.equal(s.tab, 'search');
  assert.equal(s.filters.counterparty, 'Lavazza');
  assert.equal(s.filters.aiOpinion, 'low');
  assert.equal(s.filters.q, 'Lavazza caffè');
  assert.equal(s.filters.reportLine, 'Marketing');
  assert.equal(s.filters.inLedger, 'no');
  assert.equal(s.group, true);
  assert.equal(s.explicit, true);
  assert.equal(s.movement, null);
  assert.deepEqual(parseHash(buildHash({ tab: s.tab, filters: s.filters, group: s.group })), s);

  assert.equal(parseHash('#bookkeeping?tab=search&group=registration').group, true, 'older links still group');
  assert.match(buildHash({ tab: 'search', filters: {}, group: true }), /group=entry/);

  const m = parseHash('#bookkeeping?movement=journal%3A123%7Cabc');
  assert.equal(m.movement, 'journal:123|abc');
  assert.equal(buildHash({ tab: 'review', filters: { q: 'x' }, movement: 'journal:123|abc' }), '#bookkeeping?movement=journal%3A123%7Cabc');

  const review = parseHash('#bookkeeping');
  assert.equal(review.tab, 'review');
  assert.equal(review.explicit, false, 'a bare link gets the "left to do" default');
  assert.equal(parseHash('#bookkeeping?tab=review&all=1').explicit, true, '"Show all" is kept on reload');
  assert.equal(parseHash('#bookkeeping?tab=review&sort=amount_desc').explicit, false);
  assert.equal(parseHash('#bookkeeping?tab=bogus').tab, 'review');
  assert.ok(isBookkeepingHash('#bookkeeping?tab=search') && isBookkeepingHash('#bookkeeping'));
  assert.ok(!isBookkeepingHash('#bookkeeping-old') && !isBookkeepingHash('#landing'));
});

test('search covers the new fields and stays parameterised', () => {
  for (const f of ['explanation', 'auto_explanation', 'ai_opinion', 'counterparty', 'subaccount_code', 'xero_code', 'xero_group', 'model_line', 'mapping_note', 'classifications']) {
    assert.ok(SEARCH_FIELDS.includes(f), f);
  }
  const evil = "x'); DROP TABLE t; --";
  const { where, params } = buildWhere({ q: `${evil} caffè`, entryGroup: evil, counterparty: `${evil} Società` });
  for (const f of SEARCH_FIELDS) assert.ok(where.includes(`m.${f}`), `search uses ${f}`);
  assert.doesNotMatch(where, /DROP|caff/);
  assert.ok(Object.values(params).includes('drop') && Object.values(params).includes('caffe'), 'search words are folded, accent-free parameters');
  const group = buildGroupQuery({ q: evil }, 'date_desc', 1);
  assert.doesNotMatch(group.query, /DROP/);
  assert.equal(params.entryGroup, evil);
  assert.ok(String(params.counterparty).endsWith('societa'), 'counterparty is folded');
  const same = buildSameEntryQuery(evil);
  assert.doesNotMatch(same.query, /DROP/);
  assert.match(same.query, /m\.entry_group_key = @entryGroup/);
  assert.doesNotMatch(same.query, /registration_no = /, 'same entry is not same registration number');
  assert.equal(same.params.entryGroup, evil);
  assert.match(group.query, /IFNULL\(m\.entry_group_key, CONCAT\('#', m\.movement_key\)\)/);
  assert.match(buildDetailQuery('k').query, /PARTITION BY s\.entry_group_key/);
  for (const f of ['explanation', 'auto_explanation', 'entry_group_key', 'line_in_entry', 'rows_in_entry', 'counterparty', 'ai_opinion', 'ai_confidence', 'ai_basis', 'ai_author', 'ai_written_at', 'mapping_note', 'journal_entry_type']) {
    assert.ok(CSV_COLUMNS.some(([k]) => k === f), `CSV has ${f}`);
  }
});

test('AI-opinion and counterparty filters', () => {
  assert.match(buildWhere({ aiOpinion: 'has' }).where, /NULLIF\(TRIM\(m\.ai_opinion\), ''\) IS NOT NULL/);
  assert.match(buildWhere({ aiOpinion: 'missing' }).where, /NULLIF\(TRIM\(m\.ai_opinion\), ''\) IS NULL/);
  assert.match(buildWhere({ aiOpinion: 'low' }).where, /m\.ai_confidence = 'low'/);
  assert.deepEqual(parseFilters({ aiOpinion: 'bogus', counterparty: '  Lavazza ', entryGroup: 'A|1|2026-11-03' }).filters, { counterparty: 'Lavazza', entryGroup: 'A|1|2026-11-03' });
  assert.match(buildWhere({ counterparty: 'x' }).where, /STRPOS\(.*m\.counterparty.*@counterparty\)/s);
});

test('table excerpt: AI opinion first, cut to ~90 chars; line X of Y is per entry', () => {
  const bk = { summary: s => `S:${s}`, t: (k, p) => k.replace(/\{(\w+)\}/g, (_, n) => String(p[n])) };
  const long = 'a'.repeat(200);
  const e = excerpt(bk, { ai_opinion: long, explanation: 'note', auto_explanation: 'auto' });
  assert.equal(e.kind, 'assistant');
  assert.ok(e.text.length <= EXCERPT_CHARS + 1 && e.text.endsWith('…'));
  assert.equal(e.full, long);
  assert.equal(excerpt(bk, { ai_opinion: '  ', explanation: 'note', auto_explanation: 'auto' }).kind, 'person');
  assert.equal(excerpt(bk, { ai_opinion: null, explanation: null, auto_explanation: 'auto' }).text, 'S:auto');
  assert.equal(excerpt(bk, {}), null);
  assert.equal(lineOf(bk, { line_in_entry: 2, rows_in_entry: 5 }), 'line 2 of 5');
  assert.equal(lineOf(bk, { line_in_entry: null, rows_in_entry: 5 }), null);
});

test('AI feedback is an append-only verdict by the database user', async () => {
  assert.match(BK_AI_FEEDBACK_DDL, /^CREATE TABLE IF NOT EXISTS /);
  for (const c of ['movement_key STRING', 'verdict STRING', 'comment STRING', 'user_email STRING', 'created_at TIMESTAMP']) assert.ok(BK_AI_FEEDBACK_DDL.includes(c), c);
  const ins = buildAiFeedbackInsert('k1', 'disagree', 'It is VAT', 'granted@example.invalid');
  assert.match(ins.query, new RegExp(`^INSERT INTO ${BK_AI_FEEDBACK_TABLE.replace(/[.`]/g, m => `\\${m}`)}`));
  assert.doesNotMatch(ins.query, /UPDATE|DELETE|MERGE|VAT|granted@/i);
  assert.match(buildAiFeedbackLatestQuery('k1').query, /ORDER BY created_at DESC LIMIT 1/);

  await withApp(async (base, store) => {
    const user = 'granted@example.invalid';
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', 'admin@example.invalid', { key: 'k1', verdict: 'agree' })).status, 403);
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', user, { key: 'k1', verdict: 'maybe' })).status, 400);
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', user, { key: '', verdict: 'agree' })).status, 400);
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', user, { key: 'k1', verdict: 'disagree', comment: 'x'.repeat(1001) })).status, 400);
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', user, { key: 'nope', verdict: 'agree' })).status, 404);
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', user, { key: 'k1', verdict: 'agree', user_email: 'evil@x' })).status, 200);
    assert.equal((await postJson(base, '/api/bookkeeping/ai-feedback', user, { key: 'k1', verdict: 'disagree', comment: ' Payroll, not rent ' })).status, 200);
    const fb = store.calls.filter(c => c[0] === 'feedback' && c[1] === 'k1');
    assert.deepEqual(fb.map(c => [c[2], c[3], c[4]]), [['agree', '', user], ['disagree', 'Payroll, not rent', user]]);
    const detail = await (await get(base, '/api/bookkeeping/movements/k1', user)).json();
    assert.equal(detail.aiFeedback.verdict, 'disagree', 'latest verdict wins');
    assert.equal(detail.aiFeedback.comment, 'Payroll, not rent');
  });
});

test('grouped search returns entry groups with totals', async () => {
  await withApp(async base => {
    const res = await get(base, '/api/bookkeeping/movements?group=entry&q=syn', 'granted@example.invalid');
    const body = await res.json();
    assert.equal(body.grouped, true);
    assert.equal(body.groupTotal, 1);
    assert.equal(body.groups[0].net, 6);
    const legacy = await (await get(base, '/api/bookkeeping/movements?group=registration&q=syn', 'granted@example.invalid')).json();
    assert.equal(legacy.grouped, true);
  });
});

test('Italian/English rendering of statuses, rules and automatic summaries', () => {
  assert.equal(vocab('en', 'status', 'changed_since_review'), 'Changed since review');
  assert.equal(vocab('it', 'status', 'changed_since_review'), 'Modificato dopo la revisione');
  assert.equal(vocab('it', 'status', 'unreviewed'), 'Da revisionare');
  assert.equal(vocab('en', 'rule', '12 months flat'), '12 months flat');
  assert.equal(vocab('it', 'rule', '12 months flat'), '12 mesi costanti');
  assert.equal(vocab('it', 'rule', 'month of the cost | 12 months flat'), 'mese del costo | 12 mesi costanti');
  assert.equal(vocab('it', 'rule', 'over the period stated (3 months)'), 'sul periodo indicato (3 mesi)');
  assert.equal(vocab('it', 'rule', 'an unknown rule'), 'an unknown rule', 'unknown values fall back to English');
  assert.equal(vocab('it', 'entryType', 'accrual without invoice'), 'rateo senza fattura');
  assert.equal(translate('it', 'line {x} of {y}', { x: 2, y: 5 }), 'riga 2 di 5');
  assert.equal(translate('en', 'line {x} of {y}', { x: 2, y: 5 }), 'line 2 of 5');
  assert.equal(translate('it', 'Not a known key'), 'Not a known key');
  assert.equal(monthLabel('it', '2026-10'), 'ott 26');
  assert.equal(monthLabel('en', '2026-10', true), 'October');
  const en = 'Management entry with no accountant row (accrual without invoice). Goes to Office under the rule "accrual or source sheet", 5 monthly line(s) from Jul 2026 to Nov 2026, total 1000.00.';
  assert.equal(translateAutoSummary('en', en), en);
  assert.equal(translateAutoSummary('it', en), 'Scrittura gestionale senza riga del commercialista (rateo senza fattura). Va a Office con la regola «rateo o foglio sorgente», 5 righe mensili da lug 2026 a nov 2026, totale € 1.000,00.');
  const bs = 'Accountant row on FORNITORI SYNTHETIC (BS). It does not reach the management P&L.';
  assert.equal(translateAutoSummary('it', bs), 'Riga del commercialista su FORNITORI SYNTHETIC (BS). Non entra nel P&L gestionale.', 'accountant text kept verbatim');
  assert.equal(translateAutoSummary('it', 'Accountant row on A / B (P&L). It does not reach the management P&L: synthetic note.'), 'Riga del commercialista su A / B (P&L). Non entra nel P&L gestionale: synthetic note.');
  const inPl = 'Accountant row on A / B, mapped to X. In the management P&L it goes to Marketing (Ads), unit PV, under the rule "12 months flat": 12 line(s) from Jul 2026 to Jun 2027, total 1200.00 against 1200.00 booked.';
  assert.match(translateAutoSummary('it', inPl), /^Riga del commercialista su A \/ B, mappata su X\. .*«12 mesi costanti»: 12 righe da lug 2026 a giu 2027, totale € 1\.200,00 a fronte di € 1\.200,00 registrati\.$/);
  assert.equal(vocab('it', 'confidence', 'high'), 'Alta');
  assert.equal(translate('it', 'What the AI thinks'), "Cosa pensa l'IA");
  assert.equal(translate('it', 'Same entry'), 'Stessa registrazione');
});

// ---------------------------------------------------------------- Stage 2: cases and decisions
import {
  buildDecisionInsert, buildWithdrawInsert, buildCaseReviewInsert, buildCasesQuery, buildSimilarCasesQuery, BK_DECISIONS_TABLE,
} from '../server/bookkeepingCases.ts';
import { validateSplit, validateAnswer, keepsTreatment, previewTiming } from '../src/components/bookkeeping/decisionRules.ts';

const CASES = {
  doubt1: { case_key: 'doubt1', opinion_kind: 'doubt', booked_month: '2026-11', company: 'PV', counterparty: 'SYN SUPPLIER', xero_account: '400', account_name: 'Syn', report_lines: 'Marketing', business_units: 'PV', question: 'Who pays?', options: JSON.stringify(['80% VB / 20% PV', 'Leave it 100% PV']), suggested_option: '80% VB / 20% PV', amount_booked: 1000, n_movements: 2, n_open: 2 },
  sim1: { case_key: 'sim1', opinion_kind: 'doubt', booked_month: '2026-10', amount_booked: 500, n_movements: 1, n_open: 1 },
  routine1: { case_key: 'routine1', opinion_kind: 'routine', booked_month: '2026-11', amount_booked: 50, n_movements: 1, n_open: 1, options: null },
  closing1: { case_key: 'closing1', opinion_kind: 'closing', booked_month: '2026-11', amount_booked: 70, n_movements: 1, n_open: 1, options: null },
};
const MEMBERS = { doubt1: ['k1', 'k2'], sim1: ['k3'], routine1: ['k4'], closing1: ['k5'] };
const MOVES = { k1: { movement_key: 'k1', amount_booked: 600 }, k2: { movement_key: 'k2', amount_booked: 400 } };

function makeCaseStore() {
  const s = makeStore();
  s.decisionRows = [];
  s.withdrawn = [];
  // Append-only logs mirroring bk_decisions and bk_reviews.
  let clock = 0;
  const at = () => new Date(Date.UTC(2026, 11, 6, 0, 0, ++clock)).toISOString();
  s.log = [
    { decision_id: 'aaaaaaaa-0001', case_key: 'doubt1', movement_keys: ['k1'], status: 'pending_apply', decided_at: at(), proposed_treatment: {} },
    { decision_id: 'bbbbbbbb-0002', case_key: 'doubt1', movement_keys: ['k2'], status: 'pending_apply', decided_at: at(), proposed_treatment: {} },
    { decision_id: 'bbbbbbbb-0002', case_key: 'doubt1', movement_keys: ['k2'], status: 'withdrawn', decided_at: at(), proposed_treatment: {} },
  ];
  s.reviewLog = [];
  const latest = id => s.log.filter(r => r.decision_id === id).at(-1) ?? null;
  const latestReview = k => s.reviewLog.filter(r => r.movement_key === k).at(-1);
  const tagged = (r, tag) => r && (r.comment === tag || r.comment?.startsWith(`${tag} `));
  Object.assign(s, {
    insertReviews: async (keys, status, by, comment) => { s.calls.push(['insert', keys, status, by, comment]); for (const k of keys) s.reviewLog.push({ movement_key: k, status, by, comment, at: at() }); return keys.length; },
    decisionById: async id => { const l = latest(id); return l ? { ...l, booked_month: CASES[l.case_key]?.booked_month ?? null } : null; },
    async withdrawDecision(id, by, note) {
      s.calls.push(['withdraw', id, by, note]);
      const l = latest(id);
      if (!l || !['pending_apply', 'needs_info'].includes(l.status)) return 0;
      s.log.push({ ...l, status: 'withdrawn', decided_by: by, decided_at: at(), applied_note: note });
      return 1;
    },
    async revertDecision(newId, id, by) {
      const l = latest(id);
      if (l?.status !== 'applied') return 0;
      s.log.push({ ...l, decision_id: newId, status: 'pending_apply', decided_by: by, decided_at: at(), proposed_treatment: { revert_of: id } });
      return 1;
    },
    decisionHistory: async ({ caseKey }) => [...s.log].filter(r => r.case_key === caseKey).reverse(),
    async reopenCase(caseKey, by, reason) {
      const keys = (MEMBERS[caseKey] ?? []).filter(k => latestReview(k)?.status === 'reviewed');
      for (const k of keys) s.reviewLog.push({ movement_key: k, status: 'unreviewed', by, comment: reason, at: at() });
      return keys.length;
    },
    async reopenTagged(tag, by, comment) {
      const keys = [...new Set(s.reviewLog.map(r => r.movement_key))].filter(k => latestReview(k).status === 'reviewed' && tagged(latestReview(k), tag));
      for (const k of keys) s.reviewLog.push({ movement_key: k, status: 'unreviewed', by, comment, at: at() });
      return keys.length;
    },
    taggedKeys: async tag => [...new Set(s.reviewLog.filter(r => r.status === 'reviewed' && tagged(r, tag)).map(r => r.movement_key))],
    batches: async () => [],
    cases: async month => Object.values(CASES).filter(c => c.booked_month === month),
    caseMonths: async () => [{ booked_month: '2026-11', cases: 3, open_cases: 3, pending_decisions: 0 }],
    caseByKey: async k => CASES[k] ?? null,
    caseMovements: async k => (MEMBERS[k] ?? []).map(m => MOVES[m] ?? { movement_key: m, amount_booked: 1 }),
    caseMemberKeys: async keys => new Map(keys.filter(k => MEMBERS[k]).map(k => [k, MEMBERS[k]])),
    caseOpenMembers: async keys => new Map(keys.filter(k => MEMBERS[k]).map(k => [k, MEMBERS[k].map(m => ({ movement_key: m, amount: Number(MOVES[m]?.amount_booked ?? 1) }))])),
    similarCases: async k => (k === 'doubt1' ? [CASES.sim1] : []),
    async insertDecisions(rows) {
      s.calls.push(['decisions', rows]); s.decisionRows.push(...rows);
      for (const r of rows) s.log.push({ decision_id: r.decisionId, case_key: r.caseKey, movement_keys: r.movementKeys, chosen_option: r.chosenOption, status: 'pending_apply', decided_by: r.decidedBy, decided_at: at(), proposed_treatment: r.proposedTreatment });
      return rows.length;
    },
    decisions: async () => s.decisionRows.map(r => ({ decision_id: r.decisionId, status: 'pending_apply', decided_by: r.decidedBy })),
    async approveCases(keys, reviewer, comment) {
      s.calls.push(['approve', keys, reviewer]);
      const moved = keys.flatMap(k => MEMBERS[k] ?? []);
      for (const k of moved) s.reviewLog.push({ movement_key: k, status: 'reviewed', by: reviewer, comment, at: at() });
      return moved.length;
    },
  });
  return s;
}
const postJ = (base, path, user, body) => fetch(base + path, { method: 'POST', headers: { 'content-type': 'application/json', ...(user ? { 'x-test-user': user } : {}) }, body: JSON.stringify(body) });
const G = 'granted@example.invalid';

test('case routes: same explicit permission check as the rest', async () => {
  await withApp(async base => {
    const gets = ['/api/bookkeeping/cases/months', '/api/bookkeeping/cases?month=2026-11', '/api/bookkeeping/cases/doubt1/movements', '/api/bookkeeping/cases/doubt1/similar', '/api/bookkeeping/decisions'];
    for (const path of gets) {
      assert.equal((await get(base, path)).status, 401, path);
      for (const user of ['admin@example.invalid', 'full@example.invalid', 'external@example.invalid', 'revoked@example.invalid']) assert.equal((await get(base, path, user)).status, 403, `${path} ${user}`);
      const ok = await get(base, path, G);
      assert.equal(ok.status, 200, path);
      assert.match(ok.headers.get('cache-control') ?? '', /no-store/);
    }
    for (const [path, body] of [['/api/bookkeeping/decisions', { caseKey: 'doubt1', scope: 'whole_case', chosenOption: 'Leave it 100% PV' }], ['/api/bookkeeping/cases/approve', { caseKeys: ['routine1'] }], ['/api/bookkeeping/decisions/aaaaaaaa-0001/withdraw', {}]]) {
      assert.equal((await postJ(base, path, null, body)).status, 401);
      assert.equal((await postJ(base, path, 'admin@example.invalid', body)).status, 403);
      assert.equal((await postJ(base, path, 'full@example.invalid', body)).status, 403);
    }
  }, makeCaseStore());
});

test('decision insert is parameterised, append-only and re-checks movement keys', () => {
  const evil = "x'); DROP TABLE t; --";
  const built = buildDecisionInsert([
    { decisionId: 'd1', caseKey: 'c1', movementKeys: ['k1', evil], scope: 'whole_case', question: evil, chosenOption: evil, freeText: null, split: null, proposedTreatment: { a: evil }, decidedBy: 'u@x' },
    { decisionId: 'd2', caseKey: null, movementKeys: ['k2'], scope: 'this_movement', question: 'q', chosenOption: null, freeText: 'free', split: { parts: [] }, proposedTreatment: null, decidedBy: 'u@x' },
  ]);
  assert.match(built.query, /^INSERT INTO /);
  assert.doesNotMatch(built.query, /UPDATE|DELETE|DROP/);
  assert.ok(!built.query.includes(evil));
  assert.match(built.query, /UNION ALL/);
  assert.match(built.query, /'pending_apply'/);
  assert.match(built.query, /WHERE k IN \(SELECT movement_key FROM/);
  assert.equal(built.params.case1, '');
  assert.deepEqual(built.params.keys0, ['k1', evil]);
  const w = buildWithdrawInsert('d1', 'u@x');
  assert.match(w.query, /^INSERT INTO /); assert.match(w.query, /'withdrawn'/); assert.match(w.query, /l\.status IN \('pending_apply', 'needs_info'\)/);
  assert.doesNotMatch(w.query, /UPDATE|DELETE/);
  const a = buildCaseReviewInsert(['c1'], 'u@x', 'ok');
  assert.match(a.query, /SELECT m\.movement_key, 'reviewed', m\.treatment_hash, @reviewer/);
  assert.match(a.query, /opinion_kind IN \('routine', 'closing'\)/);
  for (const q of [buildCasesQuery("2026-11'"), buildSimilarCasesQuery(evil)]) assert.ok(!q.query.includes("'2026-11''") && !q.query.includes(evil));
  assert.ok(BK_DECISIONS_TABLE.includes('bk_decisions'));
});

test('split sums: percent must reach 100, amount must reach the total; remainder goes to the largest part', () => {
  const part = (share, extra = {}) => ({ share, report_line: 'Marketing', business_unit: 'PV', ...extra });
  assert.equal(validateSplit({ mode: 'percent', parts: [part(50), part(40)] }, 100).ok, false);
  assert.equal(validateSplit({ mode: 'percent', parts: [part(100)] }, 100).ok, false);
  assert.equal(validateSplit({ mode: 'percent', parts: [part(20), part(20), part(20), part(20), part(20)] }, 100).ok, false);
  const ok = validateSplit({ mode: 'percent', parts: [part(33.33), part(33.33), part(33.34)] }, 100);
  assert.ok(ok.ok);
  assert.equal(ok.value.parts.reduce((a, p) => a + p.amount, 0).toFixed(2), '100.00');
  const neg = validateSplit({ mode: 'amount', parts: [part(60), part(40, { business_unit: 'custom', pv_pct: 30 })] }, -100);
  assert.ok(neg.ok);
  assert.deepEqual(neg.value.parts.map(p => p.amount), [-60, -40]);
  assert.deepEqual([neg.value.parts[1].pv_pct, neg.value.parts[1].vb_pct], [30, 70]);
  assert.equal(validateSplit({ mode: 'amount', parts: [part(60), part(30)] }, 100).ok, false);
  assert.equal(validateSplit({ mode: 'percent', parts: [part(50), part(50, { report_line: '' })] }, 100).ok, false);
  assert.equal(validateSplit({ mode: 'percent', parts: [part(50), part(50, { business_unit: 'custom', pv_pct: 120 })] }, 100).ok, false);
});

test('answers: one of preset, free text or split; Other always needs text; timing preview adds up', () => {
  const opts = ['A', 'B'];
  assert.equal(validateAnswer({}, opts, 10).ok, false);
  assert.equal(validateAnswer({ freeText: '   ' }, opts, 10).ok, false);
  assert.equal(validateAnswer({ chosenOption: 'C' }, opts, 10).ok, false);
  assert.equal(validateAnswer({ chosenOption: 'A', freeText: 'x' }, opts, 10).ok, false);
  assert.ok(validateAnswer({ freeText: 'my own answer' }, [], 10).ok);
  assert.ok(validateAnswer({ chosenOption: 'A', timing: { kind: 'spread_sep_jun' } }, opts, 10).ok);
  assert.equal(validateAnswer({ chosenOption: 'A', timing: { kind: 'specific_month' } }, opts, 10).ok, false);
  const p = previewTiming(1000, { kind: 'spread_sep_jun' }, '2026-11');
  assert.equal(p.length, 10); assert.equal(p[0].month, '2026-09'); assert.equal(p[9].month, '2027-06');
  assert.equal(p.reduce((a, m) => a + m.amount, 0).toFixed(2), '1000.00');
  assert.equal(previewTiming(1000, { kind: 'per_home_game' }, '2026-11'), null);
  assert.ok(keepsTreatment('Leave it 100% PV', {}));
  assert.ok(keepsTreatment('No, zero is right', {}));
  assert.ok(keepsTreatment('100% PV', { business_units: 'PV' }));
  assert.equal(keepsTreatment('80% VB / 20% PV', { business_units: 'PV' }), false);
  assert.equal(keepsTreatment('Something new', { report_lines: 'Marketing' }), false);
});

test('decisions: reviewed only when the treatment is kept; scopes and similar cases', async () => {
  let n = 0;
  const store = makeCaseStore();
  const app = express(); app.use(express.json());
  registerBookkeepingRoutes(app, {
    store, newId: () => `00000000-${String(++n).padStart(4, '0')}`,
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'] } : null),
    getUserByEmail: async e => USERS[e] ?? null, getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [], getUserNamesByEmails: async () => ({}),
  });
  const server = app.listen(0); const base = `http://127.0.0.1:${server.address().port}`;
  try {
    // Change of treatment: recorded, not reviewed.
    let r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: '80% VB / 20% PV', treatment_hash: 'FORGED' })).json();
    assert.equal(r.keepsTreatment, false); assert.equal(r.reviewed, 0);
    assert.equal(store.calls.filter(c => c[0] === 'insert').length, 0);
    assert.deepEqual(store.decisionRows[0].movementKeys, ['k1', 'k2']);
    assert.equal(store.decisionRows[0].decidedBy, G);
    // Keeps treatment: reviewed through the server-side-hash insert.
    r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: 'Leave it 100% PV' })).json();
    assert.equal(r.keepsTreatment, true); assert.equal(r.reviewed, 2);
    assert.deepEqual(store.calls.find(c => c[0] === 'insert').slice(1, 4), [['k1', 'k2'], 'reviewed', G]);
    assert.match(store.calls.find(c => c[0] === 'insert')[4], /^decision:00000000-\d{4} Leave it 100% PV$/);
    // Keeping option + timing change is a change.
    r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: 'Leave it 100% PV', timing: { kind: 'spread_12' } })).json();
    assert.equal(r.keepsTreatment, false);
    // Also similar cases: one row per case, linked by batch.
    const before = store.decisionRows.length;
    r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', alsoSimilar: true, freeText: 'Different, see contract' })).json();
    assert.equal(r.cases, 2);
    const [main, sim] = store.decisionRows.slice(before);
    assert.equal(sim.caseKey, 'sim1'); assert.deepEqual(sim.movementKeys, ['k3']);
    assert.equal(main.proposedTreatment.batch_id, sim.proposedTreatment.batch_id);
    assert.equal(sim.proposedTreatment.similar_to, 'doubt1');
    // Similar only with whole case; amount split not across cases.
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'selected_movements', alsoSimilar: true, movementKeys: ['k1'], freeText: 'x' })).status, 400);
    const amountSplit = { mode: 'amount', parts: [{ share: 600, report_line: 'A', business_unit: 'PV' }, { share: 400, report_line: 'B', business_unit: 'VB' }] };
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', alsoSimilar: true, split: amountSplit })).status, 400);
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', split: amountSplit })).status, 200);
    // Take one movement out: no case_key, origin kept; split sums to that movement only.
    const one = { mode: 'amount', parts: [{ share: 300, report_line: 'A', business_unit: 'PV' }, { share: 300, report_line: 'B', business_unit: 'VB' }] };
    r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'this_movement', movementKeys: ['k1'], split: one })).json();
    const taken = store.decisionRows.at(-1);
    assert.equal(taken.caseKey, null); assert.equal(taken.proposedTreatment.from_case, 'doubt1'); assert.deepEqual(taken.movementKeys, ['k1']);
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'this_movement', movementKeys: ['k1', 'k2'], freeText: 'x' })).status, 400);
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'selected_movements', movementKeys: ['k9'], freeText: 'x' })).status, 400);
    // Rule from now on stores the rule.
    await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'rule_from_now_on', chosenOption: '80% VB / 20% PV' });
    assert.equal(store.decisionRows.at(-1).proposedTreatment.rule.counterparty, 'SYN SUPPLIER');
    // Bulk approval: limit, unknown cases, closing month.
    assert.equal((await postJ(base, '/api/bookkeeping/cases/approve', G, { caseKeys: Array.from({ length: 101 }, (_, i) => `c${i}`) })).status, 400);
    assert.equal((await postJ(base, '/api/bookkeeping/cases/approve', G, { caseKeys: ['nope'] })).status, 400);
    r = await (await postJ(base, '/api/bookkeeping/cases/approve', G, { closingMonth: '2026-11' })).json();
    assert.deepEqual([r.cases, r.count], [1, 1]);
    assert.deepEqual(store.calls.at(-1), ['approve', ['closing1'], G]);
    // Undo: only pending.
    assert.equal((await postJ(base, '/api/bookkeeping/decisions/aaaaaaaa-0001/withdraw', G, {})).status, 200);
    assert.equal((await postJ(base, '/api/bookkeeping/decisions/bbbbbbbb-0002/withdraw', G, {})).status, 409);
  } finally { server.close(); }
});

// ---------------------------------------------------------------- Going back: change, withdraw, revert, reopen
import { buildRevertInsert, buildDecisionHistoryQuery, buildCaseReopenInsert, buildReopenTaggedInsert, buildBatchesQuery } from '../server/bookkeepingCases.ts';
import { BK_EFFECTIVE_VIEW, buildSummaryQuery } from '../server/bookkeepingQuery.ts';
import { caseState } from '../src/components/bookkeeping/caseText.ts';
import { withPublishedConfirm } from '../src/components/bookkeeping/publishedConfirm.ts';

async function withCaseApp(fn, store = makeCaseStore()) {
  let n = 0;
  const app = express(); app.use(express.json());
  registerBookkeepingRoutes(app, {
    store, newId: () => `00000000-${String(++n).padStart(4, '0')}`,
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'] } : null),
    getUserByEmail: async e => USERS[e] ?? null, getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [], getUserNamesByEmails: async () => ({}),
  });
  const server = app.listen(0);
  try { await fn(`http://127.0.0.1:${server.address().port}`, store); } finally { server.close(); }
}

test('changing a decision appends a new row that supersedes it; the old rows stay', async () => {
  await withCaseApp(async (base, store) => {
    // Pending decision that changes treatment, then "Change this decision".
    let r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: '80% VB / 20% PV' })).json();
    const first = r.decisionIds[0];
    const before = store.log.length;
    r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', freeText: 'Actually 50/50', supersedes: first })).json();
    const second = r.decisionIds[0];
    assert.notEqual(second, first);
    const appended = store.log.slice(before);
    // Withdraw row for the pending one first, then the new decision; nothing edited.
    assert.deepEqual(appended.map(x => [x.decision_id, x.status]), [[first, 'withdrawn'], [second, 'pending_apply']]);
    assert.equal(appended[0].applied_note, `Replaced by ${second}`);
    assert.equal(appended[1].proposed_treatment.supersedes, first);
    assert.equal(store.log.filter(x => x.decision_id === first).length, 2, 'original pending row is kept');
    assert.equal(store.log.find(x => x.decision_id === first).status, 'pending_apply');
    // A decision that had marked movements reviewed: replacing it reopens them.
    r = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: 'Leave it 100% PV', supersedes: second })).json();
    const kept = r.decisionIds[0];
    assert.equal(r.reviewed, 2);
    await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: '80% VB / 20% PV', supersedes: kept });
    assert.deepEqual(['k1', 'k2'].map(k => store.reviewLog.filter(x => x.movement_key === k).at(-1).status), ['unreviewed', 'unreviewed']);
    // Unknown or malformed predecessor.
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', freeText: 'x', supersedes: 'not an id!' })).status, 400);
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', freeText: 'x', supersedes: 'cccccccc-9999' })).status, 404);
  });
});

test('withdrawing an applied decision reverts it with a new decision; withdrawn rows stay', async () => {
  await withCaseApp(async (base, store) => {
    // The engine applied a decision (appended row).
    store.log.push({ decision_id: 'dddddddd-0004', case_key: 'doubt1', movement_keys: ['k1', 'k2'], status: 'pending_apply', decided_at: '2026-12-01T00:00:00Z', proposed_treatment: {} });
    store.log.push({ decision_id: 'dddddddd-0004', case_key: 'doubt1', movement_keys: ['k1', 'k2'], status: 'applied', decided_at: '2026-12-01T00:00:01Z', proposed_treatment: {} });
    const n = store.log.length;
    const r = await (await postJ(base, '/api/bookkeeping/decisions/dddddddd-0004/withdraw', G, {})).json();
    assert.equal(r.reverted, true);
    const added = store.log.slice(n);
    assert.equal(added.length, 1);
    assert.deepEqual([added[0].decision_id, added[0].status, added[0].proposed_treatment.revert_of], [r.decisionId, 'pending_apply', 'dddddddd-0004']);
    assert.deepEqual(store.log.filter(x => x.decision_id === 'dddddddd-0004').map(x => x.status), ['pending_apply', 'applied'], 'applied decision untouched');
    // Pending: withdrawn row appended; already withdrawn: 409.
    assert.equal((await (await postJ(base, '/api/bookkeeping/decisions/aaaaaaaa-0001/withdraw', G, {})).json()).reverted, false);
    assert.equal(store.log.filter(x => x.decision_id === 'aaaaaaaa-0001').length, 2);
    assert.equal((await postJ(base, '/api/bookkeeping/decisions/aaaaaaaa-0001/withdraw', G, {})).status, 409);
    // SQL: revert is an INSERT…SELECT from the latest applied row, nothing updated.
    const q = buildRevertInsert('n1', 'd1', 'u@x');
    assert.match(q.query, /^INSERT INTO /); assert.match(q.query, /'revert_of', l\.decision_id/); assert.match(q.query, /l\.status = 'applied'/);
    assert.doesNotMatch(q.query, /UPDATE|DELETE/);
    // History lists every row of the chain, newest first.
    const h = buildDecisionHistoryQuery({ decisionId: "d1' OR 1=1" });
    assert.ok(!h.query.includes("OR 1=1")); assert.match(h.query, /ORDER BY d\.decided_at DESC/); assert.match(h.query, /\$\.supersedes/);
  });
});

test('reopen works for one movement, a case and a bulk batch', async () => {
  await withCaseApp(async (base, store) => {
    // Single movement: an 'unreviewed' row with the reason.
    await postJ(base, '/api/bookkeeping/reviews', G, { keys: ['k1'], action: 'review' });
    const one = await postJ(base, '/api/bookkeeping/reviews', G, { keys: ['k1'], action: 'unreview', comment: 'Wrong line' });
    assert.equal(one.status, 200);
    assert.deepEqual(store.calls.filter(c => c[0] === 'insert').at(-1).slice(1), [['k1'], 'unreviewed', G, 'Wrong line']);
    // Case: reviewed members reopen.
    await postJ(base, '/api/bookkeeping/reviews', G, { keys: ['k1', 'k2'], action: 'review' });
    let r = await (await postJ(base, '/api/bookkeeping/cases/doubt1/reopen', G, { reason: 'Mistake' })).json();
    assert.equal(r.count, 2);
    assert.equal(store.reviewLog.at(-1).comment, 'Mistake');
    assert.equal((await postJ(base, '/api/bookkeeping/cases/nope/reopen', G, {})).status, 404);
    // Batch: approve two cases, someone re-reviews one movement later; undo reopens only the batch's own.
    r = await (await postJ(base, '/api/bookkeeping/cases/approve', G, { caseKeys: ['routine1', 'closing1'] })).json();
    assert.match(r.batchId, /^00000000-/);
    assert.equal(store.reviewLog.at(-1).comment, `batch:${r.batchId}`);
    await postJ(base, '/api/bookkeeping/reviews', G, { keys: ['k5'], action: 'review', comment: 'checked again' });
    const undo = await (await postJ(base, `/api/bookkeeping/reviews/batches/${r.batchId}/undo`, G, {})).json();
    assert.equal(undo.count, 1);
    assert.equal(store.reviewLog.filter(x => x.movement_key === 'k4').at(-1).status, 'unreviewed');
    assert.equal(store.reviewLog.filter(x => x.movement_key === 'k5').at(-1).status, 'reviewed');
    assert.equal((await postJ(base, '/api/bookkeeping/reviews/batches/eeeeeeee-0000/undo', G, {})).status, 404);
    // SQL builders stay append-only and parameterised.
    for (const b of [buildCaseReopenInsert("c' --", 'u', 'r'), buildReopenTaggedInsert("batch:x' --", 'u', 'c')]) {
      assert.match(b.query, /^INSERT INTO /); assert.match(b.query, /'unreviewed'/); assert.doesNotMatch(b.query, /UPDATE|DELETE|' --/);
    }
    assert.match(buildBatchesQuery().query, /STARTS_WITH\(b\.comment, 'batch:'\)/);
  });
});

test('published months need an explicit confirmation on every write', async () => {
  const store = makeCaseStore();
  store.published = '2026-10';
  await withCaseApp(async base => {
    // sim1 is October (published): including it needs the confirmation.
    const body = { caseKey: 'doubt1', scope: 'whole_case', alsoSimilar: true, chosenOption: '80% VB / 20% PV' };
    let res = await postJ(base, '/api/bookkeeping/decisions', G, body);
    assert.equal(res.status, 409);
    const j = await res.json();
    assert.equal(j.code, 'published_month');
    assert.deepEqual(j.months, ['2026-10']);
    assert.equal(j.message, 'This month is already published on the site. The change will alter published numbers once applied.');
    assert.equal(store.log.length, 3, 'nothing written before confirming');
    res = await postJ(base, '/api/bookkeeping/decisions', G, { ...body, confirmPublished: true });
    assert.equal(res.status, 200);
    // November is not published: no confirmation.
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'doubt1', scope: 'whole_case', chosenOption: '80% VB / 20% PV' })).status, 200);
    // Reviews and reopen in a published month.
    assert.equal((await postJ(base, '/api/bookkeeping/reviews', G, { keys: ['k3'], action: 'unreview' })).status, 409);
    assert.equal((await postJ(base, '/api/bookkeeping/reviews', G, { keys: ['k3'], action: 'unreview', confirmPublished: true })).status, 200);
    assert.equal((await postJ(base, '/api/bookkeeping/cases/sim1/reopen', G, {})).status, 409);
    // The client helper shows the confirmation and retries only after "yes".
    const asked = [];
    const call = async b => { if (!b.confirmPublished) { const e = new Error('x'); e.code = 'published_month'; e.months = ['2026-10']; throw e; } return 'done'; };
    assert.equal(await withPublishedConfirm(call, {}, async m => { asked.push(m); return true; }), 'done');
    assert.deepEqual(asked, [['2026-10']]);
    await assert.rejects(withPublishedConfirm(call, {}, async () => false), /cancelled/i);
  }, store);
});

test('a pending decision shows "Waiting for the assistant" instead of the amber changed state', () => {
  // Effective status: pending decision + not reviewed → 'decided' (never changed_since_review).
  assert.match(BK_EFFECTIVE_VIEW, /IF\(pd\.pending_decision_id IS NOT NULL AND s\.review_status != 'reviewed', 'decided', s\.review_status\) AS review_status/);
  assert.match(BK_EFFECTIVE_VIEW, /l\.status = 'pending_apply'/);
  assert.match(buildSummaryQuery('yes').query, /pending_decision_id/);
  // Cases: decided counts as done, needs_info returns to the queue.
  assert.equal(caseState({ n_open: 2, n_left: 0, n_decided: 2, last_decision_status: 'pending_apply' }), 'decided');
  assert.equal(caseState({ n_open: 2, n_left: 0, n_decided: 0, last_decision_status: 'needs_info' }), 'open');
  assert.equal(caseState({ n_open: 0, n_left: 0, n_decided: 0, last_decision_status: 'applied' }), 'done');
  assert.equal(caseState({ n_open: 1, n_left: 1, n_decided: 0, last_decision_status: null }), 'open');
});

// ---------------------------------------------------------------- Immediate ledger changes (bk_treatments)
import {
  buildTreatmentInsert, buildClassificationQuery, buildTreatmentWithdrawInsert, buildDecisionReviewInsert, isTreatable, BK_TREATMENTS_TABLE,
} from '../server/bookkeepingTreatments.ts';
import { validateTreatment, previewTreatment, EXCLUDED_LINE, sameTreatment, treatmentFromLines, intercompanyDetail, INTERCOMPANY_LINE, INTERCOMPANY_CATEGORY } from '../src/components/bookkeeping/decisionRules.ts';
import { createFinanceLedgerCache } from '../server/financeLedger.ts';

const TCASE = { case_key: 'tcase', opinion_kind: 'doubt', booked_month: '2026-11', company: 'PV', counterparty: 'SYN', xero_account: '400', account_name: 'Syn', report_lines: 'Marketing', business_units: 'PV', question: 'Where?', options: JSON.stringify(['Leave it 100% PV', 'Move to Travel']), suggested_option: null, amount_booked: 1000, n_movements: 3, n_open: 3 };
const TSIM = { case_key: 'tsim', opinion_kind: 'doubt', booked_month: '2026-10', amount_booked: 200, n_movements: 1, n_open: 1 };
const TMEMBERS = { tcase: ['J-1', 'J-2', 'L-3'], tsim: ['J-4'] };
const TBASE = { 'J-1': 600, 'J-2': 300, 'L-3': 100, 'J-4': 200 };

/**
 * Store that mirrors bk_treatments → bk_movement_lines: the latest treatment row
 * per movement (by insert order) wins; 'withdrawn' restores the original line.
 */
function makeTreatmentStore() {
  const s = makeStore();
  let clock = 0;
  const at = () => new Date(Date.UTC(2026, 11, 7, 0, 0, ++clock)).toISOString();
  Object.assign(s, {
    order: [], treatments: [], log: [], reviewLog: [], failNext: null,
    existingKeys: async keys => keys.filter(k => k in TBASE),
    movementMonths: async keys => (keys.includes('J-4') ? ['2026-10', '2026-11'] : ['2026-11']),
    caseByKey: async k => ({ tcase: TCASE, tsim: TSIM })[k] ?? null,
    caseMemberKeys: async keys => new Map(keys.filter(k => TMEMBERS[k]).map(k => [k, TMEMBERS[k]])),
    // Open = not reviewed (latest review row) and not waiting on a pending decision.
    isOpen(m) {
      const r = s.reviewLog.filter(x => x.movement_key === m).at(-1);
      const pending = s.log.filter(x => (x.movement_keys ?? []).includes(m)).at(-1);
      return (!r || r.status !== 'reviewed') && !(pending && pending.status === 'pending_apply');
    },
    caseOpenMembers: async keys => new Map(keys.filter(k => TMEMBERS[k]).map(k => [k, TMEMBERS[k].filter(m => s.isOpen(m)).map(m => ({ movement_key: m, amount: TBASE[m] }))])),
    classification: async line => (line === 'Marketing' ? [{ category: 'Advertising', subcategory: 'Digital', detail: 'Meta ads', n: 12 }] : []),
    caseMovements: async k => (TMEMBERS[k] ?? []).map(m => ({ movement_key: m, amount_booked: TBASE[m] })),
    similarCases: async k => (k === 'tcase' ? [TSIM] : []),
    reportLines: async () => [{ report_line: 'Marketing', statement_section: 'SG&A' }, { report_line: 'Travel', statement_section: 'SG&A' }],
    latestT(k) { return s.treatments.filter(t => t.movement_key === k).at(-1) ?? null; },
    linesOf(k) {
      const l = s.latestT(k);
      if (!l || l.status === 'withdrawn') return [{ movement_key: k, month: '2026-11', report_line: 'Marketing', amount: TBASE[k] }];
      return s.treatments.filter(t => t.decision_id === l.decision_id && t.movement_key === k).flatMap(t => {
        const out = [];
        for (let i = 0; i < t.n_months; i++) {
          const d = new Date(Date.UTC(Number(t.start_period.slice(0, 4)), Number(t.start_period.slice(5, 7)) - 1 + i, 1));
          out.push({ movement_key: k, month: d.toISOString().slice(0, 7), report_line: t.report_line === EXCLUDED_LINE ? null : t.report_line, amount: (TBASE[k] * t.share) / t.n_months, decision_id: t.decision_id });
        }
        return out;
      });
    },
    ledgerLines: async keys => keys.flatMap(k => s.linesOf(k)),
    baseLines: async keys => keys.map(k => ({ movement_key: k, month: '2026-11', report_line: 'Marketing', amount: TBASE[k] })),
    async activeTreatments(keys) {
      return keys.flatMap(k => { const l = s.latestT(k); return l && l.status === 'active' ? s.treatments.filter(t => t.decision_id === l.decision_id && t.movement_key === k) : []; });
    },
    async insertTreatments(id, keys, parts, by) {
      s.order.push(['treatments', id]);
      if (s.failNext === 'ledger') { s.failNext = null; const e = new Error('boom'); e.code = 'synthetic'; throw e; }
      if (s.treatments.some(t => t.decision_id === id)) return 0; // NOT EXISTS on decision_id
      const ok = keys.filter(k => k.startsWith('J-'));
      for (const k of ok) parts.forEach((p, i) => s.treatments.push({ decision_id: id, movement_key: k, part_no: i + 1, ...p, status: 'active', decided_by: by, decided_at: at() }));
      return ok.length * parts.length;
    },
    treatmentExists: async id => s.treatments.some(t => t.decision_id === id),
    async withdrawTreatments(newId, target, keys, by) {
      s.order.push(['withdrawTreatments', newId, target]);
      const gov = keys.filter(k => s.latestT(k)?.decision_id === target && s.latestT(k)?.status === 'active');
      for (const k of gov) s.treatments.push({ decision_id: newId, movement_key: k, part_no: 1, share: 1, report_line: null, status: 'withdrawn', decided_by: by, decided_at: at() });
      return gov.length;
    },
    async insertDecisions(rows) {
      s.order.push(['decisions', rows.map(r => r.decisionId)]);
      if (s.failNext === 'decision') { s.failNext = null; throw new Error('boom'); }
      for (const r of rows) if (!s.log.some(x => x.decision_id === r.decisionId)) s.log.push({ decision_id: r.decisionId, case_key: r.caseKey, movement_keys: r.movementKeys, status: r.status ?? 'pending_apply', proposed_treatment: r.proposedTreatment, decided_by: r.decidedBy, decided_at: at(), applied_note: r.appliedNote ?? null });
      return rows.length;
    },
    async insertDecisionReviews(keys, status, by, comment) {
      s.order.push(['reviews', status, comment]);
      // The hash is read when the review is written: after the treatment insert.
      let n = 0;
      for (const k of keys) {
        if (s.reviewLog.some(r => r.movement_key === k && r.comment === comment && r.status === status)) continue;
        s.reviewLog.push({ movement_key: k, status, by, comment, hash: JSON.stringify(s.linesOf(k)) }); n++;
      }
      return n;
    },
    async markDecision(id, status, by, note) { s.order.push(['mark', id, status]); const l = s.log.filter(x => x.decision_id === id).at(-1); s.log.push({ ...l, status, decided_by: by, applied_note: note, decided_at: at() }); return 1; },
    decisionById: async id => { const l = s.log.filter(x => x.decision_id === id).at(-1); return l ? { ...l, scope: 'whole_case', booked_month: '2026-11' } : null; },
    reopenTagged: async () => 0,
    withdrawDecision: async () => 1,
  });
  return s;
}

async function withTreatmentApp(fn, store = makeTreatmentStore()) {
  let n = 0;
  const cleared = { n: 0 };
  const app = express(); app.use(express.json());
  registerBookkeepingRoutes(app, {
    store, newId: () => `00000000-${String(++n).padStart(4, '0')}`, clearLedgerCache: () => { cleared.n++; },
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['bookkeeping'] } : null),
    getUserByEmail: async e => USERS[e] ?? null, getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [], getUserNamesByEmails: async () => ({}),
  });
  const server = app.listen(0);
  try { await fn(`http://127.0.0.1:${server.address().port}`, store, cleared); } finally { server.close(); }
}
const TRAVEL = { parts: [{ share: 1, report_line: 'Travel', pv_share: 1, start_period: '2026-11-01', n_months: 1 }] };

test('treatment validation: shares sum to 1, months 1–60, known line or EXCLUDED, PV 0–1', () => {
  const lines = ['Marketing', 'Travel'];
  const part = { share: 1, report_line: 'Travel', pv_share: 1, start_period: '2026-11-01', n_months: 1 };
  assert.equal(validateTreatment({ parts: [part] }, lines).ok, true);
  assert.equal(validateTreatment({ parts: [{ ...part, share: 0.6 }, { ...part, share: 0.4004 }] }, lines).ok, true, '±0.001 tolerance');
  assert.equal(validateTreatment({ parts: [{ ...part, share: 0.6 }, { ...part, share: 0.3 }] }, lines).error, 'The parts must add up to 100%');
  assert.equal(validateTreatment({ parts: [{ ...part, report_line: 'Nope' }] }, lines).error, 'Unknown report line');
  assert.equal(validateTreatment({ parts: [{ ...part, report_line: EXCLUDED_LINE }] }, lines).ok, true);
  assert.equal(validateTreatment({ parts: [{ ...part, n_months: 61 }] }, lines).ok, false);
  assert.equal(validateTreatment({ parts: [{ ...part, n_months: 0 }] }, lines).ok, false);
  assert.equal(validateTreatment({ parts: [{ ...part, pv_share: 1.2 }] }, lines).ok, false);
  assert.equal(validateTreatment({ parts: Array(5).fill({ ...part, share: 0.2 }) }, lines).ok, false, 'at most 4 parts');
  // Preview: 10 months Sep–Jun, 80/20.
  const p = previewTreatment([{ ...part, start_period: '2026-09-01', n_months: 10, pv_share: 0.8 }], 1000);
  assert.equal(p.length, 10); assert.deepEqual([p[0].month, p[9].month, p[0].pv, p[0].vb], ['2026-09', '2027-06', 80, 20]);
  // SQL: append-only, parameterised, only 'J-' keys, idempotent on the decision id.
  const q = buildTreatmentInsert("d1' --", ["J-1", "L-2"], [part], 'u@x', null);
  assert.match(q.query, new RegExp(`^INSERT INTO ${BK_TREATMENTS_TABLE.replace(/[.`]/g, '\\$&')}`));
  assert.match(q.query, /STARTS_WITH\(k, 'J-'\)/); assert.match(q.query, /NOT EXISTS \(SELECT 1 FROM .* t WHERE t\.decision_id = @decisionId\)/);
  assert.doesNotMatch(q.query, /UPDATE|DELETE|' --/);
  const w = buildTreatmentWithdrawInsert('n1', 'd1', ['J-1'], 'u@x');
  assert.match(w.query, /'withdrawn'/); assert.doesNotMatch(w.query, /UPDATE|DELETE/);
  assert.deepEqual([isTreatable('J-1'), isTreatable('L-1')], [true, false]);
});

test('a structured decision changes the ledger now: treatments → applied decision → reviews (hash after the insert) → caches', async () => {
  await withTreatmentApp(async (base, store, cleared) => {
    // Bad share or unknown line → 400, nothing written.
    let res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: { parts: [{ ...TRAVEL.parts[0], share: 0.5 }] } });
    assert.equal(res.status, 400);
    res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: { parts: [{ ...TRAVEL.parts[0], report_line: 'Unknown line' }] } });
    assert.equal((await res.json()).message, 'Unknown report line');
    assert.equal(store.order.length, 0);

    const before = await store.ledgerLines(['J-1', 'J-2']);
    assert.deepEqual([...new Set(before.map(l => l.report_line))], ['Marketing']);
    res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', freeText: 'Team travel', treatment: TRAVEL });
    const r = await res.json();
    assert.equal(res.status, 200, r.message);
    assert.equal(r.applied, true);
    assert.deepEqual([r.appliedMovements, r.pendingMovements], [2, 1]);
    // The lines changed, and the response carries before/after.
    assert.deepEqual([...new Set((await store.ledgerLines(['J-1', 'J-2'])).map(l => l.report_line))], ['Travel']);
    assert.deepEqual(r.change.before.lines, [{ report_line: 'Marketing', amount: 900 }]);
    assert.deepEqual(r.change.after.lines, [{ report_line: 'Travel', amount: 900 }]);
    // Order a → b → c; 'L-' goes to the assistant as pending_apply.
    const [applied, pending] = r.decisionIds;
    assert.deepEqual(store.order.map(o => o[0]), ['treatments', 'decisions', 'reviews']);
    assert.deepEqual(store.log.map(x => [x.decision_id, x.status, x.movement_keys]), [[applied, 'applied', ['J-1', 'J-2']], [pending, 'pending_apply', ['L-3']]]);
    assert.equal(store.log[0].proposed_treatment.ledger, 'bk_treatments');
    assert.equal(store.reviewLog.length, 2);
    for (const rv of store.reviewLog) {
      assert.equal(rv.comment, `decision ${applied}`);
      assert.equal(rv.status, 'reviewed');
      assert.match(rv.hash, /Travel/, 'hash re-read after the treatment insert');
    }
    assert.ok(cleared.n >= 1, 'finance ledger cache cleared');
    // The review SQL reads the hash from the status view inside the INSERT (never from the client).
    const rq = buildDecisionReviewInsert(['J-1'], 'reviewed', 'u@x', 'decision d1');
    assert.match(rq.query, /m\.treatment_hash/); assert.doesNotMatch(JSON.stringify(rq.params), /hash/);
    // Current treatment for the form: one shared active decision.
    const cur = await (await get(base, '/api/bookkeeping/treatment/current?case=tcase', G)).json();
    assert.deepEqual([cur.treatable, cur.notTreatable, cur.activeDecisionId, cur.activeParts[0].report_line], [2, 1, applied, 'Travel']);
  });
});

test('"Put it back" restores the original lines with a new decision; "Change" appends a new active treatment', async () => {
  await withTreatmentApp(async (base, store) => {
    const first = (await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL })).json()).decisionIds[0];
    // Change this decision: 50/50 PV/VB over 10 months, superseding the first.
    const changed = { parts: [{ share: 1, report_line: 'Travel', pv_share: 0.5, start_period: '2026-09-01', n_months: 10 }] };
    const r2 = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: changed, supersedes: first })).json();
    const second = r2.decisionIds[0];
    assert.equal(store.treatments.filter(t => t.decision_id === first).length, 2, 'old treatment rows kept');
    assert.equal(store.latestT('J-1').decision_id, second);
    assert.equal((await store.ledgerLines(['J-1'])).length, 10);
    assert.equal(store.log.filter(x => x.decision_id === first).at(-1).status, 'withdrawn');
    // Put it back as it was.
    store.order.length = 0;
    const res = await postJ(base, `/api/bookkeeping/decisions/${second}/withdraw`, G, {});
    const w = await res.json();
    assert.equal(res.status, 200, w.message);
    assert.deepEqual([w.reverted, w.applied], [true, true]);
    assert.deepEqual(store.order.map(o => o[0]), ['withdrawTreatments', 'decisions', 'mark', 'reviews']);
    assert.deepEqual(await store.ledgerLines(['J-1', 'J-2']), [
      { movement_key: 'J-1', month: '2026-11', report_line: 'Marketing', amount: 600 },
      { movement_key: 'J-2', month: '2026-11', report_line: 'Marketing', amount: 300 },
    ], 'original treatment restored');
    assert.equal(store.log.find(x => x.decision_id === w.decisionId).status, 'applied');
    assert.equal(store.log.filter(x => x.decision_id === second).at(-1).status, 'withdrawn');
    assert.deepEqual(store.reviewLog.slice(-2).map(x => [x.status, x.comment]), [['unreviewed', `decision ${w.decisionId}`], ['unreviewed', `decision ${w.decisionId}`]]);
    assert.equal(store.treatments.filter(t => t.decision_id === second).length, 2, 'nothing deleted');
  });
});

test('a failed step after the ledger change returns Retry ids; retrying is idempotent on the decision id', async () => {
  await withTreatmentApp(async (base, store) => {
    store.failNext = 'decision';
    let res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL });
    let j = await res.json();
    assert.equal(res.status, 503);
    assert.deepEqual([j.code, j.step], ['apply_incomplete', 'decision']);
    const ids = j.decisionIds;
    assert.equal(store.treatments.length, 2);
    res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL, retryIds: ids });
    j = await res.json();
    assert.equal(res.status, 200, j.message);
    assert.deepEqual(j.decisionIds, ids);
    assert.equal(store.treatments.length, 2, 'treatments not written twice');
    assert.equal(store.log.filter(x => x.status === 'applied').length, 1);
    // A failure on the ledger step itself.
    store.failNext = 'ledger';
    res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL });
    assert.deepEqual([(await res.json()).code, res.status], ['apply_failed', 503]);
  });
});

test('immediate changes: permissions, published-month confirmation, similar cases and text-only answers', async () => {
  const store = makeTreatmentStore();
  store.published = '2026-10';
  await withTreatmentApp(async (base, s, cleared) => {
    // Without the explicit permission nothing is read or written.
    for (const u of [null, 'admin@example.invalid', 'full@example.invalid', 'external@example.invalid']) {
      const res = await postJ(base, '/api/bookkeeping/decisions', u, { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL, alsoSimilar: true });
      assert.ok([401, 403].includes(res.status), String(u));
      assert.ok([401, 403].includes((await get(base, '/api/bookkeeping/treatment/current?case=tcase', u)).status));
    }
    assert.equal(s.order.length, 0);
    // Similar case in October (published): 409 first, then applied immediately once confirmed.
    const body = { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL, alsoSimilar: true };
    let res = await postJ(base, '/api/bookkeeping/decisions', G, body);
    assert.equal(res.status, 409);
    assert.equal((await res.json()).code, 'published_month');
    assert.equal(s.order.length, 0, 'nothing written before confirming');
    res = await postJ(base, '/api/bookkeeping/decisions', G, { ...body, confirmPublished: true });
    const r = await res.json();
    assert.equal(res.status, 200, r.message);
    assert.equal(s.latestT('J-4').report_line, 'Travel', 'similar case applied now');
    assert.equal(s.latestT('J-4').start_period, '2026-11-01');
    // "This month" follows each case's own booked month (the similar case is reopened first:
    // "also similar" only covers movements still to decide).
    s.reviewLog.push({ movement_key: 'J-4', status: 'unreviewed', comment: 'reopen' });
    const thisMonth = { parts: [{ ...TRAVEL.parts[0], this_month: true }] };
    await postJ(base, '/api/bookkeeping/decisions', G, { ...body, treatment: thisMonth, confirmPublished: true });
    assert.equal(s.latestT('J-4').start_period, '2026-10-01');
    // Text only: pending for the assistant, ledger untouched.
    const n = s.treatments.length;
    const t = await (await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', freeText: 'Ask the accountant' })).json();
    assert.equal(t.applied, undefined);
    assert.equal(s.treatments.length, n);
    assert.equal(s.log.at(-1).status, 'pending_apply');
    // Treatment together with split/timing is refused.
    assert.equal((await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: TRAVEL, timing: { kind: 'one_month', month: '2026-11' } })).status, 400);
    assert.ok(cleared.n >= 2);
  }, store);
});

test('the finance ledger cache can be cleared, and an in-flight read does not refill it', async () => {
  let calls = 0;
  let release;
  const load = createFinanceLedgerCache(async () => { calls++; if (calls === 1) await new Promise(r => { release = r; }); return [calls]; }, 60_000);
  const first = load();
  await new Promise(r => setTimeout(r, 5));
  load.clear();
  release();
  await first;
  const second = await load();
  assert.equal(calls, 2, 'stale in-flight result was not cached');
  assert.deepEqual(second.rows, [2]);
  await load();
  assert.equal(calls, 2, 'cached again');
  load.clear();
  await load();
  assert.equal(calls, 3);
});

test('category, subcategory and detail are validated, saved with the parts and suggested per line', async () => {
  const ok = validateTreatment({ parts: [{ ...TRAVEL.parts[0], category: '  Advertising ', subcategory: 'Digital', detail: 'x'.repeat(300) }] }, ['Travel']);
  assert.ok(ok.ok);
  assert.equal(ok.value[0].category, 'Advertising');
  assert.equal(ok.value[0].detail.length, 200);
  const sql = buildTreatmentInsert('d1', ['J-1'], ok.value, 'a@b', null);
  assert.match(sql.query, /p\.category, p\.subcategory, p\.detail/);
  assert.match(sql.query, /JSON_VALUE\(j, '\$\.detail'\)/);
  assert.equal(JSON.parse(sql.params.parts)[0].subcategory, 'Digital');
  // A different classification is a different booking.
  assert.equal(sameTreatment(ok.value, [{ ...ok.value[0], subcategory: 'Print' }]), false);
  assert.equal(sameTreatment(ok.value, [{ ...ok.value[0] }]), true);
  // Prefill from the current lines.
  const pre = treatmentFromLines([{ period: '2026-11-01', report_line: 'Marketing', amount: 10, category: 'Advertising', subcategory: 'Digital', detail: 'Meta ads' }], { bookedMonth: '2026-11' });
  assert.deepEqual([pre[0].category, pre[0].subcategory, pre[0].detail], ['Advertising', 'Digital', 'Meta ads']);
  // Suggestions: parameterised, most used first.
  const q = buildClassificationQuery("Marketing'; DROP");
  assert.ok(!q.query.includes('DROP'));
  assert.match(q.query, /report_line = @reportLine/);
  assert.match(q.query, /ORDER BY n DESC/);
  await withTreatmentApp(async base => {
    assert.ok([401, 403].includes((await get(base, '/api/bookkeeping/classification?line=Marketing', null)).status));
    const r = await (await get(base, '/api/bookkeeping/classification?line=Marketing', G)).json();
    assert.equal(r.rows[0].category, 'Advertising');
    assert.equal((await get(base, '/api/bookkeeping/classification', G)).status, 400);
  });
});

test('transfer between group companies: counterpart and kind required, never in the P&L', () => {
  const part = { ...TRAVEL.parts[0], report_line: INTERCOMPANY_LINE, category: INTERCOMPANY_CATEGORY };
  const lines = ['Travel', INTERCOMPANY_LINE];
  assert.equal(validateTreatment({ parts: [{ ...part, subcategory: 'Contribution', detail: 'Intercompany: PV → ' }] }, lines).ok, false);
  assert.equal(validateTreatment({ parts: [{ ...part, subcategory: 'Contribution', detail: intercompanyDetail('PV', 'PV') }] }, lines).ok, false);
  assert.equal(validateTreatment({ parts: [{ ...part, subcategory: 'Gift', detail: intercompanyDetail('PV', 'LSG') }] }, lines).ok, false);
  const v = validateTreatment({ parts: [{ ...part, subcategory: 'Loan', detail: intercompanyDetail('PV', 'Campus Varese SSD') }] }, lines);
  assert.ok(v.ok, v.error);
  assert.equal(v.value[0].detail, 'Intercompany: PV → Campus Varese SSD');
  const pv = previewTreatment(v.value, 1000);
  assert.equal(pv[0].pv + pv[0].vb, 0);
  assert.equal(pv[0].excluded, 1000);
});

test('after taking movements out, the whole-case answer covers only the movements still open', async () => {
  await withTreatmentApp(async (base, s) => {
    let res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'selected_movements', movementKeys: ['J-1'], treatment: TRAVEL });
    assert.equal(res.status, 200, (await res.json()).message);
    const cur = await (await get(base, '/api/bookkeeping/treatment/current?case=tcase', G)).json();
    assert.equal(cur.movements, 2, 'J-1 is no longer part of the open case');
    const other = { parts: [{ ...TRAVEL.parts[0], report_line: 'Marketing', category: 'Advertising' }] };
    res = await postJ(base, '/api/bookkeeping/decisions', G, { caseKey: 'tcase', scope: 'whole_case', treatment: other });
    assert.equal(res.status, 200, (await res.json()).message);
    const last = s.log.filter(x => x.status === 'applied').at(-1);
    assert.deepEqual(last.movement_keys, ['J-2']);
    assert.equal(s.latestT('J-1').report_line, 'Travel', 'the movement decided on its own keeps its decision');
    assert.equal(s.latestT('J-2').report_line, 'Marketing');
  });
});

// ---- Read-only Invoices and Preview -------------------------------------------------
import { shapeInvoices, filterInvoices, parseInvoiceQuery, invoiceMonths, shapePreview, romeMonth } from '../server/bookkeepingInvoices.ts';

const INV_DOCS = [
  { doc_id: 'D1', supplier_name: 'Società Àlfa', doc_type: 'TD01', doc_number: 'A/1', doc_date: { value: '2026-11-05' }, net: 100, total: 122, match_status: 'matched' },
  { doc_id: 'D2', supplier_name: 'Beta', doc_type: 'TD04', doc_number: 'NC-2', doc_date: { value: '2026-11-20' }, net: 50, total: 61, match_status: 'journal_not_exported_yet' },
  { doc_id: 'D3', supplier_name: 'Gamma', doc_type: 'TD01', doc_number: 'G3', doc_date: { value: '2026-12-01' }, net: 30, total: 36.6, match_status: 'matched_amount_differs' },
  { doc_id: 'D4', supplier_name: 'Delta', doc_type: 'TD01', doc_number: 'D4', doc_date: { value: '2026-12-02' }, net: 10, total: 12.2, match_status: 'not_in_journal' },
];
const INV_PROPOSED = [
  { doc_id: 'D4', period: { value: '2026-12-01' }, report_line: 'Office', amount: 5, basis: 'synthetic', status: 'proposed' },
  { doc_id: 'D4', period: { value: '2027-01-01' }, report_line: 'Office', amount: 5, basis: 'synthetic', status: 'question' },
];

test('invoices: credit notes negative, status groups, accent-insensitive search, month chips', () => {
  const { invoices, proposed } = shapeInvoices(INV_DOCS, INV_PROPOSED);
  const d2 = invoices.find(i => i.docId === 'D2');
  assert.equal(d2.net, -50); assert.equal(d2.total, -61); assert.equal(d2.status, 'not_yet');
  assert.equal(invoices.find(i => i.docId === 'D4').proposedRows, 2);
  assert.equal(proposed.get('D4')[1].period, '2027-01');
  assert.deepEqual(filterInvoices(invoices, parseInvoiceQuery({ status: 'not_yet' })).rows.map(r => r.docId), ['D4', 'D2']);
  assert.deepEqual(filterInvoices(invoices, parseInvoiceQuery({ q: 'societa alfa' })).rows.map(r => r.docId), ['D1']);
  assert.deepEqual(filterInvoices(invoices, parseInvoiceQuery({ q: 'nc-2' })).rows.map(r => r.docId), ['D2']);
  assert.deepEqual(filterInvoices(invoices, parseInvoiceQuery({ sort: 'net_asc', month: '2026-11' })).rows.map(r => r.docId), ['D2', 'D1']);
  // Unknown sort/status values fall back to safe defaults.
  const q = parseInvoiceQuery({ sort: 'net; DROP', status: 'x', month: 'bad' });
  assert.equal(q.sort, 'date_desc'); assert.equal(q.status, null); assert.equal(q.month, null);
  assert.deepEqual(invoiceMonths(invoices), [
    { month: '2026-11', count: 2, net: 50, journal: 1, notYet: 1, differs: 0 },
    { month: '2026-12', count: 2, net: 40, journal: 0, notYet: 1, differs: 1 },
  ]);
});

test('preview: club-direction amounts, VB excluded, month in progress left out of totals, estimates carry basis', () => {
  const P = (period, report_line, statement_section, origin, amount) => ({ period: { value: period }, report_line, statement_section, origin, amount });
  const preview = [
    P('2026-11-01', 'GameDay Rev', 'Revenue', 'management ledger', -1000),
    P('2026-11-01', 'Office', 'SG&A', 'management ledger', 300),
    P('2026-11-01', 'Office', 'SG&A', 'estimate', 100),
    P('2026-11-01', 'Interest (below EBIT)', 'Below EBITDA', 'management ledger', 50),
    P('2026-11-01', 'Varese Basketball', 'Cost of sales', 'management ledger', 999),
    P('2026-12-01', 'Office', 'SG&A', 'invoice not in the journal yet', 200),
    P('2027-01-01', 'Office', 'SG&A', 'management ledger', 10),
  ];
  const budget = [
    { period: { value: '2026-11-01' }, report_line: 'GameDay Rev', statement_section: 'Revenue', budget: 900 },
    { period: { value: '2026-11-01' }, report_line: 'Office', statement_section: 'SG&A', budget: -500 },
    { period: { value: '2026-11-01' }, report_line: 'Varese Basketball Rev', statement_section: 'Revenue', budget: 5000 },
  ];
  const estimates = [{ period: { value: '2026-11-01' }, report_line: 'Office', category: 'Rent', detail: 'syn', amount: 100, basis: 'taken equal to October' }];
  const r = shapePreview(preview, estimates, budget, '2026-12');
  assert.deepEqual(r.months.map(m => m.month), ['2026-11', '2026-12']);
  const nov = r.months[0];
  assert.equal(nov.revenue, 1000); assert.equal(nov.costs, 400); assert.equal(nov.ebitda, 600);
  assert.equal(nov.budgetEbitda, 400); assert.equal(nov.difference, 200);
  assert.equal(nov.costOrigins.estimate, 100);
  const office = nov.lines.find(l => l.reportLine === 'Office');
  assert.equal(office.difference, 100); // cost under budget is good for the club
  assert.equal(office.estimates[0].basis, 'taken equal to October');
  assert.equal(nov.lines.find(l => l.reportLine === 'GameDay Rev').difference, 100);
  assert.equal(nov.lines.some(l => l.reportLine.startsWith('Varese Basketball')), false);
  assert.equal(nov.lines.find(l => l.reportLine === 'Interest (below EBIT)').inEbitda, false);
  assert.equal(r.months[1].inProgress, true);
  assert.equal(r.totals.months, 1); assert.equal(r.totals.ebitda, 600);
  assert.match(romeMonth(Date.UTC(2026, 11, 31, 23, 30)), /^2027-01$/);
});

test('invoices/preview routes: explicit permission, no-store, code-only failures that are not cached, no writes', async () => {
  let calls = 0; let fail = true;
  const app = express();
  registerBookkeepingRoutes(app, {
    store: makeStore(),
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['bookkeeping'], accessLevel: 'full' } : null),
    getUserByEmail: async email => USERS[email] ?? null,
    getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [],
    getUserNamesByEmails: async () => ({}),
    loadInvoices: async () => { calls += 1; if (fail) throw Object.assign(new Error('SYNTHETIC ROW TEXT'), { code: 'boom' }); return shapeInvoices(INV_DOCS, INV_PROPOSED); },
    loadPreview: async () => ({ preview: [], estimates: [], budget: [] }),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = []; const orig = console.error; console.error = (...a) => errors.push(a.join(' '));
  try {
    for (const path of ['/api/bookkeeping/invoices', '/api/bookkeeping/preview', '/api/bookkeeping/invoice?id=D4']) {
      assert.equal((await get(base, path, 'admin@example.invalid')).status, 403);
      assert.equal((await get(base, path, 'full@example.invalid')).status, 403);
    }
    let res = await get(base, '/api/bookkeeping/invoices', G);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await res.json(), { success: false, code: 'invoices_unavailable' });
    assert.ok(!errors.join('\n').includes('SYNTHETIC'));
    fail = false;
    res = await get(base, '/api/bookkeeping/invoices?status=not_yet', G);
    const body = await res.json();
    assert.equal(res.status, 200); assert.equal(body.total, 2); assert.ok(body.updatedAt);
    await get(base, '/api/bookkeeping/invoices', G);
    assert.equal(calls, 2); // the failure was not cached; the success is
    const detail = await (await get(base, `/api/bookkeeping/invoice?id=${encodeURIComponent('D4')}`, G)).json();
    assert.equal(detail.proposed.length, 2);
    assert.equal((await get(base, '/api/bookkeeping/invoice?id=nope', G)).status, 404);
    const preview = await get(base, '/api/bookkeeping/preview', G);
    assert.equal(preview.status, 200);
    assert.equal(preview.headers.get('cache-control'), 'private, no-store');
  } finally { console.error = orig; server.close(); }
});

test('hash: invoices and preview tabs round-trip', () => {
  const h = buildHash({ tab: 'invoices', filters: { bookedMonth: '2026-11', status: 'not_yet', q: 'alfa' } });
  const p = parseHash(h);
  assert.equal(p.tab, 'invoices'); assert.equal(p.filters.status, 'not_yet'); assert.equal(p.filters.bookedMonth, '2026-11');
  assert.equal(parseHash('#bookkeeping?tab=preview').tab, 'preview');
  assert.equal(parseHash('#bookkeeping?tab=nonsense').tab, 'review');
});

// ---- Finance section (explicit `finance` permission) -----------------------------------
import { shapePl, shapeBs, shapeCf, registerFinanceReportRoutes, monthEndDate } from '../server/financeReports.ts';
import { FINANCE_PAGE } from '../server/bookkeepingAccess.ts';

const FIN_USERS = {
  'admin@example.invalid': { id: 1, email: 'admin@example.invalid', role: 'admin', access_level: 'full', status: 'active', is_external: false, perms: ['hub', 'cost', 'pnl', 'bookkeeping'] },
  'fin@example.invalid': { id: 7, email: 'fin@example.invalid', role: 'user', access_level: 'partial', status: 'active', is_external: false, perms: ['finance'] },
  'finext@example.invalid': { id: 8, email: 'finext@example.invalid', role: 'user', access_level: 'partial', status: 'active', is_external: true, perms: ['finance'] },
};
const PLR = (period, report_line, statement_section, kind, actual, budget, closed_month) => ({ period, report_line, statement_section, kind, actual, budget, closed_month });
const PL_ROWS = [
  PLR('2026-07-01', 'GameDay Rev', 'Revenue', 'Revenue', 100, 90, true),
  PLR('2026-08-01', 'GameDay Rev', 'Revenue', 'Revenue', 50, 80, true),
  PLR('2026-09-01', 'GameDay Rev', 'Revenue', 'Revenue', null, 70, false),
  PLR('2026-07-01', 'BOps', 'Cost of sales', 'Cost', -40, -50, true),
  PLR('2026-08-01', 'BOps', 'Cost of sales', 'Cost', -60, -50, true),
  PLR('2026-07-01', 'Office', 'SG&A', 'Cost', -10, -10, true),
  PLR('2026-07-01', 'Financial', 'SG&A', 'Cost', -5, -2, true),
  PLR('2026-08-01', 'Interest (below EBIT)', 'Below EBITDA', 'Cost', -1, -3, true),
];

test('finance P&L: fiscal year Jul–Jun, closed months only, below-EBITDA lines, YTD on closed months', () => {
  const r = shapePl(PL_ROWS);
  assert.equal(r.fiscalYear, '2026/27');
  assert.equal(r.months.length, 12); assert.equal(r.months[0].month, '2026-07'); assert.equal(r.months[11].month, '2027-06');
  assert.deepEqual(r.closedMonths, ['2026-07', '2026-08']);
  assert.equal(r.revenue.subtotal.actual[2], null); // open month: budget only
  assert.equal(r.revenue.subtotal.budget[2], 70);
  assert.deepEqual(r.revenue.subtotal.ytd, { actual: 150, budget: 170, variance: -20, variancePct: -20 / 170 });
  assert.deepEqual(r.costs.map(c => c.title), ['Cost of sales', 'SG&A']);
  assert.ok(!r.costs[1].lines.some(l => l.label === 'Financial'));
  assert.deepEqual(r.below.lines.map(l => l.label), ['Interest (below EBIT)', 'Financial']);
  assert.equal(r.ebitda.ytd.actual, 150 - 100 - 10);
  assert.equal(r.ebitda.ytd.variance, 40 - (170 - 100 - 10)); // cost-side variance positive = good
  assert.equal(r.net.ytd.actual, 40 - 6);
});

test('finance balance sheet: opening + closed month ends, totals and change vs opening', () => {
  const B = (month_end, ord, side, block, line, amount) => ({ month_end, ord, side, block, line, amount });
  const rows = [
    B('2026-06-01', 10, 'Assets', 'Fixed assets', 'Tangible', 100), B('2026-06-01', 40, 'Equity', 'Equity', 'Capital', 60), B('2026-06-01', 60, 'Liabilities', 'Current liabilities', 'Payables', 40),
    B('2026-07-01', 10, 'Assets', 'Fixed assets', 'Tangible', 130), B('2026-07-01', 40, 'Equity', 'Equity', 'Capital', 60), B('2026-07-01', 60, 'Liabilities', 'Current liabilities', 'Payables', 65),
    B('2026-09-01', 10, 'Assets', 'Fixed assets', 'Tangible', 999),
  ];
  const r = shapeBs(rows, ['2026-07', '2026-08']);
  assert.deepEqual(r.columns.map(c => c.date), ['2026-06-30', '2026-07-31']); // September is not closed
  assert.equal(r.sides[0].total[1], 130); assert.equal(r.sides[1].total[1], 125);
  assert.deepEqual(r.difference, [0, 5]);
  assert.equal(r.sides[0].change, 30);
  assert.equal(monthEndDate('2027-02-01'), '2027-02-28');
});

test('finance cash flow: closed months, block subtotals, year to date', () => {
  const C = (period, ord, block, line, amount) => ({ period, ord, block, line, amount });
  const r = shapeCf([
    C('2026-07-01', 1, 'Operating', 'Result', -10), C('2026-07-01', 2, 'Operating', 'Payables', 4), C('2026-08-01', 1, 'Operating', 'Result', -5),
    C('2026-07-01', 4, 'Investing', 'Capex', -3), C('2026-07-01', 90, 'To reconcile', 'Unbalanced', 1), C('2026-07-01', 99, 'Net change in cash', 'Net change', -8),
    C('2026-12-01', 1, 'Operating', 'Result', -999),
  ], ['2026-07', '2026-08']);
  assert.deepEqual(r.months, ['2026-07', '2026-08']);
  assert.deepEqual(r.blocks.map(b => b.block), ['Operating', 'Investing']);
  assert.deepEqual(r.blocks[0].subtotal, [-6, -5]); assert.equal(r.blocks[0].ytd, -11);
  assert.equal(r.reconcile.ytd, 1); assert.equal(r.net.ytd, -8);
});

test('finance routes: explicit permission only (admin/full/external denied), no-store, code-only failures', async () => {
  let fail = true;
  const app = express();
  registerFinanceReportRoutes(app, {
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['finance'], accessLevel: 'full' } : null),
    getUserByEmail: async email => FIN_USERS[email] ?? null,
    getUserPermissions: async id => Object.values(FIN_USERS).find(u => u.id === id)?.perms ?? [],
    loadPl: async () => { if (fail) throw Object.assign(new Error('SYNTHETIC ROW TEXT'), { code: 'boom' }); return PL_ROWS; },
    loadBs: async () => [], loadCf: async () => [], now: () => Date.now(),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = []; const orig = console.error; console.error = (...a) => errors.push(a.join(' '));
  try {
    for (const path of ['/api/finance/access', '/api/finance/pl', '/api/finance/bs', '/api/finance/cf']) {
      assert.equal((await get(base, path)).status, 401);
      assert.equal((await get(base, path, 'admin@example.invalid')).status, 403);
      assert.equal((await get(base, path, 'finext@example.invalid')).status, 403);
    }
    let res = await get(base, '/api/finance/pl', 'fin@example.invalid');
    assert.equal(res.status, 503); assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual(await res.json(), { success: false, code: 'pl_unavailable' });
    assert.ok(!errors.join('\n').includes('SYNTHETIC'));
    fail = false;
    res = await get(base, '/api/finance/pl', 'fin@example.invalid');
    const body = await res.json();
    assert.equal(res.status, 200); assert.deepEqual(body.closedMonths, ['2026-07', '2026-08']); assert.ok(body.updatedAt);
    assert.equal((await get(base, '/api/finance/bs', 'fin@example.invalid')).status, 200);
    assert.equal((await get(base, '/api/finance/cf', 'fin@example.invalid')).status, 200);
  } finally { console.error = orig; server.close(); }
});

test('finance board report: 3-page PDF for an authorised user, 401/403 otherwise, code-only failures', async () => {
  let fail = false;
  const BSR = [
    { month_end: '2026-06-01', ord: 10, side: 'Assets', block: 'Fixed assets', line: 'Tangible', amount: 100 },
    { month_end: '2026-07-01', ord: 10, side: 'Assets', block: 'Fixed assets', line: 'Tangible', amount: 130 },
  ];
  const CFR = [{ period: '2026-07-01', ord: 1, block: 'Operating', line: 'Result', amount: -10 }];
  const app = express();
  registerFinanceReportRoutes(app, {
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['finance'], accessLevel: 'full' } : null),
    getUserByEmail: async email => FIN_USERS[email] ?? null,
    getUserPermissions: async id => Object.values(FIN_USERS).find(u => u.id === id)?.perms ?? [],
    loadPl: async () => { if (fail) throw Object.assign(new Error('SYNTHETIC ROW TEXT'), { code: 'boom' }); return PL_ROWS; },
    loadBs: async () => BSR, loadCf: async () => CFR,
    loadSiteStatus: async () => ({ publishedThrough: '2026-08', dataAsOf: '2026-12-08T10:00:00.000Z' }),
    fastRefresh: { rebuildNow: async () => {}, onRefreshed: () => {} },
    now: () => Date.now(),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = []; const orig = console.error; console.error = (...a) => errors.push(a.join(' '));
  try {
    assert.equal((await get(base, '/api/finance/report.pdf')).status, 401);
    assert.equal((await get(base, '/api/finance/report.pdf', 'admin@example.invalid')).status, 403);
    assert.equal((await get(base, '/api/finance/report.pdf', 'finext@example.invalid')).status, 403);
    const res = await get(base, '/api/finance/report.pdf?tz=Europe/Rome', 'fin@example.invalid');
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    assert.equal(res.headers.get('cache-control'), 'private, no-store');
    assert.match(res.headers.get('content-disposition'), /filename="PV_Management_Accounts_2026-08\.pdf"/);
    const pdf = Buffer.from(await res.arrayBuffer()).toString('latin1');
    assert.ok(pdf.startsWith('%PDF-'));
    assert.equal((pdf.match(/\/Type \/Page\b/g) ?? []).length, 3);
    assert.match(pdf, /\/Count 3\b/);
    fail = true;
    await get(base, '/api/finance/data-status?refresh=1', 'fin@example.invalid'); // drops the cached reports
    const bad = await get(base, '/api/finance/report.pdf', 'fin@example.invalid');
    assert.equal(bad.status, 503); assert.deepEqual(await bad.json(), { success: false, code: 'report_unavailable' });
    assert.ok(!errors.join('\n').includes('SYNTHETIC'));
  } finally { console.error = orig; server.close(); }
});

// ---- P&L cell detail (/api/finance/pl-detail) ----------------------------------------
import { resolvePlDetail } from '../server/financeReports.ts';
import { fetchFinancePl, fetchFinancePlDetail, PL_DETAIL_QUERY } from '../src/services/bigQueryService.ts';
import { plLineLabel } from '../src/utils/plLabels.ts';

const PL_VB_ROWS = [
  ...PL_ROWS,
  PLR('2026-07-01', 'Varese Basketball Rev', 'Revenue', 'Revenue', 20, 15, true),
  PLR('2026-07-01', 'Varese Basketball', 'Cost of sales', 'Cost', -7, -5, true),
  PLR('2026-08-01', 'Varese Basketball SG&A', 'SG&A', 'Cost', -3, -4, true),
];

test('P&L: Varese Basketball lines sit in their sections and count in every total; display labels only', () => {
  const r = shapePl(PL_VB_ROWS);
  assert.ok(r.revenue.lines.some(l => l.label === 'Varese Basketball Rev'));
  assert.ok(r.costs.find(c => c.title === 'Cost of sales').lines.some(l => l.label === 'Varese Basketball'));
  assert.ok(r.costs.find(c => c.title === 'SG&A').lines.some(l => l.label === 'Varese Basketball SG&A'));
  assert.equal(r.revenue.subtotal.ytd.actual, 150 + 20);
  assert.equal(r.ebitda.ytd.actual, 150 + 20 - 100 - 7 - 10 - 3);
  assert.equal(r.net.ytd.actual, 150 + 20 - 100 - 7 - 10 - 3 - 6);
  assert.equal(plLineLabel('Varese Basketball Rev'), 'Varese Basketball – Sales');
  assert.equal(plLineLabel('Varese Basketball'), 'Varese Basketball – Cost of sales');
  assert.equal(plLineLabel('Varese Basketball SG&A'), 'Varese Basketball – SG&A');
  assert.equal(plLineLabel('GameDay Rev'), 'GameDay Rev');
});

test('P&L detail: cells resolve to the P&L grouping; unknown lines and open months are refused', () => {
  const r = shapePl(PL_VB_ROWS);
  assert.deepEqual(resolvePlDetail(r, 'GameDay Rev', '2026-07'), { lines: ['GameDay Rev'], months: ['2026-07'] });
  assert.deepEqual(resolvePlDetail(r, 'GameDay Rev', 'ytd').months, ['2026-07', '2026-08']);
  assert.deepEqual(resolvePlDetail(r, '__all_revenue__', 'ytd').lines.sort(), ['GameDay Rev', 'Varese Basketball Rev']);
  assert.deepEqual(resolvePlDetail(r, '__section__', '2026-07', 'SG&A').lines.sort(), ['Office', 'Varese Basketball SG&A']);
  const ebitda = resolvePlDetail(r, '__ebitda__', 'ytd').lines;
  assert.ok(!ebitda.includes('Financial') && !ebitda.includes('Interest (below EBIT)') && ebitda.includes('Varese Basketball'));
  assert.equal(resolvePlDetail(r, '__all__', 'ytd').lines.length, ebitda.length + 2);
  assert.deepEqual(resolvePlDetail(r, 'Nope', '2026-07'), { error: 'bad_line' });
  assert.deepEqual(resolvePlDetail(r, '__section__', '2026-07', 'Nope'), { error: 'bad_line' });
  assert.deepEqual(resolvePlDetail(r, 'GameDay Rev', '2026-09'), { error: 'bad_month' });
  // Fixed SQL: parameters only.
  assert.match(PL_DETAIL_QUERY, /report_line IN UNNEST\(@lines\) AND period IN UNNEST\(@periods\)/);
  assert.match(PL_DETAIL_QUERY, /LIMIT @limit/);
});

test('P&L detail route: explicit finance permission, no-store, 400 on bad input, sums match the cell, code-only failures', async () => {
  let fail = false; const calls = [];
  const entry = (period, reportLine, amount, description) => ({ period, reportLine, entryType: 'Purchase', bookedDate: null, company: 'PV', description, sourceText: null, documentRef: null, accountCode: null, accountName: null, businessUnit: null, category: null, subcategory: null, accrualRule: null, ruleSource: null, amountBooked: amount, amount, movementKey: null });
  const ENTRIES = [entry('2026-07-01', 'GameDay Rev', 60, 'SYNTHETIC ROW A'), entry('2026-07-01', 'GameDay Rev', 40, 'SYNTHETIC ROW B'), entry('2026-08-01', 'GameDay Rev', 50, 'SYNTHETIC ROW C'), entry('2026-07-01', 'Varese Basketball Rev', 20, 'SYNTHETIC VB')];
  const app = express();
  registerFinanceReportRoutes(app, {
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['finance'], accessLevel: 'full' } : null),
    getUserByEmail: async email => FIN_USERS[email] ?? null,
    getUserPermissions: async id => Object.values(FIN_USERS).find(u => u.id === id)?.perms ?? [],
    loadPl: async () => PL_VB_ROWS, loadBs: async () => [], loadCf: async () => [],
    loadPlDetail: async (lines, months) => {
      calls.push([lines, months]);
      if (fail) throw Object.assign(new Error('SYNTHETIC ROW TEXT'), { code: 'boom' });
      const rows = ENTRIES.filter(e => lines.includes(e.reportLine) && months.includes(e.period.slice(0, 7)));
      return { total: rows.reduce((s, r) => s + r.amount, 0), count: rows.length, truncated: false, rows };
    },
    loadSiteStatus: async () => ({ publishedThrough: '2026-08', dataAsOf: null }),
    fastRefresh: { rebuildNow: async () => {}, onRefreshed: () => {} },
    now: () => Date.now(),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = []; const logs = []; const origE = console.error; const origL = console.log;
  console.error = (...a) => errors.push(a.join(' ')); console.log = (...a) => logs.push(a.join(' '));
  const F = 'fin@example.invalid';
  try {
    const path = '/api/finance/pl-detail?line=GameDay%20Rev&month=2026-07';
    assert.equal((await get(base, path)).status, 401);
    assert.equal((await get(base, path, 'admin@example.invalid')).status, 403);
    assert.equal((await get(base, path, 'finext@example.invalid')).status, 403);
    assert.equal(calls.length, 0);
    assert.equal((await get(base, '/api/finance/pl-detail?line=Nope&month=2026-07', F)).status, 400);
    assert.equal((await get(base, '/api/finance/pl-detail?line=GameDay%20Rev&month=2026-09', F)).status, 400);
    assert.equal((await get(base, '/api/finance/pl-detail?line=GameDay%20Rev&month=july', F)).status, 400);
    assert.equal(calls.length, 0);

    const res = await get(base, path, F);
    assert.equal(res.status, 200); assert.equal(res.headers.get('cache-control'), 'private, no-store');
    const body = await res.json();
    const pl = await (await get(base, '/api/finance/pl', F)).json();
    const cellValue = pl.revenue.lines.find(l => l.label === 'GameDay Rev').actual[0];
    assert.ok(Math.abs(body.rows.reduce((s, r) => s + r.amount, 0) - cellValue) < 0.01, 'rows add up to the P&L cell');
    assert.equal(body.total, cellValue); assert.equal(body.count, 2); assert.equal(body.line, 'GameDay Rev'); assert.equal(body.month, '2026-07');

    const rev = await (await get(base, '/api/finance/pl-detail?line=__all_revenue__&month=ytd', F)).json();
    assert.ok(Math.abs(rev.total - pl.revenue.subtotal.ytd.actual) < 0.01, 'Total revenue YTD incl. Varese Basketball');

    const n = calls.length; await get(base, path, F); assert.equal(calls.length, n, 'cached for 10 minutes');
    await get(base, '/api/finance/data-status?refresh=1', F);
    fail = true;
    const bad = await get(base, path, F);
    assert.equal(bad.status, 503); assert.deepEqual(await bad.json(), { success: false, code: 'pl_detail_unavailable' });
    fail = false;
    assert.equal((await get(base, path, F)).status, 200, 'failures are not cached');
    assert.ok(![...errors, ...logs].join('\n').includes('SYNTHETIC'), 'row contents never logged');
  } finally { console.error = origE; console.log = origL; server.close(); }
});

const hasBq = !!process.env.GOOGLE_CLOUD_CREDENTIALS;
test('P&L detail (live BigQuery): entries for a line/month add up to the P&L cell within €0.01', { skip: !hasBq && 'no BigQuery credentials' }, async () => {
  const pl = shapePl(await fetchFinancePl());
  const month = pl.closedMonths.at(-1);
  assert.ok(month, 'at least one closed month');
  const lines = [...pl.revenue.lines, ...pl.costs.flatMap(c => c.lines)];
  for (const name of ['Merchandising Rev', 'Varese Basketball Rev', 'Varese Basketball', 'Varese Basketball SG&A']) {
    const row = lines.find(l => l.label === name);
    assert.ok(row, `${name} is on the P&L`);
    const i = pl.months.findIndex(m => m.month === month);
    const detail = await fetchFinancePlDetail([name], [month]);
    assert.ok(Math.abs(detail.total - row.actual[i]) < 0.01, `${name} ${month}: entries ${detail.total} vs cell ${row.actual[i]}`);
    if (!detail.truncated) assert.ok(Math.abs(detail.rows.reduce((s, r) => s + r.amount, 0) - row.actual[i]) < 0.01);
  }
});

test('finance permission is explicit-only, like bookkeeping', () => {
  const all = ['hub', 'cost', BOOKKEEPING_PAGE, FINANCE_PAGE];
  assert.deepEqual(impliedPages(all), ['hub', 'cost']);
  assert.deepEqual(resolveGrantedPages(all, 'full', ['hub'], { external: false }).sort(), ['cost', 'hub']);
  assert.deepEqual(resolveGrantedPages(all, 'full', [FINANCE_PAGE], { external: false }).sort(), ['cost', 'finance', 'hub']);
  assert.deepEqual(resolveGrantedPages(all, 'partial', [FINANCE_PAGE, BOOKKEEPING_PAGE], { external: true }), []);
});

// ---- Automatic classification (rule-book score) -----------------------------------------
import { shapeRuleBook, RULE_BOOK_QUERY } from '../server/bookkeepingRuleBook.ts';
import { orderRuleBookRows } from '../src/components/bookkeeping/RuleBookScore.tsx';

test('rule-book score: fixed read-only query, shaping and headline order', () => {
  assert.match(RULE_BOOK_QUERY, /^SELECT [^;]+ FROM `ticketing-migration\.finance\.inv_rule_book_score` ORDER BY measured_on, version$/);
  const rows = shapeRuleBook([
    { measured_on: { value: '2026-12-08' }, test_months: 'Oct-Nov 2026', version: 'v2', invoices: null, amount: { toFixed() {}, toString: () => '478521' }, right_pct: '96.1', ask_pct: '3.5', wrong_pct: '0.3', right_when_decides_pct: '99.6', in_sample: true, note: 'n' },
    { measured_on: { value: '2026-12-08' }, test_months: 'Oct-Nov 2026', version: 'v10', invoices: 12, amount: '1', right_pct: '97', ask_pct: null, wrong_pct: '1', right_when_decides_pct: null, in_sample: false, note: null },
    { measured_on: { value: '2026-11-01' }, test_months: 'Sep 2026', version: 'v9', invoices: 3, amount: '1', right_pct: '50', ask_pct: '40', wrong_pct: '10', right_when_decides_pct: '83', in_sample: false, note: null },
  ]);
  assert.equal(rows[0].amount, 478521); assert.equal(rows[0].invoices, null); assert.equal(rows[0].inSample, true); assert.equal(rows[1].askPct, null);
  assert.deepEqual(orderRuleBookRows(rows).map(r => r.version), ['v9', 'v2', 'v10']); // latest date, then highest version (numeric)
});

test('rule-book score route: explicit bookkeeping permission, no-store, cached, code-only failure', async () => {
  let calls = 0; let fail = true;
  const app = express();
  registerBookkeepingRoutes(app, {
    store: makeStore(),
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['bookkeeping'], accessLevel: 'full' } : null),
    getUserByEmail: async email => USERS[email] ?? null,
    getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [],
    getUserNamesByEmails: async () => ({}),
    loadRuleBook: async () => { calls++; if (fail) throw Object.assign(new Error('SYNTHETIC NOTE'), { code: 'boom' }); return [{ version: 'v1', rightPct: 73 }]; },
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const errors = []; const orig = console.error; console.error = (...a) => errors.push(a.join(' '));
  try {
    const path = '/api/bookkeeping/rule-book-score';
    assert.equal((await get(base, path)).status, 401);
    assert.equal((await get(base, path, 'admin@example.invalid')).status, 403);
    assert.equal((await get(base, path, 'full@example.invalid')).status, 403);
    let res = await get(base, path, 'granted@example.invalid');
    assert.equal(res.status, 503); assert.deepEqual(await res.json(), { success: false, code: 'rule_book_unavailable' });
    assert.ok(!errors.join('\n').includes('SYNTHETIC'));
    fail = false;
    res = await get(base, path, 'granted@example.invalid');
    assert.equal(res.status, 200); assert.match(res.headers.get('cache-control'), /no-store/);
    assert.deepEqual((await res.json()).rows, [{ version: 'v1', rightPct: 73 }]);
    await get(base, path, 'granted@example.invalid');
    assert.equal(calls, 2, 'second success served from the 10-minute cache');
  } finally { console.error = orig; server.close(); }
});

// ---- Data status + Refresh (Bookkeeping and Finance) --------------------------------------
import { parsePublishedThrough, parseIsoTime, SITE_STATUS_QUERY, createReadCache } from '../server/sectionDataStatus.ts';
import { createFastRefresher, REFRESH_FAST_CALL, DEBOUNCE_MS, SAFETY_EVERY_MS } from '../server/financeFastRefresh.ts';
import { toFastSql, FAST_TABLES } from '../src/services/financeFastTables.ts';

test('data status: published_through comes from finance.site_settings, parsed to YYYY-MM', () => {
  assert.match(SITE_STATUS_QUERY, /FROM `ticketing-migration\.finance\.site_settings` WHERE key IN \('published_through', 'fast_refreshed_at'\)/);
  assert.equal(parseIsoTime('2026-12-08T16:51:34Z'), '2026-12-08T16:51:34.000Z');
  assert.equal(parseIsoTime(''), null);
  assert.equal(parsePublishedThrough('2026-11-01'), '2026-11');
  assert.equal(parsePublishedThrough({ value: '2026-11' }), '2026-11');
  assert.equal(parsePublishedThrough(null), null);
  assert.equal(parsePublishedThrough('soon'), null);
});

test('read cache: clear() drops the copy and ignores a read already running', async () => {
  let n = 0; let release;
  const cache = createReadCache(() => (++n === 1 ? new Promise(r => { release = r; }) : Promise.resolve(n)), () => 1000, 600_000, 30_000);
  const first = cache(false);
  cache.clear();
  release(1); await first;
  assert.equal(cache.cachedAt(), null, 'stale read not stored after clear');
  assert.equal((await cache(false)).value, 2);
  assert.equal((await cache(false)).value, 2, 'served from cache');
  cache.clear();
  assert.equal((await cache(false)).value, 3);
});

test('bookkeeping data-status: explicit permission, refresh drops the server caches', async () => {
  let ruleBookReads = 0; let workloadReads = 0; let publishedReads = 0; let rebuilds = 0;
  const app = express();
  registerBookkeepingRoutes(app, {
    store: makeStore(),
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['bookkeeping'], accessLevel: 'full' } : null),
    getUserByEmail: async email => USERS[email] ?? null,
    getUserPermissions: async id => Object.values(USERS).find(u => u.id === id)?.perms ?? [],
    getUserNamesByEmails: async () => ({}),
    loadRuleBook: async () => { ruleBookReads++; return []; },
    loadWorkload: async () => { workloadReads++; return { months: [] }; },
    loadSiteStatus: async () => { publishedReads++; return { publishedThrough: '2026-11', dataAsOf: '2026-12-08T16:51:34.000Z' }; },
    fastRefresh: { noteWrite: () => {}, rebuildNow: async () => { rebuilds++; }, onRefreshed: () => () => {} },
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const path = '/api/bookkeeping/data-status';
    assert.equal((await get(base, path)).status, 401);
    assert.equal((await get(base, path, 'admin@example.invalid')).status, 403);
    assert.equal((await get(base, `${path}?refresh=1`, 'full@example.invalid')).status, 403);
    const G = 'granted@example.invalid';
    let res = await get(base, path, G);
    assert.equal(res.status, 200); assert.match(res.headers.get('cache-control'), /no-store/);
    const body = await res.json();
    assert.equal(body.source, 'BigQuery'); assert.equal(body.publishedThrough, '2026-11'); assert.ok(body.updatedAt);
    assert.equal(body.dataAsOf, '2026-12-08T16:51:34.000Z');
    await get(base, '/api/bookkeeping/rule-book-score', G); await get(base, '/api/bookkeeping/workload', G);
    await get(base, '/api/bookkeeping/rule-book-score', G); await get(base, '/api/bookkeeping/workload', G); await get(base, path, G);
    assert.deepEqual([ruleBookReads, workloadReads, publishedReads], [1, 1, 1], 'cached for 10 minutes');
    assert.equal((await get(base, `${path}?refresh=1`, G)).status, 200);
    await get(base, '/api/bookkeeping/rule-book-score', G); await get(base, '/api/bookkeeping/workload', G);
    assert.deepEqual([ruleBookReads, workloadReads, publishedReads], [2, 2, 2], 'refresh bypasses the caches');
    assert.equal(rebuilds, 1, 'refresh waits for one rebuild of the stored copies');
  } finally { server.close(); }
});

test('finance data-status: explicit finance permission, refresh re-reads the reports, code-only failure', async () => {
  let plReads = 0; let failPublished = false; let failRebuild = false; let ledgerClears = 0;
  const app = express();
  registerFinanceReportRoutes(app, {
    authenticateUser: req => (req.headers['x-test-user'] ? { email: req.headers['x-test-user'], permissions: ['finance'], accessLevel: 'full' } : null),
    getUserByEmail: async email => FIN_USERS[email] ?? null,
    getUserPermissions: async id => Object.values(FIN_USERS).find(u => u.id === id)?.perms ?? [],
    loadPl: async () => { plReads++; return PL_ROWS; }, loadBs: async () => [], loadCf: async () => [],
    loadSiteStatus: async () => { if (failPublished) throw Object.assign(new Error('SYNTHETIC'), { code: 'x' }); return { publishedThrough: '2026-11', dataAsOf: null }; },
    fastRefresh: { rebuildNow: async () => { if (failRebuild) throw Object.assign(new Error('SYNTHETIC'), { code: 'y' }); }, onRefreshed: () => () => {} },
    clearLedgerCache: () => { ledgerClears++; },
    now: () => Date.now(),
  });
  const server = app.listen(0);
  const base = `http://127.0.0.1:${server.address().port}`;
  const orig = console.error; console.error = () => {};
  try {
    const path = '/api/finance/data-status';
    assert.equal((await get(base, path)).status, 401);
    assert.equal((await get(base, path, 'admin@example.invalid')).status, 403);
    assert.equal((await get(base, path, 'finext@example.invalid')).status, 403);
    const F = 'fin@example.invalid';
    assert.equal((await (await get(base, path, F)).json()).publishedThrough, '2026-11');
    await get(base, '/api/finance/pl', F); await get(base, '/api/finance/pl', F);
    assert.equal(plReads, 1);
    failPublished = true;
    const res = await get(base, `${path}?refresh=1`, F);
    assert.equal(res.status, 503); assert.deepEqual(await res.json(), { success: false, code: 'status_unavailable' });
    await get(base, '/api/finance/pl', F);
    assert.equal(plReads, 2, 'caches were dropped even though the status read failed');
    assert.ok(ledgerClears >= 1, 'shared finance ledger cache dropped too');
    failPublished = false; failRebuild = true;
    const rb = await get(base, `${path}?refresh=1`, F);
    assert.equal(rb.status, 503); assert.deepEqual(await rb.json(), { success: false, code: 'rebuild_failed' });
  } finally { console.error = orig; server.close(); }
});

// ---- Stored copies (`_t` tables) and refresh_fast scheduling ----------------------------
test('fast SQL: listed views become their `_t` copies; base tables and *_base names are untouched', () => {
  const sql = 'SELECT * FROM `ticketing-migration.finance.fin_pl_monthly` a JOIN `ticketing-migration.finance.bk_movement_lines_base` b JOIN `ticketing-migration.finance.bk_movement_lines` c JOIN `ticketing-migration.finance.bk_reviews` r';
  const out = toFastSql(sql);
  assert.match(out, /`ticketing-migration\.finance\.fin_pl_monthly_t` a/);
  assert.match(out, /`ticketing-migration\.finance\.bk_movement_lines_base` b/);
  assert.match(out, /`ticketing-migration\.finance\.bk_movement_lines_t` c/);
  assert.match(out, /`ticketing-migration\.finance\.bk_reviews` r/);
  assert.equal(Object.keys(FAST_TABLES).length, 10);
  const status = toFastSql('SELECT * FROM `ticketing-migration.finance.bk_movements_status` s');
  assert.match(status, /bk_movements_status_t/); assert.match(status, /fast_refreshed_at/, 'recent reviews overlaid live');
  assert.doesNotMatch(status, /`ticketing-migration\.finance\.bk_movements_status`/);
  assert.equal(toFastSql('SELECT 1 FROM `ticketing-migration.finance.bk_reviews`'), 'SELECT 1 FROM `ticketing-migration.finance.bk_reviews`');
  assert.equal(REFRESH_FAST_CALL, 'CALL `ticketing-migration.finance.refresh_fast`()');
});

function fakeClock() {
  let t = 0; const timers = [];
  return {
    now: () => t,
    setTimer: (fn, ms) => { const h = { at: t + ms, fn }; timers.push(h); return h; },
    clearTimer: h => { const i = timers.indexOf(h); if (i >= 0) timers.splice(i, 1); },
    async advance(ms) {
      const end = t + ms;
      for (;;) {
        timers.sort((a, b) => a.at - b.at);
        const next = timers[0];
        if (!next || next.at > end) break;
        timers.shift(); t = next.at; next.fn();
        await new Promise(r => setImmediate(r));
      }
      t = end;
      await new Promise(r => setImmediate(r));
    },
    pending: () => timers.length,
  };
}

test('refresh_fast: writes never wait, at most one run per 60 s, never two at once, one queued run', async () => {
  const clock = fakeClock();
  let calls = 0; let concurrent = 0; let maxConcurrent = 0; const finish = [];
  let cleared = 0;
  const r = createFastRefresher({
    ...clock, log: () => {},
    call: () => { calls++; concurrent++; maxConcurrent = Math.max(maxConcurrent, concurrent); return new Promise(res => finish.push(() => { concurrent--; res(); })); },
    state: async () => ({ refreshedAt: 0, lastWriteAt: null }),
  });
  r.onRefreshed(() => { cleared++; });
  r.start(); await clock.advance(0);
  assert.equal(calls, 0, 'fresh copies and no writes: safety net does nothing');
  r.noteWrite(); r.noteWrite();
  assert.equal(calls, 0, 'the write returns before any rebuild');
  await clock.advance(0);
  assert.equal(calls, 1, 'first write after a long quiet period runs at once');
  r.noteWrite(); r.noteWrite(); r.noteWrite();
  await clock.advance(120_000);
  assert.equal(calls, 1, 'never two at once');
  finish.shift()(); await clock.advance(0);
  assert.equal(cleared, 1, 'caches cleared when a run finishes');
  await clock.advance(0);
  assert.equal(calls, 2, 'exactly one queued run after writes during the run');
  finish.shift()(); await clock.advance(0);
  r.noteWrite(); await clock.advance(DEBOUNCE_MS - 1);
  assert.equal(calls, 2, 'debounced to one start per 60 s');
  r.noteWrite(); await clock.advance(1);
  assert.equal(calls, 3);
  finish.shift()(); await clock.advance(0);
  assert.equal(maxConcurrent, 1);
  r.stop();
});

test('refresh_fast: Refresh button waits; joins a running rebuild; safety net rules', async () => {
  const clock = fakeClock();
  let calls = 0; let state = { refreshedAt: 0, lastWriteAt: null };
  const r = createFastRefresher({ ...clock, log: () => {}, call: async () => { calls++; }, state: async () => state });
  await r.rebuildNow();
  assert.equal(calls, 1, 'button runs and waits even when nothing changed');
  // Safety net
  await clock.advance(16 * 60_000);
  await r.safetyCheck(); assert.equal(calls, 1, 'older than 15 min but no write since: no run');
  state = { refreshedAt: 0, lastWriteAt: 1000 };
  await r.safetyCheck(); assert.equal(calls, 2, 'older than 15 min with a write since: run');
  state = { refreshedAt: clock.now(), lastWriteAt: clock.now() + 1 };
  await r.safetyCheck(); assert.equal(calls, 2, 'fresh copies: no run');
  state = { refreshedAt: clock.now() - 6 * 3_600_000 - 1, lastWriteAt: null };
  await r.safetyCheck(); assert.equal(calls, 3, 'older than 6 h: run');
  assert.ok(SAFETY_EVERY_MS === 15 * 60_000);
  // A failed call surfaces to the button
  const bad = createFastRefresher({ ...clock, log: () => {}, call: async () => { throw Object.assign(new Error('x'), { code: 'z' }); }, state: async () => state });
  await assert.rejects(bad.rebuildNow());
});
