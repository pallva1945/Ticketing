import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions, getUserNamesByEmails } from './db.js';
import { checkBookkeepingAccess, type BookkeepingAccessDeps, type BookkeepingUser } from './bookkeepingAccess';
import { bigQueryBookkeepingStore, type BookkeepingStore } from './bookkeepingStore';
import crypto from 'crypto';
import { loadFinanceLedger } from './financeLedgerStore';
import { loadBookkeepingWorkload, type WorkloadResponse } from './bookkeepingWorkload';
import { loadRuleBookScore, type RuleBookScore } from './bookkeepingRuleBook';
import { createReadCache, loadSiteStatus, registerDataStatusRoute, registerTimingLog, type SiteStatus } from './sectionDataStatus';
import { financeFastRefresher, type FastRefresher } from './financeFastRefresh';
import {
  filterInvoices, invoiceMonths, loadInvoiceData, loadPreviewSource, parseInvoiceQuery, romeMonth, shapePreview,
  INV_PAGE_SIZE, type InvoiceData, type PreviewSource,
} from './bookkeepingInvoices';
import { makePublishedGuard, presentCase, registerCaseRoutes, withDecidedNamesFor } from './bookkeepingCaseRoutes';
import { AI_VERDICTS, BK_BULK_LIMIT, BK_EXPLANATION_MAX, BK_EXPORT_LIMIT, BK_FEEDBACK_COMMENT_MAX, BK_PAGE_SIZE, parseFilters, toCsv, type AiVerdict } from './bookkeepingQuery';

const SUMMARY_TTL_MS = 60_000;
const FACETS_TTL_MS = 10 * 60_000;
const WORKLOAD_TTL_MS = 10 * 60_000;
const INVOICES_TTL_MS = 10 * 60_000;
/** "Refresh" re-reads BigQuery only when the cached copy is older than this. */
const REFRESH_MIN_AGE_MS = 30_000;

interface Deps extends BookkeepingAccessDeps {
  store: BookkeepingStore;
  loadWorkload: () => Promise<WorkloadResponse>;
  loadRuleBook: () => Promise<RuleBookScore[]>;
  /** finance.site_settings `published_through` + `fast_refreshed_at`, for the data-status panel. */
  loadSiteStatus: () => Promise<SiteStatus>;
  /** Rebuild of the stored copies (`_t` tables): after writes (background) and on Refresh (waited for). */
  fastRefresh: Pick<FastRefresher, 'noteWrite' | 'rebuildNow' | 'onRefreshed'>;
  loadInvoices: () => Promise<InvoiceData>;
  loadPreview: () => Promise<PreviewSource>;
  getUserNamesByEmails: (emails: string[]) => Promise<Record<string, string>>;
  now: () => number;
  newId?: () => string;
  /** Drop the shared finance ledger cache after a decision changed the ledger. */
  clearLedgerCache?: () => void;
}

const defaultDeps: Deps = {
  authenticateUser, getUserByEmail, getUserPermissions, getUserNamesByEmails,
  store: bigQueryBookkeepingStore, loadWorkload: loadBookkeepingWorkload, loadRuleBook: loadRuleBookScore, loadSiteStatus, fastRefresh: financeFastRefresher, loadInvoices: loadInvoiceData, loadPreview: loadPreviewSource, now: () => Date.now(),
  clearLedgerCache: () => loadFinanceLedger.clear(),
};

/**
 * Restricted Bookkeeping API. Every handler re-checks the explicit permission in
 * PostgreSQL. Row contents are never logged or echoed in error messages.
 */
export function registerBookkeepingRoutes(app: express.Application, overrides: Partial<Deps> = {}) {
  const deps: Deps = { ...defaultDeps, ...overrides };
  registerTimingLog(app, '/api/bookkeeping', 'bookkeeping');
  // Counts are identical for every permitted user; they are server-side only and are
  // invalidated on every write. Responses themselves are never cached (no-store).
  const summaryCache = new Map<string, { at: number; value: unknown }>();
  let facetsCache: { at: number; value: unknown } | null = null;
  // Read-only calculated hours; identical for every permitted user, never written by the app.
  let workloadCache: { at: number; value: WorkloadResponse } | null = null;
  let ruleBookCache: { at: number; value: RuleBookScore[] } | null = null;
  const published = makePublishedGuard(deps.store);
  const newId = deps.newId ?? (() => crypto.randomUUID());

  const fail = (res: express.Response, where: string, error: unknown) => {
    const code = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
    console.error(`[bookkeeping] ${where} failed (code: ${code})`);
    res.status(503).json({ success: false, message: 'Could not read the bookkeeping ledger from BigQuery. Please retry.' });
  };

  const guarded = (handler: (req: express.Request, res: express.Response, user: BookkeepingUser) => Promise<void>): express.RequestHandler =>
    async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      res.set('Vary', 'Cookie');
      let access;
      try { access = await checkBookkeepingAccess(req, deps); }
      catch { res.status(503).json({ success: false, message: 'Could not verify access.' }); return; }
      if (!access.ok) { res.status(access.status).json({ success: false, message: access.message }); return; }
      await handler(req, res, access.user);
    };

  const withNames = async (rows: Record<string, unknown>[]) => {
    const emails = [...new Set(rows.flatMap(r => [r.reviewed_by, r.explanation_author, r.author, r.user_email]).filter((e): e is string => typeof e === 'string' && e.includes('@')))];
    const names = emails.length ? await deps.getUserNamesByEmails(emails) : {};
    const name = (v: unknown) => (typeof v === 'string' ? names[v] ?? v : null);
    return rows.map(r => ({
      ...r,
      reviewer_name: name(r.reviewed_by),
      ...('explanation_author' in r ? { explanation_author_name: name(r.explanation_author) } : {}),
      ...('author' in r ? { author_name: name(r.author) } : {}),
      ...('user_email' in r ? { user_name: name(r.user_email) } : {}),
    }));
  };

  app.get('/api/bookkeeping/access', guarded(async (_req, res, user) => {
    const publishedThrough = await deps.store.publishedThrough().catch(() => null);
    res.json({ success: true, allowed: true, email: user.email, name: user.name || user.email, publishedThrough });
  }));

  app.get('/api/bookkeeping/facets', guarded(async (_req, res) => {
    try {
      if (!facetsCache || deps.now() - facetsCache.at > FACETS_TTL_MS) facetsCache = { at: deps.now(), value: await deps.store.facets() };
      res.json({ success: true, ...(facetsCache.value as object) });
    } catch (error) { fail(res, 'facets', error); }
  }));

  app.get('/api/bookkeeping/workload', guarded(async (_req, res) => {
    try {
      if (!workloadCache || deps.now() - workloadCache.at > WORKLOAD_TTL_MS) workloadCache = { at: deps.now(), value: await deps.loadWorkload() };
      res.json({ success: true, months: workloadCache.value.months });
    } catch (error) {
      const code = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
      console.error(`[bookkeeping] workload failed (code: ${code})`);
      res.status(503).json({ success: false, code: 'workload_unavailable' });
    }
  }));

  // Read-only rule-book score (automatic invoice classification); failures are not cached.
  app.get('/api/bookkeeping/rule-book-score', guarded(async (_req, res) => {
    try {
      if (!ruleBookCache || deps.now() - ruleBookCache.at > WORKLOAD_TTL_MS) ruleBookCache = { at: deps.now(), value: await deps.loadRuleBook() };
      res.json({ success: true, updatedAt: new Date(ruleBookCache.at).toISOString(), rows: ruleBookCache.value });
    } catch (error) {
      const code = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
      console.error(`[bookkeeping] rule-book-score failed (code: ${code})`);
      res.status(503).json({ success: false, code: 'rule_book_unavailable' });
    }
  }));

  // ---- Read-only Invoices and Preview (no writes; row contents never logged) ----
  const readCache = <T>(load: () => Promise<T>) => createReadCache(load, deps.now, INVOICES_TTL_MS, REFRESH_MIN_AGE_MS);
  const invoicesCache = readCache(() => deps.loadInvoices());
  const previewCache = readCache(() => deps.loadPreview());
  const readFail = (res: express.Response, code: string, error: unknown) => {
    const reason = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
    console.error(`[bookkeeping] ${code} (reason: ${reason})`);
    res.status(503).json({ success: false, code });
  };
  const updatedAt = (at: number) => new Date(at).toISOString();

  // Data status + Refresh: refresh=1 drops every Bookkeeping server cache, so the
  // reloaded page (counters, cases, rule-book score, workload, invoices, preview) reads BigQuery.
  // Refresh rebuilds the stored copies first, then drops every cache (incl. category suggestions and the shared ledger).
  let clearCaseCaches = () => {};
  const siteStatus = createReadCache(() => deps.loadSiteStatus(), deps.now, SUMMARY_TTL_MS, 0);
  /** Caches built on the stored copies: dropped after each rebuild. */
  const clearLedgerDerived = () => {
    summaryCache.clear(); facetsCache = null; previewCache.clear(); clearCaseCaches(); siteStatus.clear(); deps.clearLedgerCache?.();
  };
  deps.fastRefresh.onRefreshed(clearLedgerDerived);
  registerDataStatusRoute(app, '/api/bookkeeping/data-status', guarded, {
    clearAll: () => { clearLedgerDerived(); workloadCache = null; ruleBookCache = null; invoicesCache.clear(); },
    rebuild: () => deps.fastRefresh.rebuildNow(),
    cachedTimes: () => [facetsCache?.at ?? null, workloadCache?.at ?? null, ruleBookCache?.at ?? null, invoicesCache.cachedAt(), previewCache.cachedAt()],
    published: siteStatus,
    now: deps.now, logPrefix: 'bookkeeping',
  });

  app.get('/api/bookkeeping/invoices', guarded(async (req, res) => {
    const q = parseInvoiceQuery(req.query as Record<string, unknown>);
    try {
      const { at, value } = await invoicesCache(req.query.refresh === '1');
      const result = filterInvoices(value.invoices, q);
      res.json({
        success: true, updatedAt: updatedAt(at), page: q.page, pageSize: INV_PAGE_SIZE, sort: q.sort,
        months: invoiceMonths(value.invoices), total: result.total, net: result.net, rows: result.rows,
      });
    } catch (error) { readFail(res, 'invoices_unavailable', error); }
  }));

  app.get('/api/bookkeeping/invoice', guarded(async (req, res) => {
    const id = typeof req.query.id === 'string' ? req.query.id.slice(0, 300) : '';
    if (!id) { res.status(400).json({ success: false, code: 'invoice_missing' }); return; }
    try {
      const { at, value } = await invoicesCache(false);
      const invoice = value.invoices.find(i => i.docId === id);
      if (!invoice) { res.status(404).json({ success: false, code: 'invoice_not_found' }); return; }
      res.json({ success: true, updatedAt: updatedAt(at), invoice, proposed: value.proposed.get(id) ?? [] });
    } catch (error) { readFail(res, 'invoices_unavailable', error); }
  }));

  app.get('/api/bookkeeping/preview', guarded(async (req, res) => {
    try {
      const { at, value } = await previewCache(req.query.refresh === '1');
      const shaped = shapePreview(value.preview, value.estimates, value.budget, romeMonth(deps.now()));
      res.json({ success: true, updatedAt: updatedAt(at), ...shaped });
    } catch (error) { readFail(res, 'preview_unavailable', error); }
  }));

  app.get('/api/bookkeeping/summary', guarded(async (req, res) => {
    const scope = req.query.scope === 'all' ? 'all' : 'yes';
    try {
      const cached = summaryCache.get(scope);
      let rows = cached && deps.now() - cached.at <= SUMMARY_TTL_MS ? cached.value as Awaited<ReturnType<BookkeepingStore['summary']>> : null;
      if (!rows) { rows = await deps.store.summary(scope); summaryCache.set(scope, { at: deps.now(), value: rows }); }
      // 'decided' (covered by a decision waiting to be applied) counts as done.
      const counters = { unreviewed: 0, reviewed: 0, changed_since_review: 0, decided: 0, total: 0 };
      const months = new Map<string, { month: string; total: number; reviewed: number; changed: number; decided: number }>();
      for (const r of rows) {
        const key = r.review_status as keyof typeof counters;
        if (key in counters) counters[key] += r.n;
        counters.total += r.n;
        const m = months.get(r.booked_month) ?? { month: r.booked_month, total: 0, reviewed: 0, changed: 0, decided: 0 };
        m.total += r.n;
        if (r.review_status === 'reviewed' || r.review_status === 'decided') m.reviewed += r.n;
        if (r.review_status === 'decided') m.decided += r.n;
        if (r.review_status === 'changed_since_review') m.changed += r.n;
        months.set(r.booked_month, m);
      }
      res.json({ success: true, scope, counters, months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)) });
    } catch (error) { fail(res, 'summary', error); }
  }));

  app.get('/api/bookkeeping/movements', guarded(async (req, res) => {
    const { filters, sort, page } = parseFilters(req.query as Record<string, unknown>);
    try {
      if (req.query.group === 'entry' || req.query.group === 'registration') {
        const [groups, totals] = await Promise.all([deps.store.groups(filters, sort, page), deps.store.totals(filters)]);
        res.json({
          success: true, grouped: true, page, pageSize: BK_PAGE_SIZE, sort,
          total: totals.n, groupTotal: groups.total, totals: { debit: totals.debit, credit: totals.credit, net: totals.debit - totals.credit },
          groups: groups.rows.map(g => ({ ...g, net: Number(g.debit ?? 0) - Number(g.credit ?? 0) })),
        });
        return;
      }
      const [rows, totals] = await Promise.all([deps.store.list(filters, sort, page), deps.store.totals(filters)]);
      res.json({
        success: true, page, pageSize: BK_PAGE_SIZE, sort,
        total: totals.n, totals: { debit: totals.debit, credit: totals.credit, net: totals.debit - totals.credit },
        rows: await withNames(rows),
      });
    } catch (error) { fail(res, 'movements', error); }
  }));

  /** "Changed in Bookkeeping": who/when and the original lines → today's lines (per report line). */
  const changedInBookkeeping = async (detail: { lines?: Record<string, unknown>[]; treatment?: Record<string, unknown>[]; baseLines?: Record<string, unknown>[] }) => {
    const t = detail.treatment ?? [];
    if (!t.length) return null;
    const sum = (rows: Record<string, unknown>[], amount: string) => {
      const m = new Map<string, number>();
      for (const r of rows) { const k = r.report_line == null ? '' : String(r.report_line); m.set(k, (m.get(k) ?? 0) + Number(r[amount] ?? 0)); }
      return [...m].map(([report_line, a]) => ({ report_line, amount: Math.round(a * 100) / 100 }));
    };
    const by = typeof t[0].decided_by === 'string' ? String(t[0].decided_by) : null;
    const names = by ? await deps.getUserNamesByEmails([by]) : {};
    const at = t[0].decided_at as any;
    return {
      decisionId: String(t[0].decision_id), decidedBy: by, decidedByName: by ? names[by] ?? by : null,
      decidedAt: at && typeof at === 'object' && 'value' in at ? at.value : at ?? null,
      before: sum(detail.baseLines ?? [], 'amount'), after: sum(detail.lines ?? [], 'amount'),
      parts: t.map(r => ({
        share: Number(r.share ?? 0), report_line: r.report_line == null ? null : String(r.report_line),
        category: r.category == null ? null : String(r.category), subcategory: r.subcategory == null ? null : String(r.subcategory), detail: r.detail == null ? null : String(r.detail),
      })),
    };
  };

  app.get('/api/bookkeeping/movements/:key', guarded(async (req, res) => {
    const key = String(req.params.key).slice(0, 200);
    try {
      const detail = await deps.store.movement(key);
      if (!detail.movement) { res.status(404).json({ success: false, message: 'Movement not found' }); return; }
      const [movement] = await withNames([detail.movement]);
      res.json({
        success: true, movement, lines: detail.lines, reviews: await withNames(detail.reviews),
        explanations: await withNames(detail.explanations), entry: await withNames(detail.entry),
        aiFeedback: detail.aiFeedback ? (await withNames([detail.aiFeedback]))[0] : null,
        case: detail.case ? presentCase(detail.case) : null,
        decisions: await withDecidedNamesFor(detail.decisions ?? [], deps.getUserNamesByEmails),
        changed: await changedInBookkeeping(detail),
      });
    } catch (error) { fail(res, 'movement detail', error); }
  }));

  app.post('/api/bookkeeping/reviews', guarded(async (req, res, user) => {
    const body = req.body ?? {};
    const action = body.action === 'unreview' ? 'unreviewed' : body.action === 'review' ? 'reviewed' : null;
    const keys: string[] = Array.isArray(body.keys) ? [...new Set<string>(body.keys.filter((k: unknown) => typeof k === 'string' && k.length > 0 && k.length <= 200))] : [];
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    if (!action) { res.status(400).json({ success: false, message: 'Unknown review action' }); return; }
    if (!keys.length) { res.status(400).json({ success: false, message: 'Select at least one movement' }); return; }
    if (keys.length > BK_BULK_LIMIT) { res.status(400).json({ success: false, message: `At most ${BK_BULK_LIMIT} movements per action` }); return; }
    try {
      const existing = await deps.store.existingKeys(keys);
      if (existing.length !== keys.length) { res.status(400).json({ success: false, message: 'Some movements no longer exist; refresh and try again' }); return; }
      if (!await published(req, res, await deps.store.movementMonths(keys))) return;
      // A bulk approval carries a batch id in the comment so "Undo this batch" can reopen exactly it.
      const batchId = action === 'reviewed' && keys.length > 1 ? newId() : null;
      const stored = batchId ? `batch:${batchId}${comment ? ` ${comment}` : ''}` : comment;
      // Treatment hash is resolved inside the INSERT from the status view; any client value is ignored.
      const inserted = await deps.store.insertReviews(keys, action, user.email, stored);
      summaryCache.clear();
      deps.fastRefresh.noteWrite();
      res.json({ success: true, status: action, count: inserted, batchId });
    } catch (error) { fail(res, 'review insert', error); }
  }));

  app.post('/api/bookkeeping/explanations', guarded(async (req, res, user) => {
    const body = req.body ?? {};
    const key = typeof body.key === 'string' ? body.key.slice(0, 200) : '';
    const explanation = typeof body.explanation === 'string' ? body.explanation.trim() : '';
    const language = body.language === 'it' ? 'it' : 'en';
    if (!key) { res.status(400).json({ success: false, message: 'Missing movement' }); return; }
    if (!explanation) { res.status(400).json({ success: false, message: 'The explanation is empty' }); return; }
    if (explanation.length > BK_EXPLANATION_MAX) { res.status(400).json({ success: false, message: `At most ${BK_EXPLANATION_MAX} characters` }); return; }
    try {
      // Author comes from the database user; author_kind is always 'person' for this route.
      const inserted = await deps.store.insertExplanation(key, explanation, language, user.email);
      if (!inserted) { res.status(404).json({ success: false, message: 'Movement not found' }); return; }
      deps.fastRefresh.noteWrite();
      res.json({ success: true });
    } catch (error) { fail(res, 'explanation insert', error); }
  }));

  app.post('/api/bookkeeping/ai-feedback', guarded(async (req, res, user) => {
    const body = req.body ?? {};
    const key = typeof body.key === 'string' ? body.key.slice(0, 200) : '';
    const verdict = (AI_VERDICTS as readonly string[]).includes(body.verdict) ? body.verdict as AiVerdict : null;
    const comment = typeof body.comment === 'string' ? body.comment.trim() : '';
    if (!key) { res.status(400).json({ success: false, message: 'Missing movement' }); return; }
    if (!verdict) { res.status(400).json({ success: false, message: 'Unknown verdict' }); return; }
    if (comment.length > BK_FEEDBACK_COMMENT_MAX) { res.status(400).json({ success: false, message: `At most ${BK_FEEDBACK_COMMENT_MAX} characters` }); return; }
    try {
      // The user is the database user; the verdict is a new append-only row.
      const inserted = await deps.store.insertAiFeedback(key, verdict, comment, user.email);
      if (!inserted) { res.status(404).json({ success: false, message: 'Movement not found' }); return; }
      res.json({ success: true, verdict });
    } catch (error) { fail(res, 'ai feedback insert', error); }
  }));

  ({ clearCaches: clearCaseCaches } = registerCaseRoutes(app, {
    store: deps.store, guarded, fail, names: deps.getUserNamesByEmails,
    // Every decision/approval/undo: clear what reads see now, rebuild the stored copies in the background.
    invalidate: () => { summaryCache.clear(); facetsCache = null; deps.clearLedgerCache?.(); deps.fastRefresh.noteWrite(); },
    newId: deps.newId, published,
  }));

  app.get('/api/bookkeeping/export.csv', guarded(async (req, res) => {
    const { filters, sort } = parseFilters(req.query as Record<string, unknown>);
    try {
      const [rows, totals] = await Promise.all([deps.store.exportRows(filters, sort), deps.store.totals(filters)]);
      const stamp = new Date(deps.now()).toISOString().slice(0, 10);
      res.set('Content-Type', 'text/csv; charset=utf-8');
      res.set('Content-Disposition', `attachment; filename="bookkeeping-${stamp}.csv"`);
      res.set('X-Bookkeeping-Total', String(totals.n));
      res.set('X-Bookkeeping-Exported', String(Math.min(rows.length, BK_EXPORT_LIMIT)));
      res.send(toCsv(rows.slice(0, BK_EXPORT_LIMIT)));
    } catch (error) { fail(res, 'export', error); }
  }));
}
