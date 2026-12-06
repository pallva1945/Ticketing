import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions, getUserNamesByEmails } from './db.js';
import { checkBookkeepingAccess, type BookkeepingAccessDeps, type BookkeepingUser } from './bookkeepingAccess';
import { bigQueryBookkeepingStore, type BookkeepingStore } from './bookkeepingStore';
import { BK_BULK_LIMIT, BK_EXPORT_LIMIT, BK_PAGE_SIZE, parseFilters, toCsv } from './bookkeepingQuery';

const SUMMARY_TTL_MS = 60_000;
const FACETS_TTL_MS = 10 * 60_000;

interface Deps extends BookkeepingAccessDeps {
  store: BookkeepingStore;
  getUserNamesByEmails: (emails: string[]) => Promise<Record<string, string>>;
  now: () => number;
}

const defaultDeps: Deps = {
  authenticateUser, getUserByEmail, getUserPermissions, getUserNamesByEmails,
  store: bigQueryBookkeepingStore, now: () => Date.now(),
};

/**
 * Restricted Bookkeeping API. Every handler re-checks the explicit permission in
 * PostgreSQL. Row contents are never logged or echoed in error messages.
 */
export function registerBookkeepingRoutes(app: express.Application, overrides: Partial<Deps> = {}) {
  const deps: Deps = { ...defaultDeps, ...overrides };
  // Counts are identical for every permitted user; they are server-side only and are
  // invalidated on every write. Responses themselves are never cached (no-store).
  const summaryCache = new Map<string, { at: number; value: unknown }>();
  let facetsCache: { at: number; value: unknown } | null = null;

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
    const emails = [...new Set(rows.map(r => r.reviewed_by).filter((e): e is string => typeof e === 'string' && !!e))];
    const names = emails.length ? await deps.getUserNamesByEmails(emails) : {};
    return rows.map(r => ({ ...r, reviewer_name: typeof r.reviewed_by === 'string' ? names[r.reviewed_by] ?? r.reviewed_by : null }));
  };

  app.get('/api/bookkeeping/access', guarded(async (_req, res, user) => {
    res.json({ success: true, allowed: true, email: user.email, name: user.name || user.email });
  }));

  app.get('/api/bookkeeping/facets', guarded(async (_req, res) => {
    try {
      if (!facetsCache || deps.now() - facetsCache.at > FACETS_TTL_MS) facetsCache = { at: deps.now(), value: await deps.store.facets() };
      res.json({ success: true, ...(facetsCache.value as object) });
    } catch (error) { fail(res, 'facets', error); }
  }));

  app.get('/api/bookkeeping/summary', guarded(async (req, res) => {
    const scope = req.query.scope === 'all' ? 'all' : 'yes';
    try {
      const cached = summaryCache.get(scope);
      let rows = cached && deps.now() - cached.at <= SUMMARY_TTL_MS ? cached.value as Awaited<ReturnType<BookkeepingStore['summary']>> : null;
      if (!rows) { rows = await deps.store.summary(scope); summaryCache.set(scope, { at: deps.now(), value: rows }); }
      const counters = { unreviewed: 0, reviewed: 0, changed_since_review: 0, total: 0 };
      const months = new Map<string, { month: string; total: number; reviewed: number; changed: number }>();
      for (const r of rows) {
        const key = r.review_status as keyof typeof counters;
        if (key in counters) counters[key] += r.n;
        counters.total += r.n;
        const m = months.get(r.booked_month) ?? { month: r.booked_month, total: 0, reviewed: 0, changed: 0 };
        m.total += r.n;
        if (r.review_status === 'reviewed') m.reviewed += r.n;
        if (r.review_status === 'changed_since_review') m.changed += r.n;
        months.set(r.booked_month, m);
      }
      res.json({ success: true, scope, counters, months: [...months.values()].sort((a, b) => a.month.localeCompare(b.month)) });
    } catch (error) { fail(res, 'summary', error); }
  }));

  app.get('/api/bookkeeping/movements', guarded(async (req, res) => {
    const { filters, sort, page } = parseFilters(req.query as Record<string, unknown>);
    try {
      const [rows, totals] = await Promise.all([deps.store.list(filters, sort, page), deps.store.totals(filters)]);
      res.json({
        success: true, page, pageSize: BK_PAGE_SIZE, sort,
        total: totals.n, totals: { debit: totals.debit, credit: totals.credit, net: totals.debit - totals.credit },
        rows: await withNames(rows),
      });
    } catch (error) { fail(res, 'movements', error); }
  }));

  app.get('/api/bookkeeping/movements/:key', guarded(async (req, res) => {
    const key = String(req.params.key).slice(0, 200);
    try {
      const detail = await deps.store.movement(key);
      if (!detail.movement) { res.status(404).json({ success: false, message: 'Movement not found' }); return; }
      const [movement] = await withNames([detail.movement]);
      res.json({ success: true, movement, lines: detail.lines, reviews: await withNames(detail.reviews) });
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
      // Treatment hash is resolved inside the INSERT from the status view; any client value is ignored.
      const inserted = await deps.store.insertReviews(keys, action, user.email, comment);
      summaryCache.clear();
      res.json({ success: true, status: action, count: inserted });
    } catch (error) { fail(res, 'review insert', error); }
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
