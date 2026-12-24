import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import type { BsReport, CfReport, PlReport, PlRow } from './financeReports';
import { plLineLabel } from '../src/utils/plLabels';

/**
 * Board-ready management accounts: one A4 landscape page each for the P&L, balance
 * sheet and cash flow, drawn as real text and vector rules (selectable, prints cleanly).
 * Built from the same shaped reports the Finance screen shows, so the numbers match.
 * Row contents are never logged.
 */

export const COMPANY = 'Pallacanestro Varese S.r.l.';
const ACCENT = '#C8102E'; // Pallacanestro Varese red, used for rules and the YTD band only
const INK = '#1F2328';
const MUTED = '#6B7280';
const RULE = '#9CA3AF';
const HAIR = '#E5E7EB';
const GOOD = '#2F6B4F'; // muted green: better for the club than budget
const BAD = '#9B2C2C'; // muted red: worse for the club than budget

const PAGE = { w: 841.89, h: 595.28 };
/** Traditional club crest (same image as the app's PV logo) drawn at the top left of every page. */
const LOGO_PATH = fileURLToPath(new URL('../public/pv-logo.png', import.meta.url));
const LOGO_H = 30;
let logoCache: Buffer | null = null;
const pvLogo = () => (logoCache ??= readFileSync(LOGO_PATH));
const MARGIN = { x: 48, top: 40, bottom: 36 };
const MIN_FONT = 7;
const MAX_FONT = 9.5;

const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const SHORT = MONTHS.map(m => m.slice(0, 3));

/** Whole euros, dot thousands separator, negatives in parentheses (as on screen, without the € sign). */
export const amount = (v: number | null | undefined) => {
  if (v === null || v === undefined) return '—';
  const n = Math.round(v);
  const s = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return n < 0 ? `(${s})` : s;
};
export const percent = (v: number | null | undefined) => {
  if (v === null || v === undefined) return '—';
  const s = `${Math.abs(v * 100).toFixed(1).replace('.', ',')}%`;
  return v < 0 ? `(${s})` : s;
};
const tone = (v: number | null | undefined) => (v === null || v === undefined || Math.round(v) === 0 ? MUTED : v > 0 ? GOOD : BAD);
const monthLabel = (ym: string) => `${SHORT[Number(ym.slice(5, 7)) - 1]} ${ym.slice(2, 4)}`;
const dayLabel = (date: string) => `${Number(date.slice(8, 10))} ${SHORT[Number(date.slice(5, 7)) - 1]} ${date.slice(0, 4)}`;

/** File name: PV_Management_Accounts_{YYYY-MM}.pdf for the last closed month. */
export const reportFileName = (lastClosed: string) => `PV_Management_Accounts_${lastClosed}.pdf`;

// ---- Table model -----------------------------------------------------------------------

type Kind = 'heading' | 'group' | 'line' | 'subtotal' | 'key';
interface Cell { text: string; color?: string; }
interface Row { kind: Kind; label: string; cells: Cell[]; }
interface Column { head: string; paired?: boolean; sub?: string; band?: boolean; warn?: string; }
export interface Statement { title: string; columns: Column[]; bandTitle?: string; rows: Row[]; basis: string; caption: string; }

const num = (v: number | null | undefined): Cell => ({ text: amount(v) });

// Keep original array indices: the P&L includes open months and the balance sheet
// includes an opening column. Never label an incomplete set of months as a quarter.
function periods(months: (string | null)[]) {
  const groups = new Map<string, number[]>();
  months.forEach((month, i) => {
    if (!month) return;
    const calendarMonth = Number(month.slice(5, 7));
    const start = Number(month.slice(0, 4)) - (calendarMonth < 7 ? 1 : 0);
    const quarter = 1 + Math.floor(((calendarMonth + 5) % 12) / 3);
    const head = `Q${quarter} ${String(start).slice(-2)}/${String(start + 1).slice(-2)}`;
    if (!groups.has(head)) groups.set(head, []);
    groups.get(head)!.push(i);
  });
  return [...groups].flatMap(([head, indices]) => indices.length === 3
    ? [{ head, indices }]
    : indices.map(i => ({ head: monthLabel(months[i]!), indices: [i] })));
}

function periodAmount(values: (number | null)[], indices: number[]) {
  const present = indices.map(i => values[i]).filter(v => v != null);
  return num(present.length ? present.reduce((a, b) => a + b, 0) : null);
}

export function plStatement(pl: PlReport): Statement {
  const periodsPl = periods(pl.months.map(m => m.closed ? m.month : null));
  const cells = (r: PlRow): Cell[] => [
    ...periodsPl.flatMap(({ indices }) => [periodAmount(r.actual, indices), periodAmount(r.budget, indices)]),
    num(r.ytd.actual), num(r.ytd.budget),
    { text: amount(r.ytd.variance), color: tone(r.ytd.variance) },
    { text: percent(r.ytd.variancePct), color: tone(r.ytd.variance) },
  ];
  const rows: Row[] = [];
  const section = (s: PlReport['revenue']) => {
    rows.push({ kind: 'heading', label: s.title, cells: [] });
    for (const l of s.lines) rows.push({ kind: 'line', label: plLineLabel(l.label), cells: cells(l) });
    rows.push({ kind: 'subtotal', label: s.subtotal.label, cells: cells(s.subtotal) });
  };
  section(pl.revenue);
  pl.costs.forEach(section);
  rows.push({ kind: 'key', label: 'EBITDA', cells: cells(pl.ebitda) });
  section(pl.below);
  rows.push({ kind: 'key', label: 'Net result', cells: cells(pl.net) });
  return {
    title: 'Profit & Loss',
    columns: [
      ...periodsPl.flatMap(({ head }) => [{ head, sub: 'Actual', paired: true }, { head: '', sub: 'Budget' }]),
      { head: 'Actual', band: true }, { head: 'Budget', band: true }, { head: 'Variance', band: true }, { head: 'Variance %', band: true },
    ],
    bandTitle: 'Year to date',
    rows,
    caption: 'Euro. Revenue positive, costs in parentheses. Variance = actual minus budget: green is better for the club, red is worse.',
    basis: 'Management ledger of Pallacanestro Varese, including Varese Basketball (sales, cost of sales and SG&A). November payroll estimated from October pending the final payroll.',
  };
}

export function bsStatement(bs: BsReport): Statement {
  const rows: Row[] = [];
  const ends = [
    ...bs.columns.flatMap((c, i) => c.opening ? [{ head: dayLabel(c.date), sub: 'Opening', i }] : []),
    ...periods(bs.columns.map(c => c.opening ? null : c.date)).map(({ head, indices }) => ({
      head, sub: indices.length === 3 ? 'Quarter end' : 'Month end', i: indices[indices.length - 1],
    })),
  ];
  const balances = (values: (number | null)[]) => ends.map(({ i }) => num(values[i]));
  for (const side of bs.sides) {
    rows.push({ kind: 'heading', label: side.id === 'assets' ? 'Assets' : 'Equity and liabilities', cells: [] });
    for (const b of side.blocks) {
      rows.push({ kind: 'group', label: b.block, cells: [] });
      for (const l of b.lines) rows.push({ kind: 'line', label: l.line, cells: [...balances(l.values), num(l.change)] });
      rows.push({ kind: 'subtotal', label: `Total ${b.block.toLowerCase()}`, cells: [...balances(b.subtotal), num(b.change)] });
    }
    rows.push({ kind: 'key', label: side.title, cells: [...balances(side.total), num(side.change)] });
  }
  return {
    title: 'Balance Sheet',
    columns: [
      ...ends.map(({ head, sub, i }) => ({
        head, sub,
        warn: Math.abs(bs.difference[i]) > 1 ? `Does not balance by ${amount(bs.difference[i])}` : undefined,
      })),
      { head: 'Change vs', sub: 'opening', band: true },
    ],
    rows,
    caption: 'Euro.',
    basis: "From the accountant's books, not yet adjusted for management accruals. Opening balance provisional.",
  };
}

export function cfStatement(cf: CfReport): Statement {
  const rows: Row[] = [];
  const flows = periods(cf.months);
  const cells = (values: number[], ytd: number) => [...flows.map(p => periodAmount(values, p.indices)), num(ytd)];
  for (const b of cf.blocks) {
    rows.push({ kind: 'heading', label: b.block, cells: [] });
    for (const l of b.lines) rows.push({ kind: 'line', label: l.line, cells: cells(l.values, l.ytd) });
    rows.push({ kind: 'subtotal', label: `Net cash from ${b.block.toLowerCase()}`, cells: cells(b.subtotal, b.ytd) });
  }
  if (cf.reconcile) {
    rows.push({ kind: 'heading', label: cf.reconcile.block, cells: [] });
    for (const l of cf.reconcile.lines) rows.push({ kind: 'line', label: l.line, cells: cells(l.values, l.ytd) });
  }
  if (cf.net) {
    for (const l of cf.net.lines) rows.push({ kind: 'key', label: cf.net.lines.length === 1 ? 'Net change in cash' : l.line, cells: cells(l.values, l.ytd) });
  }
  return {
    title: 'Cash Flow Statement',
    columns: [...flows.map(({ head }) => ({ head })), { head: 'Year to date', band: true }],
    rows,
    caption: 'Euro. Cash in positive, cash out in parentheses.',
    basis: "From the accountant's books, not yet adjusted for management accruals. Opening balance provisional.",
  };
}

// ---- Layout ----------------------------------------------------------------------------

interface Fit { font: number; pad: number; rowH: number; labelW: number; colW: number[]; }

const headingGap = (kind: Kind, f: Fit) => (kind === 'heading' ? f.font * 0.9 : kind === 'group' ? f.font * 0.4 : 0);

/** Largest font (≥ 7 pt) and row padding at which the table fits the frame; never spills to a second page. */
function fitTable(doc: PDFKit.PDFDocument, s: Statement, width: number, height: number): Fit {
  const measure = (font: number, pad: number): Fit & { w: number; h: number } => {
    doc.font('Helvetica-Bold').fontSize(font);
    const labelW = Math.max(...s.rows.map(r => doc.widthOfString(r.label)), 60) + font * 2.2;
    const colW = s.columns.map((c, i) => {
      doc.font('Helvetica-Bold').fontSize(font);
      const texts = s.rows.map(r => r.cells[i]?.text ?? '');
      const body = Math.max(...texts.map(t => doc.widthOfString(t)), 0);
      doc.fontSize(font * 0.85);
      const head = Math.max(c.paired ? 0 : doc.widthOfString(c.head), c.sub ? doc.widthOfString(c.sub) : 0);
      // Keep the two figures within a period closer than adjacent periods.
      return Math.max(body, head) + font * (s.columns[i - 1]?.paired ? 1 : 1.6);
    });
    const rowH = font + pad * 2;
    const headH = font * 3.2;
    const h = headH + s.rows.reduce((sum, r) => sum + rowH + headingGap(r.kind, { font } as Fit), 0) + (s.bandTitle ? font * 1.4 : 0);
    return { font, pad, rowH, labelW, colW, w: labelW + colW.reduce((a, b) => a + b, 0), h };
  };
  for (let font = MAX_FONT; font >= MIN_FONT; font -= 0.25) {
    for (const padFactor of [0.42, 0.34, 0.26, 0.18]) {
      const m = measure(font, font * padFactor);
      if (m.w <= width && m.h <= height) return spread(m, width);
    }
  }
  // Still too big at 7 pt: keep 7 pt, squeeze the rows into the frame so it stays on one page.
  const m = measure(MIN_FONT, MIN_FONT * 0.1);
  const rows = s.rows.length || 1;
  const extra = s.rows.reduce((sum, r) => sum + headingGap(r.kind, { font: MIN_FONT } as Fit), 0);
  m.rowH = Math.min(m.rowH, Math.max(MIN_FONT * 1.05, (height - MIN_FONT * 4.6 - extra) / rows));
  return spread(m, width);
}

/** Use the spare width: numeric columns share it (capped), the label column keeps its own width. */
function spread(m: Fit & { w: number }, width: number): Fit {
  const spare = Math.max(0, width - m.w);
  const per = Math.min(spare / Math.max(1, m.colW.length), m.font * 3.5);
  const colW = m.colW.map(w => w + per);
  const used = m.labelW + colW.reduce((a, b) => a + b, 0);
  return { font: m.font, pad: m.pad, rowH: m.rowH, labelW: m.labelW + Math.max(0, width - used) * 0.35, colW };
}

interface PageInfo { n: number; of: number; period: string; generated: string; dataAsOf: string; }

function drawFrame(doc: PDFKit.PDFDocument, title: string, p: PageInfo, logo: Buffer) {
  const left = MARGIN.x; const right = PAGE.w - MARGIN.x; const width = right - left;
  const y = MARGIN.top;
  // Crest sits above the red rule, vertically centred on the header text.
  doc.image(logo, left, y + 17 - LOGO_H, { height: LOGO_H });
  const logoW = LOGO_H * 0.82 + 8;
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(9.5).text(COMPANY, left + logoW, y, { width: width / 4 - logoW + width / 12, lineBreak: false });
  doc.font('Helvetica-Bold').fontSize(14).text(title, left + width / 4, y - 2.5, { width: width / 2, align: 'center', lineBreak: false });
  doc.fillColor(MUTED).font('Helvetica').fontSize(8).text(p.period, left + width * 0.55, y + 1, { width: width * 0.45, align: 'right', lineBreak: false });
  doc.moveTo(left, y + 20).lineTo(right, y + 20).lineWidth(1.2).strokeColor(ACCENT).stroke();

  const fy = PAGE.h - MARGIN.bottom;
  doc.moveTo(left, fy - 8).lineTo(right, fy - 8).lineWidth(0.4).strokeColor(RULE).stroke();
  doc.fillColor(MUTED).font('Helvetica').fontSize(7.5);
  doc.text('Confidential – for the Board', left, fy, { width: width / 3, lineBreak: false });
  doc.text(`Generated ${p.generated} · data as of ${p.dataAsOf}`, left + width / 6, fy, { width: (width * 2) / 3, align: 'center', lineBreak: false });
  doc.text(`Page ${p.n} of ${p.of}`, left + (width * 2) / 3, fy, { width: width / 3, align: 'right', lineBreak: false });
}

function drawStatement(doc: PDFKit.PDFDocument, s: Statement, p: PageInfo, logo: Buffer) {
  drawFrame(doc, s.title, p, logo);
  const left = MARGIN.x; const right = PAGE.w - MARGIN.x; const width = right - left;
  const top = MARGIN.top + 34;
  const notesH = 34;
  const bottom = PAGE.h - MARGIN.bottom - 14 - notesH;
  const f = fitTable(doc, s, width, bottom - top);
  const tableW = f.labelW + f.colW.reduce((a, b) => a + b, 0);
  const x0 = left;
  const colX: number[] = [];
  f.colW.reduce((x, w) => { colX.push(x); return x + w; }, x0 + f.labelW);
  const cellPad = f.font * 0.6;
  let y = top;

  // Band title over the year-to-date / change columns.
  const bandIdx = s.columns.map((c, i) => (c.band ? i : -1)).filter(i => i >= 0);
  const bandX = bandIdx.length ? colX[bandIdx[0]] : null;
  if (s.bandTitle && bandX !== null) {
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(f.font * 0.9)
      .text(s.bandTitle, bandX, y, { width: x0 + tableW - bandX, align: 'center', lineBreak: false });
    y += f.font * 1.25;
    doc.moveTo(bandX + 2, y - 2).lineTo(x0 + tableW, y - 2).lineWidth(0.8).strokeColor(ACCENT).stroke();
  }
  // Column headings.
  const headTop = y;
  s.columns.forEach((c, i) => {
    const w = f.colW[i] - cellPad;
    doc.fillColor(INK).font('Helvetica-Bold').fontSize(f.font * 0.88).text(c.head, colX[i], headTop + (c.sub ? 0 : f.font * 0.55), { width: c.paired ? w + f.colW[i + 1] : w, align: c.paired ? 'center' : 'right', lineBreak: false });
    if (c.sub) doc.fillColor(MUTED).font('Helvetica').fontSize(f.font * 0.8).text(c.sub, colX[i], headTop + f.font * 1.1, { width: w, align: 'right', lineBreak: false });
    if (c.warn) doc.fillColor(BAD).font('Helvetica').fontSize(f.font * 0.7).text(c.warn, colX[i] - f.colW[i] * 0.4, headTop - f.font * 0.95, { width: w + f.colW[i] * 0.4, align: 'right', lineBreak: false });
  });
  y = headTop + f.font * 2.4;
  doc.moveTo(x0, y).lineTo(x0 + tableW, y).lineWidth(0.8).strokeColor(INK).stroke();
  y += f.font * 0.4;

  for (const r of s.rows) {
    y += headingGap(r.kind, f);
    const textY = y + (f.rowH - f.font) / 2 + f.font * 0.08;
    if (r.kind === 'heading' || r.kind === 'group') {
      const size = r.kind === 'heading' ? f.font * 0.82 : f.font * 0.82;
      doc.fillColor(r.kind === 'heading' ? INK : MUTED).font('Helvetica-Bold').fontSize(size)
        .text(r.kind === 'heading' ? r.label.toUpperCase() : r.label, x0 + (r.kind === 'group' ? f.font * 0.8 : 0), textY, { width: f.labelW, lineBreak: false, characterSpacing: r.kind === 'heading' ? 0.6 : 0 });
      y += f.rowH;
      continue;
    }
    const bold = r.kind !== 'line';
    if (r.kind === 'line') {
      doc.moveTo(x0 + f.font * 1.6, y + f.rowH).lineTo(x0 + tableW, y + f.rowH).lineWidth(0.25).strokeColor(HAIR).stroke();
    } else {
      doc.moveTo(x0, y).lineTo(x0 + tableW, y).lineWidth(r.kind === 'key' ? 0.8 : 0.5).strokeColor(r.kind === 'key' ? INK : RULE).stroke();
      if (r.kind === 'key') doc.moveTo(x0, y + f.rowH).lineTo(x0 + tableW, y + f.rowH).lineWidth(0.8).strokeColor(INK).stroke();
    }
    doc.fillColor(INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(f.font)
      .text(r.label, x0 + (r.kind === 'line' ? f.font * 1.6 : 0), textY, { width: f.labelW - f.font, lineBreak: false, ellipsis: true });
    r.cells.forEach((c, i) => {
      doc.fillColor(c.color ?? INK).font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(f.font)
        .text(c.text, colX[i], textY, { width: f.colW[i] - cellPad, align: 'right', lineBreak: false });
    });
    y += f.rowH;
  }

  if (bandX !== null) doc.moveTo(bandX, headTop - 1).lineTo(bandX, y).lineWidth(0.4).strokeColor(HAIR).stroke();

  // Caption and basis of preparation, in small type under the table.
  const ny = Math.min(y + 10, bottom + 6);
  doc.fillColor(MUTED).font('Helvetica').fontSize(7).text(s.caption, left, ny, { width, lineBreak: false });
  doc.fillColor(INK).font('Helvetica-Bold').fontSize(7).text('Basis of preparation. ', left, ny + 11, { width, continued: true })
    .font('Helvetica').fillColor(MUTED).text(s.basis);
}

export interface FinancePdfInput {
  pl: PlReport; bs: BsReport; cf: CfReport;
  /** ISO time of `fast_refreshed_at`, or null. */
  dataAsOf: string | null;
  now: Date;
  /** IANA time zone for the dates on the page (the reader's browser zone; default Europe/Rome). */
  timeZone: string;
}

export const safeTimeZone = (tz: unknown) => {
  const s = typeof tz === 'string' ? tz : '';
  try { if (s && s.length < 64) { new Intl.DateTimeFormat('en-GB', { timeZone: s }); return s; } } catch { /* fall through */ }
  return 'Europe/Rome';
};

const fmtDate = (d: Date, tz: string) => new Intl.DateTimeFormat('en-GB', { timeZone: tz, day: 'numeric', month: 'short', year: 'numeric' }).format(d);
const fmtDateTime = (d: Date, tz: string) =>
  `${fmtDate(d, tz)}, ${new Intl.DateTimeFormat('en-GB', { timeZone: tz, hour: '2-digit', minute: '2-digit', hour12: false }).format(d)}`;

/** Three pages: P&L, balance sheet, cash flow. Resolves to the PDF bytes. */
export function renderFinancePdf(input: FinancePdfInput): Promise<Buffer> {
  const last = input.pl.closedMonths.at(-1);
  if (!last) return Promise.reject(Object.assign(new Error('no closed months'), { code: 'no_closed_months' }));
  const lastName = `${MONTHS[Number(last.slice(5, 7)) - 1]} ${last.slice(0, 4)}`;
  const period = `Management accounts · July to ${lastName} · Season ${input.pl.fiscalYear}`;
  const generated = fmtDate(input.now, input.timeZone);
  const dataAsOf = input.dataAsOf ? fmtDateTime(new Date(input.dataAsOf), input.timeZone) : 'unknown';
  const statements = [plStatement(input.pl), bsStatement(input.bs), cfStatement(input.cf)];
  let logo: Buffer;
  try { logo = pvLogo(); } catch { return Promise.reject(Object.assign(new Error('PV logo missing'), { code: 'logo_missing' })); }

  const doc = new PDFDocument({
    size: 'A4', layout: 'landscape', margin: 0, autoFirstPage: false,
    info: { Title: `Management accounts – ${lastName}`, Author: COMPANY, Subject: `Season ${input.pl.fiscalYear}` },
  });
  const chunks: Buffer[] = [];
  const done = new Promise<Buffer>((resolve, reject) => {
    doc.on('data', c => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);
  });
  statements.forEach((s, i) => {
    doc.addPage();
    drawStatement(doc, s, { n: i + 1, of: statements.length, period, generated, dataAsOf }, logo);
  });
  doc.end();
  return done;
}
