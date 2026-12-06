import crypto from 'crypto';
import type express from 'express';
import type { BookkeepingUser } from './bookkeepingAccess';
import type { BookkeepingStore } from './bookkeepingStore';
import { BK_CASE_APPROVE_LIMIT, type DecisionRow } from './bookkeepingCases';
import { DECISION_SCOPES, keepsTreatment, parseOptions, validateAnswer, type DecisionScope } from '../src/components/bookkeeping/decisionRules';

type Guarded = (handler: (req: express.Request, res: express.Response, user: BookkeepingUser) => Promise<void>) => express.RequestHandler;

export interface CaseRouteContext {
  store: BookkeepingStore;
  guarded: Guarded;
  fail: (res: express.Response, where: string, error: unknown) => void;
  names: (emails: string[]) => Promise<Record<string, string>>;
  /** Clear the movement summary cache after a write. */
  invalidate: () => void;
  newId?: () => string;
  published: PublishedGuard;
}

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const key = (v: unknown) => (typeof v === 'string' && v.length > 0 && v.length <= 200 ? v : null);
const amountOf = (r: Record<string, unknown>) => {
  for (const k of ['amount_booked', 'ledger_amount']) if (r[k] !== null && r[k] !== undefined) return Number(r[k]);
  return Number(r.debit ?? 0) - Number(r.credit ?? 0);
};
const bad = (res: express.Response, message: string, status = 400) => { res.status(status).json({ success: false, message }); };
const DECISION_ID = /^[0-9a-f-]{8,64}$/i;
const decisionId = (v: unknown) => (typeof v === 'string' && DECISION_ID.test(v) ? v : null);
const reasonOf = (v: unknown) => (typeof v === 'string' ? v.trim().slice(0, 1000) : '');

export const PUBLISHED_MESSAGE = 'This month is already published on the site. The change will alter published numbers once applied.';
export type PublishedGuard = (req: express.Request, res: express.Response, months: unknown[]) => Promise<boolean>;

/**
 * Writes that touch a month at or before the site's published cut-off need an
 * explicit `confirmPublished: true`; otherwise 409 with code `published_month`.
 * Returns true when the write may go ahead (a response was sent otherwise).
 */
export function makePublishedGuard(store: Pick<BookkeepingStore, 'publishedThrough'>): PublishedGuard {
  return async (req, res, months) => {
    const list = [...new Set(months.filter((m): m is string => typeof m === 'string' && /^\d{4}-\d{2}$/.test(m)))];
    if (!list.length) return true;
    let through: string | null;
    try { through = await store.publishedThrough(); }
    catch { res.status(503).json({ success: false, message: 'Could not check which months are published. Please retry.' }); return false; }
    if (!through) return true;
    const hit = list.filter(m => m <= through!).sort();
    if (!hit.length || (req.body ?? {}).confirmPublished === true) return true;
    res.status(409).json({ success: false, code: 'published_month', months: hit, publishedThrough: through, message: PUBLISHED_MESSAGE });
    return false;
  };
}

/** Cases arrive with options as JSON text; the client gets a clean array. */
export function presentCase(row: Record<string, unknown>) {
  return { ...row, options: parseOptions(row.options), amount: amountOf(row) };
}

/**
 * Stage 2 routes: review by cases and append-only decisions. All of them run
 * behind the same per-request database permission check as the rest.
 */
export function registerCaseRoutes(app: express.Application, ctx: CaseRouteContext) {
  const { store, guarded, fail, published } = ctx;
  const newId = ctx.newId ?? (() => crypto.randomUUID());

  const withDecidedNames = async (rows: Record<string, unknown>[]) => {
    const emails = [...new Set(rows.flatMap(r => [r.decided_by, r.status_by]).filter((e): e is string => typeof e === 'string' && e.includes('@')))];
    const names = emails.length ? await ctx.names(emails) : {};
    return rows.map(r => ({
      ...r,
      decided_by_name: typeof r.decided_by === 'string' ? names[r.decided_by] ?? r.decided_by : null,
      status_by_name: typeof r.status_by === 'string' ? names[r.status_by] ?? r.status_by : null,
    }));
  };
  /** "Reviewed by <name> · decision applied": the engine reviews in the decider's name. */
  const withCaseNames = async (rows: Record<string, unknown>[]) => {
    const emails = [...new Set(rows.map(r => r.last_decided_by).filter((e): e is string => typeof e === 'string' && e.includes('@')))];
    const names = emails.length ? await ctx.names(emails) : {};
    return rows.map(r => ({ ...r, last_decided_by_name: typeof r.last_decided_by === 'string' ? names[r.last_decided_by] ?? r.last_decided_by : null }));
  };

  app.get('/api/bookkeeping/cases/months', guarded(async (_req, res) => {
    try {
      const [months, through] = await Promise.all([store.caseMonths(), store.publishedThrough().catch(() => null)]);
      res.json({ success: true, months, publishedThrough: through });
    }
    catch (error) { fail(res, 'case months', error); }
  }));

  app.get('/api/bookkeeping/cases', guarded(async (req, res) => {
    const month = typeof req.query.month === 'string' && MONTH.test(req.query.month) ? req.query.month : null;
    if (!month) return bad(res, 'Choose a month');
    try { res.json({ success: true, month, cases: await withCaseNames((await store.cases(month)).map(presentCase)) }); }
    catch (error) { fail(res, 'cases', error); }
  }));

  app.get('/api/bookkeeping/cases/:key', guarded(async (req, res) => {
    const caseKey = key(req.params.key);
    if (!caseKey || caseKey === 'months') return bad(res, 'Missing case');
    try {
      const c = await store.caseByKey(caseKey);
      if (!c) return bad(res, 'Case not found', 404);
      res.json({ success: true, case: (await withCaseNames([presentCase(c)]))[0] });
    } catch (error) { fail(res, 'case', error); }
  }));

  app.get('/api/bookkeeping/cases/:key/movements', guarded(async (req, res) => {
    const caseKey = key(req.params.key);
    if (!caseKey) return bad(res, 'Missing case');
    try {
      const rows = await store.caseMovements(caseKey);
      const emails = [...new Set(rows.map(r => r.reviewed_by).filter((e): e is string => typeof e === 'string'))];
      const names = emails.length ? await ctx.names(emails) : {};
      res.json({ success: true, rows: rows.map(r => ({ ...r, reviewer_name: typeof r.reviewed_by === 'string' ? names[r.reviewed_by] ?? r.reviewed_by : null })) });
    } catch (error) { fail(res, 'case movements', error); }
  }));

  app.get('/api/bookkeeping/cases/:key/similar', guarded(async (req, res) => {
    const caseKey = key(req.params.key);
    if (!caseKey) return bad(res, 'Missing case');
    try {
      const cases = await store.similarCases(caseKey);
      res.json({ success: true, count: cases.length, movements: cases.reduce((a, c) => a + Number(c.n_movements ?? 0), 0), cases });
    } catch (error) { fail(res, 'similar cases', error); }
  }));

  app.post('/api/bookkeeping/decisions', guarded(async (req, res, user) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    const caseKey = key(body.caseKey);
    const scope = DECISION_SCOPES.find(s => s === body.scope) as DecisionScope | undefined;
    if (!caseKey) return bad(res, 'Missing case');
    if (!scope) return bad(res, 'Unknown scope');
    const alsoSimilar = body.alsoSimilar === true;
    if (alsoSimilar && scope !== 'whole_case') return bad(res, 'Similar cases can only be included for the whole case');
    const requested = Array.isArray(body.movementKeys) ? [...new Set(body.movementKeys.map(key).filter((k): k is string => !!k))] : [];
    const supersedes = body.supersedes === undefined || body.supersedes === null ? null : decisionId(body.supersedes);
    if (body.supersedes && !supersedes) return bad(res, 'Unknown decision');
    try {
      const theCase = await store.caseByKey(caseKey);
      if (!theCase) return bad(res, 'Case not found', 404);
      const previous = supersedes ? await store.decisionById(supersedes) : null;
      if (supersedes && !previous) return bad(res, 'Unknown decision', 404);
      let covered: string[];
      let total: number;
      if (scope === 'this_movement' || scope === 'selected_movements') {
        if (!requested.length) return bad(res, 'Select at least one movement');
        if (scope === 'this_movement' && requested.length !== 1) return bad(res, 'Choose exactly one movement');
        const members = await store.caseMovements(caseKey);
        const byKey = new Map(members.map(m => [String(m.movement_key), m]));
        if (requested.some(k => !byKey.has(k))) return bad(res, 'Some movements are not in this case; refresh and try again');
        covered = requested;
        total = requested.reduce((a, k) => a + amountOf(byKey.get(k)!), 0);
      } else {
        covered = (await store.caseMemberKeys([caseKey])).get(caseKey) ?? [];
        total = amountOf(theCase);
      }
      if (!covered.length) return bad(res, 'This case has no movements');

      const options = parseOptions(theCase.options);
      const answer = validateAnswer(body, options, total);
      if (!answer.ok) return bad(res, answer.error!);
      const { chosenOption, freeText, split, timing } = answer.value!;
      if (split?.mode === 'amount' && alsoSimilar) return bad(res, 'Use percentages to apply a split to several cases');

      // Reviewed straight away only when the answer keeps today's treatment.
      const keeps = !split && !timing && keepsTreatment(chosenOption, theCase as { report_lines?: string; business_units?: string });
      const similar = alsoSimilar ? await store.similarCases(caseKey) : [];
      const similarMembers = similar.length ? await store.caseMemberKeys(similar.map(c => String(c.case_key))) : new Map<string, string[]>();
      const previousKeys = Array.isArray(previous?.movement_keys) ? (previous!.movement_keys as string[]) : [];
      if (!await published(req, res, [theCase.booked_month, ...similar.map(c => c.booked_month), ...await store.movementMonths([...new Set([...covered, ...previousKeys])])])) return;
      const batchId = newId();
      const treatment = (extra: Record<string, unknown>) => ({
        keeps_treatment: keeps, chosen_option: chosenOption, free_text: freeText, timing, split: split ?? null,
        from_case: caseKey, batch_id: batchId,
        current: { report_lines: theCase.report_lines ?? null, business_units: theCase.business_units ?? null, accrual_rules: theCase.accrual_rules ?? null },
        ...extra,
      });
      const question = String(theCase.question ?? '');
      const rows: DecisionRow[] = [{
        decisionId: newId(),
        caseKey: scope === 'this_movement' ? null : caseKey,
        movementKeys: covered, scope, question, chosenOption, freeText, split,
        proposedTreatment: treatment({
          ...(scope === 'rule_from_now_on'
            ? { rule: { company: theCase.company ?? null, counterparty: theCase.counterparty ?? null, xero_account: theCase.xero_account ?? null, account_name: theCase.account_name ?? null, from_month: theCase.booked_month ?? null } }
            : {}),
          ...(supersedes ? { supersedes } : {}),
        }),
        decidedBy: user.email,
      }];
      for (const c of similar) {
        const keys = similarMembers.get(String(c.case_key)) ?? [];
        if (!keys.length) continue;
        rows.push({
          decisionId: newId(), caseKey: String(c.case_key), movementKeys: keys, scope: 'whole_case', question,
          chosenOption, freeText, split, proposedTreatment: treatment({ similar_to: caseKey }), decidedBy: user.email,
        });
      }
      // Replacing a decision never edits it: a pending one first gets a 'withdrawn' row
      // (separate, earlier statement), and the movements it had marked reviewed reopen.
      if (previous && supersedes) {
        if (previous.status === 'pending_apply' || previous.status === 'needs_info') await store.withdrawDecision(supersedes, user.email, `Replaced by ${rows[0].decisionId}`);
        await store.reopenTagged(`decision:${supersedes}`, user.email, `Replaced by decision ${rows[0].decisionId}`);
      }
      await store.insertDecisions(rows);
      const allKeys = rows.flatMap(r => r.movementKeys);
      let reviewed = 0;
      // The decision is the approval: when it keeps today's treatment its movements are reviewed now, tagged with the decision.
      if (keeps) for (const r of rows) reviewed += await store.insertReviews(r.movementKeys, 'reviewed', user.email, `decision:${r.decisionId} ${chosenOption ?? ''}`.trim().slice(0, 1000));
      ctx.invalidate();
      res.json({ success: true, decisionIds: rows.map(r => r.decisionId), cases: rows.length, covered: allKeys.length, keepsTreatment: keeps, reviewed, supersedes });
    } catch (error) { fail(res, 'decision insert', error); }
  }));

  app.post('/api/bookkeeping/cases/approve', guarded(async (req, res, user) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    try {
      let caseKeys: string[];
      if (typeof body.closingMonth === 'string') {
        if (!MONTH.test(body.closingMonth)) return bad(res, 'Choose a month');
        caseKeys = (await store.cases(body.closingMonth)).filter(c => c.opinion_kind === 'closing' && Number(c.n_left ?? c.n_open) > 0 && c.last_decision_status !== 'needs_info').map(c => String(c.case_key));
        if (!caseKeys.length) { res.json({ success: true, cases: 0, count: 0 }); return; }
      } else {
        caseKeys = Array.isArray(body.caseKeys) ? [...new Set(body.caseKeys.map(key).filter((k): k is string => !!k))] : [];
        if (!caseKeys.length) return bad(res, 'Select at least one case');
        if (caseKeys.length > BK_CASE_APPROVE_LIMIT) return bad(res, `At most ${BK_CASE_APPROVE_LIMIT} cases per action`);
        const known = await store.caseMemberKeys(caseKeys);
        if (caseKeys.some(k => !known.has(k))) return bad(res, 'Some cases no longer exist; refresh and try again');
      }
      const months = typeof body.closingMonth === 'string' ? [body.closingMonth] : (await Promise.all(caseKeys.map(k => store.caseByKey(k)))).map(c => c?.booked_month);
      if (!await published(req, res, months)) return;
      // Hashes are read in the INSERT; only routine/closing cases are approved in bulk.
      // The batch id in the comment lets "Undo this batch" reopen exactly these movements.
      const batchId = newId();
      const count = await store.approveCases(caseKeys, user.email, `batch:${batchId}`);
      ctx.invalidate();
      res.json({ success: true, cases: caseKeys.length, count, batchId });
    } catch (error) { fail(res, 'case approve', error); }
  }));

  app.get('/api/bookkeeping/decisions', guarded(async (req, res) => {
    const status = ['pending_apply', 'applied', 'needs_info', 'withdrawn'].find(s => s === req.query.status);
    try { res.json({ success: true, decisions: await withDecidedNames(await store.decisions(status)) }); }
    catch (error) { fail(res, 'decisions', error); }
  }));

  /**
   * Withdraw. Waiting (or needs-info) decisions get a 'withdrawn' row and the
   * movements they marked reviewed reopen. An applied decision is reverted: a NEW
   * decision (pending_apply, revert_of) asks the engine to put it back as before.
   */
  app.post('/api/bookkeeping/decisions/:id/withdraw', guarded(async (req, res, user) => {
    const id = decisionId(req.params.id);
    if (!id) return bad(res, 'Unknown decision');
    try {
      const d = await store.decisionById(id);
      if (!d) return bad(res, 'Unknown decision', 404);
      if (d.status === 'withdrawn') return bad(res, 'This decision was already withdrawn', 409);
      const keys = Array.isArray(d.movement_keys) ? (d.movement_keys as string[]) : [];
      if (!await published(req, res, [d.booked_month, ...await store.movementMonths(keys)])) return;
      if (d.status === 'applied') {
        const revertId = newId();
        const n = await store.revertDecision(revertId, id, user.email);
        if (!n) return bad(res, 'This decision changed in the meantime; refresh and try again', 409);
        ctx.invalidate();
        res.json({ success: true, reverted: true, decisionId: revertId });
        return;
      }
      const n = await store.withdrawDecision(id, user.email, reasonOf((req.body ?? {}).reason) || 'Withdrawn in the app');
      if (!n) return bad(res, 'This decision changed in the meantime; refresh and try again', 409);
      await store.reopenTagged(`decision:${id}`, user.email, `Decision ${id} withdrawn`);
      ctx.invalidate();
      res.json({ success: true, reverted: false });
    } catch (error) { fail(res, 'decision withdraw', error); }
  }));

  /** Full history, newest first, of a case, a movement or one decision chain. */
  app.get('/api/bookkeeping/decisions/history', guarded(async (req, res) => {
    const q = req.query as Record<string, unknown>;
    const target = key(q.case) ? { caseKey: key(q.case)! } : key(q.movement) ? { movementKey: key(q.movement)! } : decisionId(q.decision) ? { decisionId: decisionId(q.decision)! } : null;
    if (!target) return bad(res, 'Choose a case, movement or decision');
    try { res.json({ success: true, history: await withDecidedNames(await store.decisionHistory(target)) }); }
    catch (error) { fail(res, 'decision history', error); }
  }));

  /** Reopen a case: its reviewed movements go back to "to do" (new 'unreviewed' rows). */
  app.post('/api/bookkeeping/cases/:key/reopen', guarded(async (req, res, user) => {
    const caseKey = key(req.params.key);
    if (!caseKey) return bad(res, 'Missing case');
    try {
      const theCase = await store.caseByKey(caseKey);
      if (!theCase) return bad(res, 'Case not found', 404);
      if (!await published(req, res, [theCase.booked_month])) return;
      const count = await store.reopenCase(caseKey, user.email, reasonOf((req.body ?? {}).reason));
      ctx.invalidate();
      res.json({ success: true, count });
    } catch (error) { fail(res, 'case reopen', error); }
  }));

  app.get('/api/bookkeeping/reviews/batches', guarded(async (_req, res) => {
    try {
      const rows = await store.batches();
      const emails = [...new Set(rows.map(r => r.reviewed_by).filter((e): e is string => typeof e === 'string'))];
      const names = emails.length ? await ctx.names(emails) : {};
      res.json({ success: true, batches: rows.map(r => ({ ...r, reviewer_name: typeof r.reviewed_by === 'string' ? names[r.reviewed_by] ?? r.reviewed_by : null })) });
    } catch (error) { fail(res, 'review batches', error); }
  }));

  /** Undo a bulk approval: reopens exactly the movements still reviewed by that batch. */
  app.post('/api/bookkeeping/reviews/batches/:id/undo', guarded(async (req, res, user) => {
    const id = decisionId(req.params.id);
    if (!id) return bad(res, 'Unknown batch');
    try {
      const keys = await store.taggedKeys(`batch:${id}`);
      if (!keys.length) return bad(res, 'Unknown batch', 404);
      if (!await published(req, res, await store.movementMonths(keys))) return;
      const count = await store.reopenTagged(`batch:${id}`, user.email, reasonOf((req.body ?? {}).reason) || `Undo batch ${id}`);
      ctx.invalidate();
      res.json({ success: true, count });
    } catch (error) { fail(res, 'batch undo', error); }
  }));
}

export { withDecidedNamesFor };
/** Names for decision rows in the movement detail. */
async function withDecidedNamesFor(rows: Record<string, unknown>[], names: (emails: string[]) => Promise<Record<string, string>>) {
  const emails = [...new Set(rows.map(r => r.decided_by).filter((e): e is string => typeof e === 'string'))];
  const map = emails.length ? await names(emails) : {};
  return rows.map(r => ({ ...r, decided_by_name: typeof r.decided_by === 'string' ? map[r.decided_by] ?? r.decided_by : null }));
}
