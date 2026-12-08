import crypto from 'crypto';
import type express from 'express';
import type { BookkeepingUser } from './bookkeepingAccess';
import type { BookkeepingStore } from './bookkeepingStore';
import { BK_CASE_APPROVE_LIMIT, type DecisionRow } from './bookkeepingCases';
import {
  DECISION_SCOPES, keepsTreatment, parseOptions, periodOf, previewLines, validateAnswer, validateTreatment,
  type DecisionScope, type TreatmentPart,
} from '../src/components/bookkeeping/decisionRules';
import { isTreatable } from './bookkeepingTreatments';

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

/** Month-by-month PV / VB of ledger lines (summed over movements). */
const monthly = (rows: Record<string, unknown>[]) => previewLines(rows.map(r => ({ month: String(r.month ?? ''), report_line: r.report_line == null ? null : String(r.report_line), amount: Number(r.amount ?? 0) })));
/** Per report line totals (before/after lists). */
const byLine = (rows: Record<string, unknown>[]) => {
  const m = new Map<string, number>();
  for (const r of rows) { const k = r.report_line == null ? '' : String(r.report_line); m.set(k, (m.get(k) ?? 0) + Number(r.amount ?? 0)); }
  return [...m].map(([report_line, amount]) => ({ report_line, amount: Math.round(amount * 100) / 100 })).sort((a, b) => Math.abs(b.amount) - Math.abs(a.amount));
};
const ledgerChange = (before: Record<string, unknown>[], after: Record<string, unknown>[]) => ({
  before: { lines: byLine(before), months: monthly(before) }, after: { lines: byLine(after), months: monthly(after) },
});
const parseJson = (v: unknown): Record<string, any> => {
  if (v && typeof v === 'object') return v as Record<string, any>;
  if (typeof v !== 'string' || !v) return {};
  try { const x = JSON.parse(v); return x && typeof x === 'object' ? x : {}; } catch { return {}; }
};
/** Decisions written by this app straight into bk_treatments (not by the assistant). */
export const isImmediate = (d: Record<string, unknown> | null | undefined) => !!d && parseJson(d.proposed_treatment).ledger === 'bk_treatments';
/** Review comment of an immediate decision (exact match, so reopen never hits another id). */
export const decisionTag = (id: string) => `decision ${id}`;
export const APPLY_INCOMPLETE = 'The ledger was changed, but saving the decision did not finish. Retry to complete it.';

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

  /**
   * "Change this decision": the old one is never edited. Pending → 'withdrawn' row;
   * applied in Bookkeeping → 'withdrawn' row "Replaced by" (its ledger rows are
   * superseded by the newer treatment). Movements it had marked reviewed reopen.
   */
  const replacePrevious = async (previous: Record<string, unknown>, id: string, by: string, email: string) => {
    const note = `Replaced by ${by}`;
    if (previous.status === 'pending_apply' || previous.status === 'needs_info') await store.withdrawDecision(id, email, note);
    else if (previous.status === 'applied' && isImmediate(previous)) await store.markDecision(id, 'withdrawn', email, note);
    await store.reopenTagged(`decision:${id}`, email, `Replaced by decision ${by}`);
    if (isImmediate(previous)) await store.reopenTagged(decisionTag(id), email, `Replaced by decision ${by}`);
  };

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

  /** Suggestions for category / subcategory / detail on one report line (cached 10 min). */
  const classCache = new Map<string, { at: number; value: unknown }>();
  app.get('/api/bookkeeping/classification', guarded(async (req, res) => {
    const line = typeof req.query.line === 'string' && req.query.line.trim() ? req.query.line.trim().slice(0, 200) : null;
    if (!line) return bad(res, 'Choose the line');
    try {
      const hit = classCache.get(line);
      if (hit && Date.now() - hit.at < 600_000) { res.json(hit.value); return; }
      const value = { success: true, line, rows: await store.classification(line) };
      if (classCache.size > 100) classCache.clear();
      classCache.set(line, { at: Date.now(), value });
      res.json(value);
    } catch (error) { fail(res, 'classification', error); }
  }));

  app.get('/api/bookkeeping/report-lines', guarded(async (_req, res) => {
    try { res.json({ success: true, lines: await store.reportLines() }); }
    catch (error) { fail(res, 'report lines', error); }
  }));

  /**
   * What the booking form starts from: the current ledger lines of a case (or of
   * some of its movements), the active Bookkeeping treatment if they all share
   * one, and how many movements can't be re-treated here ('L-' keys).
   */
  app.get('/api/bookkeeping/treatment/current', guarded(async (req, res) => {
    const q = req.query as Record<string, unknown>;
    const caseKey = key(q.case);
    const listed = typeof q.keys === 'string' ? [...new Set(q.keys.split(',').map(key).filter((k): k is string => !!k))] : [];
    if (!caseKey && !listed.length) return bad(res, 'Choose a case or movements');
    if (listed.length > 500) return bad(res, 'Too many movements');
    try {
      let keys = listed;
      if (caseKey) {
        const members = (await store.caseMemberKeys([caseKey])).get(caseKey) ?? [];
        if (listed.length) { if (listed.some(k => !members.includes(k))) return bad(res, 'Some movements are not in this case; refresh and try again'); }
        else {
          const open = ((await store.caseOpenMembers([caseKey])).get(caseKey) ?? []).map(o => o.movement_key);
          keys = open.length ? open : members;
        }
      } else if ((await store.existingKeys(keys)).length !== keys.length) return bad(res, 'Some movements no longer exist; refresh and try again');
      const treatable = keys.filter(isTreatable);
      const [lines, active] = await Promise.all([store.ledgerLines(keys), store.activeTreatments(treatable)]);
      const ids = new Set(active.map(a => String(a.decision_id)));
      const governed = new Set(active.map(a => String(a.movement_key)));
      const shared = ids.size === 1 && treatable.every(k => governed.has(k)) ? [...ids][0] : null;
      const parts = shared ? active.filter(a => a.movement_key === treatable[0]).map(a => ({
        share: Number(a.share), report_line: String(a.report_line), pv_share: Number(a.pv_share), start_period: String(a.start_period), n_months: Number(a.n_months),
        category: a.category == null ? null : String(a.category), subcategory: a.subcategory == null ? null : String(a.subcategory), detail: a.detail == null ? null : String(a.detail),
      })) : null;
      res.json({
        success: true, movements: keys.length, treatable: treatable.length, notTreatable: keys.length - treatable.length,
        lines: lines.map(l => ({ month: l.month, report_line: l.report_line, amount: Number(l.amount ?? 0), category: l.category ?? null, subcategory: l.subcategory ?? null, detail: l.detail ?? null })),
        months: monthly(lines), activeDecisionId: shared, activeParts: parts,
      });
    } catch (error) { fail(res, 'current treatment', error); }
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
        // The whole-case answer covers the movements still to decide; movements already
        // decided on their own keep their decision. "Change this decision" covers what it covered.
        const members = (await store.caseMemberKeys([caseKey])).get(caseKey) ?? [];
        const open = (await store.caseOpenMembers([caseKey])).get(caseKey) ?? [];
        const prevKeys = previous && Array.isArray(previous.movement_keys) ? (previous.movement_keys as string[]).filter(k => members.includes(k)) : [];
        if (prevKeys.length) {
          covered = [...new Set([...prevKeys, ...open.map(o => o.movement_key)])];
          total = covered.length === members.length ? amountOf(theCase) : (await store.caseMovements(caseKey)).filter(m => covered.includes(String(m.movement_key))).reduce((a, m) => a + amountOf(m), 0);
        } else if (open.length && open.length < members.length) {
          covered = open.map(o => o.movement_key);
          total = open.reduce((a, o) => a + o.amount, 0);
        } else {
          covered = members;
          total = amountOf(theCase);
        }
      }
      if (!covered.length) return bad(res, 'This case has no movements');

      const options = parseOptions(theCase.options);
      const answer = validateAnswer(body, options, total);
      if (!answer.ok) return bad(res, answer.error!);
      const { chosenOption, freeText, split, timing, treatment: parts } = answer.value!;
      if (split?.mode === 'amount' && alsoSimilar) return bad(res, 'Use percentages to apply a split to several cases');
      if (parts) {
        const known = (await store.reportLines()).map(r => r.report_line);
        const v = validateTreatment({ parts }, known);
        if (!v.ok) return bad(res, v.error!);
      }

      // Reviewed straight away only when the answer keeps today's treatment.
      const keeps = !parts && !split && !timing && keepsTreatment(chosenOption, theCase as { report_lines?: string; business_units?: string });
      // A structured rule from now on is also applied now to the similar cases of the season.
      const similar = alsoSimilar || (parts && scope === 'rule_from_now_on') ? await store.similarCases(caseKey) : [];
      const similarOpen = similar.length ? await store.caseOpenMembers(similar.map(c => String(c.case_key))) : new Map<string, { movement_key: string }[]>();
      const similarMembers = new Map([...similarOpen].map(([k, v]) => [k, v.map(o => o.movement_key)]));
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
      // Retry after a partial failure: same ids, in the same order (idempotent on decision id).
      const retryIds = Array.isArray(body.retryIds) ? body.retryIds.map(decisionId) : [];
      if (retryIds.length && (retryIds.some(x => !x) || retryIds.length > 400)) return bad(res, 'Unknown decision');
      if (parts) {
        // Each row: its 'J-' movements change the ledger now; 'L-' movements go to the assistant.
        const plan: DecisionRow[] = [];
        const bookedMonth = new Map<string, string>([[caseKey, String(theCase.booked_month ?? '')], ...similar.map(c => [String(c.case_key), String(c.booked_month ?? '')] as [string, string])]);
        for (const r of rows) {
          const month = bookedMonth.get(r.caseKey ?? caseKey) || String(theCase.booked_month ?? '');
          const resolved: TreatmentPart[] = parts.map(p => (p.this_month && /^\d{4}-\d{2}/.test(month) ? { ...p, start_period: periodOf(month) } : p));
          const j = r.movementKeys.filter(isTreatable);
          const l = r.movementKeys.filter(k => !isTreatable(k));
          const pt = r.proposedTreatment as Record<string, unknown>;
          if (j.length) plan.push({ ...r, movementKeys: j, status: 'applied', appliedNote: 'Applied to the ledger in Bookkeeping', proposedTreatment: { ...pt, ledger: 'bk_treatments', parts: resolved } });
          if (l.length) plan.push({ ...r, decisionId: '', movementKeys: l, proposedTreatment: { ...pt, ledger: null, parts: resolved, not_treatable: true } });
        }
        plan.forEach((r, i) => { r.decisionId = retryIds[i] ?? (i === 0 ? rows[0].decisionId : r.decisionId || newId()); });
        if (retryIds.length && retryIds.length !== plan.length) return bad(res, 'This decision changed in the meantime; refresh and try again', 409);
        const applied = plan.filter(r => r.status === 'applied');
        const jKeys = applied.flatMap(r => r.movementKeys);
        if (previous && supersedes) await replacePrevious(previous, supersedes, plan[0].decisionId, user.email);
        const before = await store.ledgerLines(jKeys);
        // (a) the ledger: one statement per decision, guarded by its id.
        try {
          for (const r of applied) await store.insertTreatments(r.decisionId, r.movementKeys, (r.proposedTreatment as { parts: TreatmentPart[] }).parts, user.email, parts[0].note ?? null);
        } catch (error) {
          ctx.invalidate();
          const code = (error as any)?.code ?? 'unknown';
          console.error(`[bookkeeping] treatment insert failed (code: ${code})`);
          res.status(503).json({ success: false, code: 'apply_failed', step: 'ledger', decisionIds: plan.map(r => r.decisionId), message: 'Could not change the ledger. Nothing was saved for the remaining cases. Retry.' });
          return;
        }
        let step: 'decision' | 'review' = 'decision';
        try {
          const after = await store.ledgerLines(jKeys);
          const change = ledgerChange(before, after);
          for (const r of applied) (r.proposedTreatment as Record<string, unknown>).change = change;
          // (b) the decision rows (applied / pending for 'L-'), then (c) the reviews with the hash re-read after (a).
          await store.insertDecisions(plan);
          step = 'review';
          let reviewed = 0;
          for (const r of applied) reviewed += await store.insertDecisionReviews(r.movementKeys, 'reviewed', user.email, decisionTag(r.decisionId));
          ctx.invalidate();
          classCache.clear();
          res.json({
            success: true, applied: true, decisionIds: plan.map(r => r.decisionId), cases: rows.length, covered: plan.reduce((a, r) => a + r.movementKeys.length, 0),
            appliedMovements: jKeys.length, pendingMovements: plan.filter(r => r.status !== 'applied').reduce((a, r) => a + r.movementKeys.length, 0),
            keepsTreatment: false, reviewed, supersedes, change,
          });
        } catch (error) {
          ctx.invalidate();
          const code = (error as any)?.code ?? 'unknown';
          console.error(`[bookkeeping] decision ${step} step failed (code: ${code})`);
          res.status(503).json({ success: false, code: 'apply_incomplete', step, decisionIds: plan.map(r => r.decisionId), message: APPLY_INCOMPLETE });
        }
        return;
      }
      if (retryIds.length) rows.forEach((r, i) => { if (retryIds[i]) r.decisionId = retryIds[i]!; });
      // Replacing a decision never edits it: a pending one first gets a 'withdrawn' row
      // (separate, earlier statement), and the movements it had marked reviewed reopen.
      if (previous && supersedes) await replacePrevious(previous, supersedes, rows[0].decisionId, user.email);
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
      if (d.status === 'applied' && isImmediate(d)) {
        // Put it back as it was: 'withdrawn' ledger rows under a NEW decision, then its
        // decision row, the original's 'withdrawn' row and 'unreviewed' reviews.
        const revertId = newId();
        const treatable = keys.filter(isTreatable);
        const before = await store.ledgerLines(treatable);
        await store.withdrawTreatments(revertId, id, treatable, user.email);
        const after = await store.ledgerLines(treatable);
        const pt = parseJson(d.proposed_treatment);
        await store.insertDecisions([{
          decisionId: revertId, caseKey: (d.case_key as string | null) ?? null, movementKeys: treatable, scope: String(d.scope ?? 'whole_case'),
          question: String(d.question ?? ''), chosenOption: null, freeText: 'Put it back as it was before this decision', split: null,
          proposedTreatment: { revert_of: id, from_case: pt.from_case ?? null, keeps_treatment: false, ledger: 'bk_treatments', change: ledgerChange(before, after) },
          decidedBy: user.email, status: 'applied', appliedNote: 'Put back as it was in Bookkeeping',
        }]);
        await store.markDecision(id, 'withdrawn', user.email, `Put back as it was by ${revertId}`);
        await store.insertDecisionReviews(treatable, 'unreviewed', user.email, decisionTag(revertId));
        ctx.invalidate();
        res.json({ success: true, reverted: true, applied: true, decisionId: revertId, change: ledgerChange(before, after) });
        return;
      }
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

  /** Category suggestions cache: dropped by Refresh and after each rebuild of the stored copies. */
  return { clearCaches: () => classCache.clear() };
}

export { withDecidedNamesFor };
/** Names for decision rows in the movement detail. */
async function withDecidedNamesFor(rows: Record<string, unknown>[], names: (emails: string[]) => Promise<Record<string, string>>) {
  const emails = [...new Set(rows.map(r => r.decided_by).filter((e): e is string => typeof e === 'string'))];
  const map = emails.length ? await names(emails) : {};
  return rows.map(r => ({ ...r, decided_by_name: typeof r.decided_by === 'string' ? map[r.decided_by] ?? r.decided_by : null }));
}
