import { projectCosts } from './merchReconciliation';
import { costsCache } from './xshopCosts';
import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions } from './db.js';
import { createReadCache, loadSiteStatus, registerDataStatusRoute, registerTimingLog, type SiteStatus } from './sectionDataStatus';
import { financeFastRefresher, type FastRefresher } from './financeFastRefresh';
import { loadFinanceLedger } from './financeLedgerStore';
import { renderFinancePdf, reportFileName, safeTimeZone } from './financePdf';
import { checkExplicitPageAccess, FINANCE_PAGE, type BookkeepingAccessDeps } from './bookkeepingAccess';
import {
  fetchFinanceBs, fetchFinanceCf, fetchFinancePl, fetchFinancePlDetail, type FinBsRow, type FinCfRow, type FinPlDetail, type FinPlRow,
} from '../src/services/bigQueryService';

/**
 * Restricted Finance section: P&L (management ledger, closed months), balance sheet and
 * cash flow (accountant's books). Read-only; every request re-checks the explicit
 * `finance` permission in PostgreSQL. Row contents are never logged or echoed.
 */

const TTL_MS = 10 * 60_000;
/** "Refresh" re-reads BigQuery only when the cached copy is older than this. */
const REFRESH_MIN_AGE_MS = 30_000;

/** Report lines that sit below EBITDA, whatever their statement_section. */
export const BELOW_EBITDA_LINES = ['Interest (below EBIT)', 'Financial', 'Late Payments', 'Extraordinary Income (net)', 'Contingencies and Deffered'];
const COST_SECTION_ORDER = ['Cost of sales', 'SG&A'];

const ym = (date: string) => date.slice(0, 7);
const addMonths = (month: string, n: number) => {
  const [y, m] = month.split('-').map(Number);
  const d = new Date(Date.UTC(y, m - 1 + n, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
};
const sum = (values: (number | null)[]) => values.reduce<number>((s, v) => s + (v ?? 0), 0);

// ---- P&L ---------------------------------------------------------------------

export interface PlYtd { actual: number; budget: number; variance: number; variancePct: number | null; }
export interface PlRow { label: string; actual: (number | null)[]; budget: (number | null)[]; ytd: PlYtd; }
export interface PlSection { id: string; title: string; lines: PlRow[]; subtotal: PlRow; }
export interface PlReport {
  fiscalYear: string;
  months: { month: string; closed: boolean }[];
  closedMonths: string[];
  revenue: PlSection;
  costs: PlSection[];
  ebitda: PlRow;
  below: PlSection;
  net: PlRow;
}

const ytdOf = (actual: (number | null)[], budget: (number | null)[], closed: boolean[]): PlYtd => {
  const a = sum(actual.filter((_, i) => closed[i]));
  const b = sum(budget.filter((_, i) => closed[i]));
  const variance = a - b;
  return { actual: a, budget: b, variance, variancePct: Math.abs(b) >= 0.5 ? variance / Math.abs(b) : null };
};

const addRows = (label: string, rows: PlRow[], closed: boolean[]): PlRow => {
  const actual = closed.map((c, i) => (c ? sum(rows.map(r => r.actual[i])) : null));
  const budget = closed.map((_, i) => (rows.some(r => r.budget[i] !== null) ? sum(rows.map(r => r.budget[i])) : null));
  return { label, actual, budget, ytd: ytdOf(actual, budget, closed) };
};

/** Fiscal year (July–June) of the latest closed month, or of the earliest period when none is closed. */
export function fiscalStart(rows: FinPlRow[]): string | null {
  const closed = rows.filter(r => r.closed_month).map(r => ym(r.period)).sort();
  const anchor = closed.at(-1) ?? rows.map(r => ym(r.period)).sort()[0];
  if (!anchor) return null;
  const [y, m] = anchor.split('-').map(Number);
  return `${m >= 7 ? y : y - 1}-07`;
}

/**
 * Amounts keep the source convention: revenue positive, cost negative, so every
 * subtotal is a plain sum and Variance = Actual − Budget is positive when it is good
 * for the club (more revenue, or less cost, than budgeted).
 */
export function shapePl(rows: FinPlRow[]): PlReport {
  const start = fiscalStart(rows);
  if (!start) {
    const empty: PlSection = { id: 'revenue', title: 'Revenue', lines: [], subtotal: { label: 'Total revenue', actual: [], budget: [], ytd: ytdOf([], [], []) } };
    return { fiscalYear: '', months: [], closedMonths: [], revenue: empty, costs: [], ebitda: empty.subtotal, below: { ...empty, id: 'below', title: 'Below EBITDA' }, net: empty.subtotal };
  }
  const months = Array.from({ length: 12 }, (_, i) => addMonths(start, i));
  const index = new Map(months.map((m, i) => [m, i]));
  const closedSet = new Set(rows.filter(r => r.closed_month).map(r => ym(r.period)));
  const closed = months.map(m => closedSet.has(m));

  type Acc = { label: string; kind: string; section: string; actual: (number | null)[]; budget: (number | null)[] };
  const lines = new Map<string, Acc>();
  for (const r of rows) {
    const i = index.get(ym(r.period));
    if (i === undefined || !r.report_line) continue;
    let acc = lines.get(r.report_line);
    if (!acc) lines.set(r.report_line, acc = { label: r.report_line, kind: r.kind, section: r.statement_section, actual: months.map(() => null), budget: months.map(() => null) });
    if (closed[i]) acc.actual[i] = (acc.actual[i] ?? 0) + (r.actual ?? 0);
    if (r.budget !== null) acc.budget[i] = (acc.budget[i] ?? 0) + r.budget;
  }
  // Closed months always show an actual (zero when nothing was booked on the line).
  for (const acc of lines.values()) closed.forEach((c, i) => { if (c && acc.actual[i] === null) acc.actual[i] = 0; });

  const toRow = (a: Acc): PlRow => ({ label: a.label, actual: a.actual, budget: a.budget, ytd: ytdOf(a.actual, a.budget, closed) });
  // Largest full-year budget first, then by name, as in a traditional statement.
  const ordered = (list: Acc[]) => list
    .sort((x, y) => Math.abs(sum(y.budget)) - Math.abs(sum(x.budget)) || x.label.localeCompare(y.label))
    .map(toRow);

  const all = [...lines.values()];
  const below = all.filter(a => BELOW_EBITDA_LINES.includes(a.label));
  const above = all.filter(a => !BELOW_EBITDA_LINES.includes(a.label));
  const revenueLines = ordered(above.filter(a => a.kind === 'Revenue'));
  const costAcc = above.filter(a => a.kind !== 'Revenue');
  const sectionNames = [...new Set(costAcc.map(a => a.section || 'Other costs'))]
    .sort((x, y) => ((COST_SECTION_ORDER.indexOf(x) + 1 || 99) - (COST_SECTION_ORDER.indexOf(y) + 1 || 99)) || x.localeCompare(y));

  const revenue: PlSection = { id: 'revenue', title: 'Revenue', lines: revenueLines, subtotal: addRows('Total revenue', revenueLines, closed) };
  const costs: PlSection[] = sectionNames.map(name => {
    const sectionLines = ordered(costAcc.filter(a => (a.section || 'Other costs') === name));
    return { id: `cost:${name}`, title: name, lines: sectionLines, subtotal: addRows(`Total ${name}`, sectionLines, closed) };
  });
  const ebitda = addRows('EBITDA', [revenue.subtotal, ...costs.map(c => c.subtotal)], closed);
  const belowLines = BELOW_EBITDA_LINES.map(l => below.find(a => a.label === l)).filter((a): a is Acc => !!a).map(toRow);
  const belowSection: PlSection = { id: 'below', title: 'Below EBITDA', lines: belowLines, subtotal: addRows('Total below EBITDA', belowLines, closed) };
  const net = addRows('Net result', [ebitda, belowSection.subtotal], closed);
  const [y] = start.split('-').map(Number);
  return {
    fiscalYear: `${y}/${String(y + 1).slice(2)}`,
    months: months.map((month, i) => ({ month, closed: closed[i] })),
    closedMonths: months.filter((_, i) => closed[i]),
    revenue, costs, ebitda, below: belowSection, net,
  };
}

// ---- P&L detail (ledger entries behind a cell) ----------------------------------------

/** Subtotal cells: `line=__section__&section=<title>`, Total revenue, EBITDA, Net result. */
export const PL_DETAIL_TOKENS = { section: '__section__', revenue: '__all_revenue__', ebitda: '__ebitda__', all: '__all__' } as const;
export type PlDetailTarget = { lines: string[]; months: string[] } | { error: 'bad_line' | 'bad_month' };

/**
 * Resolves a clicked cell to report lines and closed months, with exactly the grouping
 * the P&L table uses. Anything not on the current P&L is refused (no free-text query input).
 */
export function resolvePlDetail(pl: PlReport, line: string, month: string, section?: string): PlDetailTarget {
  const months = month === 'ytd' ? pl.closedMonths : pl.closedMonths.includes(month) ? [month] : null;
  if (!months) return { error: 'bad_month' };
  const labels = (s: PlSection) => s.lines.map(l => l.label);
  const above = [...labels(pl.revenue), ...pl.costs.flatMap(labels)];
  let lines: string[] | null = null;
  if (line === PL_DETAIL_TOKENS.revenue) lines = labels(pl.revenue);
  else if (line === PL_DETAIL_TOKENS.ebitda) lines = above;
  else if (line === PL_DETAIL_TOKENS.all) lines = [...above, ...labels(pl.below)];
  else if (line === PL_DETAIL_TOKENS.section) {
    const s = [pl.revenue, ...pl.costs, pl.below].find(x => x.title === section);
    lines = s ? labels(s) : null;
  } else if ([...above, ...labels(pl.below)].includes(line)) lines = [line];
  return lines ? { lines, months } : { error: 'bad_line' };
}

// ---- Balance sheet -------------------------------------------------------------

export interface BsLine { ord: number; line: string; values: (number | null)[]; change: number; }
export interface BsBlock { block: string; lines: BsLine[]; subtotal: number[]; change: number; }
export interface BsSide { id: 'assets' | 'equity_liabilities'; title: string; blocks: BsBlock[]; total: number[]; change: number; }
export interface BsReport {
  /** Month-end columns: first is the opening balance (month_end of June = 30 June). */
  columns: { monthEnd: string; date: string; opening: boolean }[];
  sides: BsSide[];
  /** Total assets − total equity and liabilities, per column. */
  difference: number[];
}

/** Last calendar day of the month the row stands for (2026-06-01 → 2026-06-30). */
export const monthEndDate = (date: string) => {
  const [y, m] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m, 0)).toISOString().slice(0, 10);
};

/** Opening balance plus the closed month ends only (never a month still in progress). */
export function shapeBs(rows: FinBsRow[], closedMonths: string[]): BsReport {
  const all = [...new Set(rows.map(r => r.month_end))].sort();
  const opening = all[0];
  const closed = new Set(closedMonths);
  const cols = opening ? [opening, ...all.slice(1).filter(d => closed.has(ym(d)))] : [];
  const col = new Map(cols.map((d, i) => [d, i]));
  const sideOf = (side: string) => (side === 'Assets' ? 'assets' : 'equity_liabilities');

  type Acc = { side: string; block: string; blockOrd: number; ord: number; line: string; values: (number | null)[] };
  const acc = new Map<string, Acc>();
  for (const r of rows) {
    const i = col.get(r.month_end);
    if (i === undefined) continue;
    const key = `${r.side}\u0000${r.block}\u0000${r.line}`;
    let a = acc.get(key);
    if (!a) acc.set(key, a = { side: r.side, block: r.block, blockOrd: r.ord, ord: r.ord, line: r.line, values: cols.map(() => null) });
    a.ord = Math.min(a.ord, r.ord);
    a.values[i] = (a.values[i] ?? 0) + r.amount;
  }
  const lines = [...acc.values()];
  const changeOf = (values: (number | null)[]) => (values.length > 1 ? (values.at(-1) ?? 0) - (values[0] ?? 0) : 0);
  const sides: BsSide[] = (['assets', 'equity_liabilities'] as const).map(id => {
    const mine = lines.filter(l => sideOf(l.side) === id);
    const blockNames = [...new Set(mine.sort((x, y) => x.ord - y.ord).map(l => l.block))];
    const blocks: BsBlock[] = blockNames.map(block => {
      const bl = mine.filter(l => l.block === block).map(l => ({ ord: l.ord, line: l.line, values: l.values, change: changeOf(l.values) }));
      const subtotal = cols.map((_, i) => sum(bl.map(l => l.values[i])));
      return { block, lines: bl, subtotal, change: changeOf(subtotal) };
    });
    const total = cols.map((_, i) => sum(blocks.map(b => b.subtotal[i])));
    return { id, title: id === 'assets' ? 'Total assets' : 'Total equity and liabilities', blocks, total, change: changeOf(total) };
  });
  return {
    columns: cols.map((d, i) => ({ monthEnd: d, date: monthEndDate(d), opening: i === 0 })),
    sides,
    difference: cols.map((_, i) => sides[0].total[i] - sides[1].total[i]),
  };
}

// ---- Cash flow ---------------------------------------------------------------------

export const CF_FLOW_BLOCKS = ['Operating', 'Investing', 'Financing'];
export const CF_RECONCILE = 'To reconcile';
export const CF_NET = 'Net change in cash';
export interface CfLine { line: string; values: number[]; ytd: number; }
export interface CfBlock { block: string; lines: CfLine[]; subtotal: number[]; ytd: number; }
export interface CfReport { months: string[]; blocks: CfBlock[]; reconcile: CfBlock | null; net: CfBlock | null; }

/** Indirect method, closed months only; Year to date is the sum of those months. */
export function shapeCf(rows: FinCfRow[], closedMonths: string[]): CfReport {
  const closed = new Set(closedMonths);
  const months = [...new Set(rows.map(r => ym(r.period)))].filter(m => closed.has(m)).sort();
  const idx = new Map(months.map((m, i) => [m, i]));
  type Acc = { block: string; line: string; ord: number; values: number[] };
  const acc = new Map<string, Acc>();
  for (const r of rows) {
    const i = idx.get(ym(r.period));
    if (i === undefined) continue;
    const key = `${r.block}\u0000${r.line}`;
    let a = acc.get(key);
    if (!a) acc.set(key, a = { block: r.block, line: r.line, ord: r.ord, values: months.map(() => 0) });
    a.ord = Math.min(a.ord, r.ord);
    a.values[i] += r.amount;
  }
  const blockOf = (block: string): CfBlock | null => {
    const lines = [...acc.values()].filter(a => a.block === block).sort((x, y) => x.ord - y.ord)
      .map(a => ({ line: a.line, values: a.values, ytd: sum(a.values) }));
    if (!lines.length) return null;
    const subtotal = months.map((_, i) => sum(lines.map(l => l.values[i])));
    return { block, lines, subtotal, ytd: sum(subtotal) };
  };
  const known = [...CF_FLOW_BLOCKS, CF_RECONCILE, CF_NET];
  const extra = [...new Set([...acc.values()].map(a => a.block))].filter(b => !known.includes(b));
  return {
    months,
    blocks: [...CF_FLOW_BLOCKS, ...extra].map(blockOf).filter((b): b is CfBlock => !!b),
    reconcile: blockOf(CF_RECONCILE),
    net: blockOf(CF_NET),
  };
}

// ---- Routes ------------------------------------------------------------------------

interface Deps extends BookkeepingAccessDeps {
  loadPl: () => Promise<FinPlRow[]>;
  loadBs: () => Promise<FinBsRow[]>;
  loadCf: () => Promise<FinCfRow[]>;
  loadPlDetail: (lines: string[], months: string[]) => Promise<FinPlDetail>;
  loadSiteStatus: () => Promise<SiteStatus>;
  fastRefresh: Pick<FastRefresher, 'rebuildNow' | 'onRefreshed'>;
  clearLedgerCache?: () => void;
  now: () => number;
}
const defaultDeps: Deps = {
  authenticateUser, getUserByEmail, getUserPermissions,
  loadPl: fetchFinancePl, loadBs: fetchFinanceBs, loadCf: fetchFinanceCf, loadPlDetail: fetchFinancePlDetail, loadSiteStatus, fastRefresh: financeFastRefresher, clearLedgerCache: () => loadFinanceLedger.clear(), now: () => Date.now(),
};

export function registerFinanceReportRoutes(app: express.Application, overrides: Partial<Deps> = {}) {
  const deps: Deps = { ...defaultDeps, ...overrides };
  registerTimingLog(app, '/api/finance', 'finance');

  const guarded = (handler: (req: express.Request, res: express.Response) => Promise<void>): express.RequestHandler =>
    async (req, res) => {
      res.set('Cache-Control', 'private, no-store');
      res.set('Vary', 'Cookie');
      let access;
      try { access = await checkExplicitPageAccess(req, deps, FINANCE_PAGE); }
      catch { res.status(503).json({ success: false, code: 'access_unavailable' }); return; }
      if (!access.ok) { res.status(access.status).json({ success: false, message: access.message }); return; }
      await handler(req, res);
    };

  const readCache = <T>(load: () => Promise<T>) => createReadCache(load, deps.now, TTL_MS, REFRESH_MIN_AGE_MS);
  const plCache = readCache(deps.loadPl);
  const bsCache = readCache(deps.loadBs);
  const cfCache = readCache(deps.loadCf);
  const closedMonths = async () => shapePl((await plCache(false)).value).closedMonths;

  const fail = (res: express.Response, code: string, error: unknown) => {
    const reason = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
    console.error(`[finance] ${code} (reason: ${reason})`);
    res.status(503).json({ success: false, code });
  };
  const stamp = (at: number) => new Date(at).toISOString();
  const refresh = (req: express.Request) => req.query.refresh === '1';

  // Data status + Refresh: refresh=1 drops the three report caches so the reloaded tabs read BigQuery.
  const siteStatus = createReadCache(() => deps.loadSiteStatus(), deps.now, 60_000, 0);
  // Entries behind one P&L cell: 10 minutes per (line, month, section); failures are not cached.
  const detailCache = new Map<string, { at: number; value: FinPlDetail }>();
  const clearAll = () => { detailCache.clear(); costsCache.clear(); plCache.clear(); bsCache.clear(); cfCache.clear(); siteStatus.clear(); deps.clearLedgerCache?.(); };
  deps.fastRefresh.onRefreshed(clearAll);
  registerDataStatusRoute(app, '/api/finance/data-status', guarded, {
    clearAll,
    rebuild: () => deps.fastRefresh.rebuildNow(),
    cachedTimes: () => [plCache.cachedAt(), bsCache.cachedAt(), cfCache.cachedAt()],
    published: siteStatus,
    now: deps.now, logPrefix: 'finance',
  });

  app.get('/api/finance/access', guarded(async (_req, res) => { res.json({ success: true, allowed: true }); }));

  app.get('/api/finance/xshop-costs', guarded(async (req, res) => {
    try {
      const { at, value } = await costsCache(refresh(req));
      res.json({ success: true, updatedAt: stamp(at), ...value });
    } catch (error) { fail(res, 'xshop_costs_unavailable', error); }
  }));

  // A non-posting alternative to the published statement, never used by the official PDF.
  app.get('/api/finance/pl-xshop', guarded(async (req, res) => {
    try {
      const { at, value } = await plCache(refresh(req));
      const {rows,details} = await projectCosts(value,refresh(req));
      if (!details.length) throw new Error('No reconciled months');
      res.json({success:true,updatedAt:stamp(at),...shapePl(rows),reconciliation:details});
    } catch (error) { fail(res,'pl_xshop_unavailable',error); }
  }));

  app.get('/api/finance/pl', guarded(async (req, res) => {
    try {
      if (refresh(req)) detailCache.clear();
      const { at, value } = await plCache(refresh(req));
      res.json({ success: true, updatedAt: stamp(at), ...shapePl(value) });
    } catch (error) { fail(res, 'pl_unavailable', error); }
  }));

  // Ledger entries behind one P&L cell. Rows are never logged and never reach the AI.
  app.get('/api/finance/pl-detail', guarded(async (req, res) => {
    const q = (k: string) => (typeof req.query[k] === 'string' ? (req.query[k] as string) : '');
    const line = q('line'); const month = q('month'); const section = q('section') || undefined;
    if (!line || !/^(\d{4}-\d{2}|ytd)$/.test(month)) { res.status(400).json({ success: false, code: 'bad_request' }); return; }
    try {
      const target = resolvePlDetail(shapePl((await plCache(false)).value), line, month, section);
      if ('error' in target) { res.status(400).json({ success: false, code: target.error }); return; }
      const key = JSON.stringify([line, month, section ?? '']);
      let hit = detailCache.get(key);
      if (!hit || deps.now() - hit.at >= TTL_MS) {
        hit = { at: deps.now(), value: await deps.loadPlDetail(target.lines, target.months) };
        detailCache.set(key, hit);
      }
      const { total, count, truncated, rows } = hit.value;
      res.json({ success: true, updatedAt: stamp(hit.at), line, month, ...(section ? { section } : {}), total, count, ...(truncated ? { truncated: true } : {}), rows });
    } catch (error) { fail(res, 'pl_detail_unavailable', error); }
  }));

  app.get('/api/finance/bs', guarded(async (req, res) => {
    try {
      const { at, value } = await bsCache(refresh(req));
      res.json({ success: true, updatedAt: stamp(at), ...shapeBs(value, await closedMonths()) });
    } catch (error) { fail(res, 'bs_unavailable', error); }
  }));

  // Board report: one PDF, three pages (P&L, balance sheet, cash flow), from the same caches as the tabs.
  app.get('/api/finance/report.pdf', guarded(async (req, res) => {
    try {
      const [pl, bs, cf, status] = await Promise.all([plCache(false), bsCache(false), cfCache(false), siteStatus(false)]);
      const plReport = shapePl(pl.value);
      const last = plReport.closedMonths.at(-1);
      if (!last) { res.status(409).json({ success: false, code: 'no_closed_months' }); return; }
      const pdf = await renderFinancePdf({
        pl: plReport, bs: shapeBs(bs.value, plReport.closedMonths), cf: shapeCf(cf.value, plReport.closedMonths),
        dataAsOf: status.value.dataAsOf, now: new Date(deps.now()), timeZone: safeTimeZone(req.query.tz),
      });
      res.set('Content-Type', 'application/pdf');
      res.set('Content-Disposition', `attachment; filename="${reportFileName(last)}"`);
      res.send(pdf);
    } catch (error) { fail(res, 'report_unavailable', error); }
  }));

  app.get('/api/finance/cf', guarded(async (req, res) => {
    try {
      const { at, value } = await cfCache(refresh(req));
      res.json({ success: true, updatedAt: stamp(at), ...shapeCf(value, await closedMonths()) });
    } catch (error) { fail(res, 'cf_unavailable', error); }
  }));
}
