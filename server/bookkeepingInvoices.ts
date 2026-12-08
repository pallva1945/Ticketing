import { getBigQueryClient } from '../src/services/bigQueryService';
import { queryFast } from '../src/services/financeFastTables';
import { plain } from './bookkeepingStore';

/**
 * Read-only Bookkeeping "Invoices" and "Preview" areas. Fixed SELECTs on the
 * `finance` dataset (EU); nothing here writes. The tables are small (about a
 * thousand invoices, a few thousand preview rows), so each area is read whole,
 * cached server-side, and filtered/sorted/paged in memory.
 */
export const INVOICES_LOCATION = 'EU';
const DS = '`ticketing-migration.finance';
export const INV_DOCUMENTS_QUERY =
  'SELECT doc_id, batch, supplier_name, supplier_vat, doc_type, doc_number, doc_date, net, total, competence_start, competence_end, '
  + `match_status, journal_month, registration_no, source_file FROM ${DS}.inv_documents\``;
export const INV_PROPOSED_QUERY =
  'SELECT doc_id, period, report_line, statement_section, business_unit, category, subcategory, accrual_rule, amount, basis, status '
  + `FROM ${DS}.inv_ledger_proposed\` ORDER BY doc_id, period`;
export const PREVIEW_QUERY =
  `SELECT period, report_line, statement_section, origin, SUM(amount) AS amount FROM ${DS}.ledger_preview_pv\` GROUP BY 1, 2, 3, 4`;
export const ESTIMATES_QUERY =
  `SELECT period, report_line, category, detail, amount, basis FROM ${DS}.ledger_estimates\` ORDER BY period, report_line`;
export const BUDGET_QUERY =
  `SELECT period, report_line, statement_section, SUM(budget) AS budget FROM ${DS}.budget_monthly\` GROUP BY 1, 2, 3`;

/** Varese Basketball lines are not part of the PV preview. */
export const VB_LINES = new Set(['Varese Basketball', 'Varese Basketball Rev', 'Varese Basketball SG&A']);
export const INV_PAGE_SIZE = 50;

type Row = Record<string, unknown>;
const str = (v: unknown): string | null => { const p = plain(v); return p === null || p === undefined || p === '' ? null : String(p); };
const num = (v: unknown): number => { const n = Number(plain(v) ?? 0); return Number.isFinite(n) ? n : 0; };
const round2 = (n: number) => Math.round(n * 100) / 100;
const month = (v: unknown): string | null => { const s = str(v); return s && /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : null; };
export const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// ---- Invoices ------------------------------------------------------------------

export type InvoiceStatus = 'journal' | 'differs' | 'not_yet' | 'other';
export const INVOICE_STATUSES: InvoiceStatus[] = ['journal', 'differs', 'not_yet'];
export function statusGroup(match: string | null): InvoiceStatus {
  if (match === 'matched') return 'journal';
  if (match === 'matched_amount_differs') return 'differs';
  if (match === 'not_in_journal' || match === 'journal_not_exported_yet') return 'not_yet';
  return 'other';
}

export interface Invoice {
  docId: string; batch: string | null; supplierName: string | null; supplierVat: string | null; docType: string | null;
  docNumber: string | null; docDate: string | null; month: string | null; net: number; total: number; creditNote: boolean;
  competenceStart: string | null; competenceEnd: string | null; matchStatus: string | null; status: InvoiceStatus;
  journalMonth: string | null; registrationNo: string | null; sourceFile: string | null; proposedRows: number;
}
export interface ProposedRow {
  period: string | null; reportLine: string | null; statementSection: string | null; businessUnit: string | null;
  category: string | null; subcategory: string | null; accrualRule: string | null; amount: number; basis: string | null; status: string | null;
}
export interface InvoiceData { invoices: Invoice[]; proposed: Map<string, ProposedRow[]> }

export function shapeInvoices(docs: Row[], proposedRows: Row[]): InvoiceData {
  const proposed = new Map<string, ProposedRow[]>();
  for (const r of proposedRows) {
    const id = str(r.doc_id);
    if (!id) continue;
    const list = proposed.get(id) ?? [];
    list.push({
      period: month(r.period), reportLine: str(r.report_line), statementSection: str(r.statement_section), businessUnit: str(r.business_unit),
      category: str(r.category), subcategory: str(r.subcategory), accrualRule: str(r.accrual_rule), amount: round2(num(r.amount)),
      basis: str(r.basis), status: str(r.status),
    });
    proposed.set(id, list);
  }
  const invoices = docs.map(r => {
    const docId = str(r.doc_id) ?? '';
    const creditNote = str(r.doc_type) === 'TD04';
    // Credit notes are shown as negative amounts whatever sign the source uses.
    const sign = (v: number) => (creditNote ? -Math.abs(v) : v);
    const matchStatus = str(r.match_status);
    const docDate = str(r.doc_date);
    return {
      docId, batch: str(r.batch), supplierName: str(r.supplier_name), supplierVat: str(r.supplier_vat), docType: str(r.doc_type),
      docNumber: str(r.doc_number), docDate, month: month(docDate), net: round2(sign(num(r.net))), total: round2(sign(num(r.total))), creditNote,
      competenceStart: str(r.competence_start), competenceEnd: str(r.competence_end), matchStatus, status: statusGroup(matchStatus),
      journalMonth: str(r.journal_month), registrationNo: str(r.registration_no), sourceFile: str(r.source_file),
      proposedRows: proposed.get(docId)?.length ?? 0,
    };
  }).filter(i => i.docId);
  return { invoices, proposed };
}

export const INVOICE_SORTS = ['date_desc', 'date_asc', 'supplier_asc', 'supplier_desc', 'net_desc', 'net_asc'] as const;
export type InvoiceSort = typeof INVOICE_SORTS[number];
export interface InvoiceQuery { month: string | null; status: InvoiceStatus | null; q: string; sort: InvoiceSort; page: number }

export function parseInvoiceQuery(query: Record<string, unknown>): InvoiceQuery {
  const s = (v: unknown) => (typeof v === 'string' ? v : '');
  const m = s(query.month);
  const status = s(query.status);
  const sort = s(query.sort);
  const page = Math.max(1, Math.min(10_000, Math.floor(Number(s(query.page)) || 1)));
  return {
    month: /^\d{4}-\d{2}$/.test(m) ? m : null,
    status: (INVOICE_STATUSES as string[]).includes(status) ? status as InvoiceStatus : null,
    q: s(query.q).trim().slice(0, 200),
    sort: (INVOICE_SORTS as readonly string[]).includes(sort) ? sort as InvoiceSort : 'date_desc',
    page,
  };
}

export interface InvoiceMonthSummary { month: string; count: number; net: number; journal: number; notYet: number; differs: number }
export function invoiceMonths(invoices: Invoice[]): InvoiceMonthSummary[] {
  const by = new Map<string, InvoiceMonthSummary>();
  for (const i of invoices) {
    if (!i.month) continue;
    const m = by.get(i.month) ?? { month: i.month, count: 0, net: 0, journal: 0, notYet: 0, differs: 0 };
    m.count += 1; m.net = round2(m.net + i.net);
    if (i.status === 'journal') m.journal += 1;
    else if (i.status === 'not_yet') m.notYet += 1;
    else if (i.status === 'differs') m.differs += 1;
    by.set(i.month, m);
  }
  return [...by.values()].sort((a, b) => a.month.localeCompare(b.month));
}

export function filterInvoices(invoices: Invoice[], q: InvoiceQuery) {
  const words = fold(q.q).split(/\s+/).filter(Boolean);
  const rows = invoices.filter(i => {
    if (q.month && i.month !== q.month) return false;
    if (q.status && i.status !== q.status) return false;
    if (words.length) {
      const hay = fold(`${i.supplierName ?? ''} ${i.docNumber ?? ''}`);
      if (!words.every(w => hay.includes(w))) return false;
    }
    return true;
  });
  const dir = q.sort.endsWith('_asc') ? 1 : -1;
  const key = q.sort.split('_')[0];
  const cmp = (a: Invoice, b: Invoice) => {
    if (key === 'net') return (a.net - b.net) * dir;
    if (key === 'supplier') return (a.supplierName ?? '').localeCompare(b.supplierName ?? '', 'it', { sensitivity: 'base' }) * dir;
    return (a.docDate ?? '').localeCompare(b.docDate ?? '') * dir;
  };
  rows.sort((a, b) => cmp(a, b) || (b.docDate ?? '').localeCompare(a.docDate ?? '') || a.docId.localeCompare(b.docId));
  const net = round2(rows.reduce((s, i) => s + i.net, 0));
  const start = (q.page - 1) * INV_PAGE_SIZE;
  return { total: rows.length, net, rows: rows.slice(start, start + INV_PAGE_SIZE) };
}

export async function loadInvoiceData(): Promise<InvoiceData> {
  const bq = getBigQueryClient();
  const [[docs], [proposed]] = await Promise.all([
    bq.query({ query: INV_DOCUMENTS_QUERY, location: INVOICES_LOCATION }),
    bq.query({ query: INV_PROPOSED_QUERY, location: INVOICES_LOCATION }),
  ]);
  return shapeInvoices(docs as Row[], proposed as Row[]);
}

// ---- Preview -----------------------------------------------------------------

export const ORIGINS = ['management ledger', 'invoice not in the journal yet', 'estimate'] as const;
export type Origin = typeof ORIGINS[number];
export type Section = 'Revenue' | 'Cost of sales' | 'SG&A' | 'Below EBITDA';
const SECTION_ORDER: Section[] = ['Revenue', 'Cost of sales', 'SG&A', 'Below EBITDA'];
const IN_EBITDA = new Set<string>(['Revenue', 'Cost of sales', 'SG&A']);

/** Amounts shown as positive numbers in the natural direction (revenue earned, cost spent). */
export interface OriginSplit { ledger: number; invoice: number; estimate: number }
export interface EstimateNote { category: string | null; detail: string | null; amount: number; basis: string | null }
export interface PreviewLine {
  reportLine: string; section: string; inEbitda: boolean;
  actual: number; budget: number | null; difference: number | null; origins: OriginSplit; estimates: EstimateNote[];
}
export interface PreviewMonth {
  month: string; inProgress: boolean;
  revenue: number; costs: number; ebitda: number; budgetEbitda: number; difference: number;
  revenueOrigins: OriginSplit; costOrigins: OriginSplit; lines: PreviewLine[];
}
export interface PreviewTotals { revenue: number; costs: number; ebitda: number; budgetEbitda: number; difference: number; months: number }
export interface PreviewResponse { currentMonth: string; months: PreviewMonth[]; totals: PreviewTotals }

const originKey = (o: string | null): keyof OriginSplit | null =>
  o === 'management ledger' ? 'ledger' : o === 'invoice not in the journal yet' ? 'invoice' : o === 'estimate' ? 'estimate' : null;
const addMonth = (m: string) => { const [y, mo] = m.split('-').map(Number); const d = new Date(Date.UTC(y, mo, 1)); return d.toISOString().slice(0, 7); };

/** Current calendar month in the club's timezone. */
export function romeMonth(now: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome', year: 'numeric', month: '2-digit' }).formatToParts(new Date(now));
  return `${parts.find(p => p.type === 'year')!.value}-${parts.find(p => p.type === 'month')!.value}`;
}

/**
 * Club-direction amounts: revenue earned and costs spent are positive. The preview
 * stores revenue negative / cost positive; the budget stores revenue positive / cost
 * negative. Differences are "good for the club" positive in every section.
 */
export function shapePreview(preview: Row[], estimates: Row[], budget: Row[], currentMonth: string): PreviewResponse {
  const lines = new Map<string, { month: string; reportLine: string; section: string; amount: number; origins: OriginSplit; budget: number | null }>();
  const lineKey = (m: string, l: string) => `${m}|${l}`;
  const get = (m: string, l: string, section: string) => {
    const k = lineKey(m, l);
    let e = lines.get(k);
    if (!e) { e = { month: m, reportLine: l, section, amount: 0, origins: { ledger: 0, invoice: 0, estimate: 0 }, budget: null }; lines.set(k, e); }
    return e;
  };
  let first: string | null = null;
  let last: string | null = null;
  for (const r of preview) {
    const m = month(r.period); const l = str(r.report_line); const section = str(r.statement_section) ?? '';
    if (!m || !l || VB_LINES.has(l)) continue;
    const isRevenue = section === 'Revenue';
    const value = isRevenue ? -num(r.amount) : num(r.amount);
    const e = get(m, l, section);
    e.amount += value;
    const o = originKey(str(r.origin));
    if (o) e.origins[o] += value; else e.origins.ledger += value;
    if (m <= currentMonth) {
      if (!first || m < first) first = m;
      if (!last || m > last) last = m;
    }
  }
  const months: string[] = [];
  if (first && last) for (let m = first; m <= last; m = addMonth(m)) months.push(m);
  const inRange = new Set(months);

  for (const r of budget) {
    const m = month(r.period); const l = str(r.report_line); const section = str(r.statement_section) ?? '';
    if (!m || !l || VB_LINES.has(l) || !inRange.has(m)) continue;
    // Budget: revenue positive, cost negative → club direction.
    const value = section === 'Revenue' ? num(r.budget) : -num(r.budget);
    const e = get(m, l, section);
    e.budget = (e.budget ?? 0) + value;
  }

  const notes = new Map<string, EstimateNote[]>();
  for (const r of estimates) {
    const m = month(r.period); const l = str(r.report_line);
    if (!m || !l || VB_LINES.has(l)) continue;
    const k = lineKey(m, l);
    const e = lines.get(k);
    const isRevenue = e?.section === 'Revenue';
    const list = notes.get(k) ?? [];
    list.push({ category: str(r.category), detail: str(r.detail), amount: round2(isRevenue ? -num(r.amount) : num(r.amount)), basis: str(r.basis) });
    notes.set(k, list);
  }

  const zero = (): OriginSplit => ({ ledger: 0, invoice: 0, estimate: 0 });
  const addSplit = (a: OriginSplit, b: OriginSplit) => { a.ledger += b.ledger; a.invoice += b.invoice; a.estimate += b.estimate; };
  const roundSplit = (s: OriginSplit): OriginSplit => ({ ledger: round2(s.ledger), invoice: round2(s.invoice), estimate: round2(s.estimate) });

  const out: PreviewMonth[] = months.map(m => {
    const monthLines = [...lines.values()].filter(e => e.month === m);
    let revenue = 0; let costs = 0; let budgetEbitda = 0;
    const revenueOrigins = zero(); const costOrigins = zero();
    for (const e of monthLines) {
      if (!IN_EBITDA.has(e.section)) continue;
      if (e.section === 'Revenue') { revenue += e.amount; addSplit(revenueOrigins, e.origins); budgetEbitda += e.budget ?? 0; }
      else { costs += e.amount; addSplit(costOrigins, e.origins); budgetEbitda -= e.budget ?? 0; }
    }
    const ebitda = revenue - costs;
    const shaped: PreviewLine[] = monthLines.map(e => {
      const actual = round2(e.amount);
      const b = e.budget === null ? null : round2(e.budget);
      const difference = b === null ? null : round2(e.section === 'Revenue' ? actual - b : b - actual);
      return {
        reportLine: e.reportLine, section: e.section, inEbitda: IN_EBITDA.has(e.section), actual, budget: b, difference,
        origins: roundSplit(e.origins), estimates: notes.get(lineKey(m, e.reportLine)) ?? [],
      };
    }).sort((a, b) => {
      const sa = SECTION_ORDER.indexOf(a.section as Section); const sb = SECTION_ORDER.indexOf(b.section as Section);
      return (sa < 0 ? 99 : sa) - (sb < 0 ? 99 : sb) || a.reportLine.localeCompare(b.reportLine);
    });
    return {
      month: m, inProgress: m === currentMonth,
      revenue: round2(revenue), costs: round2(costs), ebitda: round2(ebitda), budgetEbitda: round2(budgetEbitda), difference: round2(ebitda - budgetEbitda),
      revenueOrigins: roundSplit(revenueOrigins), costOrigins: roundSplit(costOrigins), lines: shaped,
    };
  });

  const done = out.filter(m => !m.inProgress);
  const sum = (k: 'revenue' | 'costs' | 'ebitda' | 'budgetEbitda' | 'difference') => round2(done.reduce((s, m) => s + m[k], 0));
  return {
    currentMonth, months: out,
    totals: { revenue: sum('revenue'), costs: sum('costs'), ebitda: sum('ebitda'), budgetEbitda: sum('budgetEbitda'), difference: sum('difference'), months: done.length },
  };
}

export interface PreviewSource { preview: Row[]; estimates: Row[]; budget: Row[] }
export async function loadPreviewSource(): Promise<PreviewSource> {
  const bq = getBigQueryClient();
  const [preview, [estimates], [budget]] = await Promise.all([
    queryFast(bq, { query: PREVIEW_QUERY, location: INVOICES_LOCATION }),
    bq.query({ query: ESTIMATES_QUERY, location: INVOICES_LOCATION }),
    bq.query({ query: BUDGET_QUERY, location: INVOICES_LOCATION }),
  ]);
  return { preview: preview as Row[], estimates: estimates as Row[], budget: budget as Row[] };
}
