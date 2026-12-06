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
