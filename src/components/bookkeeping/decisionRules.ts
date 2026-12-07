/**
 * Pure rules for case decisions, shared by the server (validation) and the UI
 * (live checks and the month-by-month preview). No DOM, no I/O.
 */
export const DECISION_SCOPES = ['this_movement', 'selected_movements', 'whole_case', 'rule_from_now_on'] as const;
export type DecisionScope = typeof DECISION_SCOPES[number];

export const TIMING_KINDS = ['cost_month', 'specific_month', 'spread_sep_jun', 'spread_12', 'per_home_game', 'document_period'] as const;
export type TimingKind = typeof TIMING_KINDS[number];
export interface Timing { kind: TimingKind; month?: string; from?: string; to?: string }

export const UNIT_CHOICES = ['PV', 'VB', 'PV80_VB20', 'PV50_VB50', 'custom'] as const;
export type UnitChoice = typeof UNIT_CHOICES[number];
export const UNIT_PV_SHARE: Record<Exclude<UnitChoice, 'custom'>, number> = { PV: 100, VB: 0, PV80_VB20: 80, PV50_VB50: 50 };

export const SPLIT_MAX_PARTS = 4;
export const FREE_TEXT_MAX = 2000;

export interface SplitPartInput { share: number; report_line: string; business_unit: UnitChoice; pv_pct?: number; timing?: Timing }
export interface SplitInput { mode: 'percent' | 'amount'; parts: SplitPartInput[] }
export interface SplitPart { percent: number; amount: number; report_line: string; business_unit: UnitChoice; pv_pct: number; vb_pct: number; timing: Timing | null }
export interface Split { mode: 'percent' | 'amount'; total: number; parts: SplitPart[] }

type Result<T> = { ok: true; value: T; error?: undefined } | { ok: false; error: string; value?: undefined };
const round2 = (n: number) => Math.round(n * 100) / 100;
const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

/** Options arrive as a JSON array stored as text; anything else is treated as "no options". */
export function parseOptions(raw: unknown): string[] {
  if (Array.isArray(raw)) return raw.filter((o): o is string => typeof o === 'string' && o.trim() !== '');
  if (typeof raw !== 'string' || !raw.trim()) return [];
  try { return parseOptions(JSON.parse(raw)); } catch { return []; }
}

export function validateTiming(input: unknown): Result<Timing | null> {
  if (input === undefined || input === null) return { ok: true, value: null };
  if (typeof input !== 'object') return { ok: false, error: 'Unknown timing' };
  const t = input as Record<string, unknown>;
  const kind = TIMING_KINDS.find(k => k === t.kind);
  if (!kind) return { ok: false, error: 'Unknown timing' };
  if (kind === 'specific_month') {
    if (typeof t.month !== 'string' || !MONTH.test(t.month)) return { ok: false, error: 'Choose the month' };
    return { ok: true, value: { kind, month: t.month } };
  }
  if (kind === 'document_period') {
    if (typeof t.from !== 'string' || typeof t.to !== 'string' || !DAY.test(t.from) || !DAY.test(t.to)) return { ok: false, error: 'Choose the period dates' };
    if (t.from > t.to) return { ok: false, error: 'The period ends before it starts' };
    return { ok: true, value: { kind, from: t.from, to: t.to } };
  }
  return { ok: true, value: { kind } };
}

/**
 * A split has 2–4 parts. Percent parts must sum to 100; amount parts must sum to
 * the case total (to the cent). Each part chooses report line, unit and timing.
 */
export function validateSplit(input: unknown, total: number): Result<Split> {
  if (!input || typeof input !== 'object') return { ok: false, error: 'The split is empty' };
  const s = input as Record<string, unknown>;
  const mode = s.mode === 'amount' ? 'amount' : s.mode === 'percent' ? 'percent' : null;
  if (!mode) return { ok: false, error: 'Choose percentage or amount' };
  if (!Array.isArray(s.parts) || s.parts.length < 2) return { ok: false, error: 'A split needs at least 2 parts' };
  if (s.parts.length > SPLIT_MAX_PARTS) return { ok: false, error: `At most ${SPLIT_MAX_PARTS} parts` };
  const parts: SplitPart[] = [];
  for (const raw of s.parts as Record<string, unknown>[]) {
    const share = Number(raw?.share);
    if (!Number.isFinite(share) || share <= 0) return { ok: false, error: 'Every part needs a positive share' };
    const reportLine = typeof raw.report_line === 'string' ? raw.report_line.trim().slice(0, 200) : '';
    if (!reportLine) return { ok: false, error: 'Every part needs a report line' };
    const unit = UNIT_CHOICES.find(u => u === raw.business_unit);
    if (!unit) return { ok: false, error: 'Every part needs a business unit' };
    let pv: number;
    if (unit === 'custom') {
      pv = Number(raw.pv_pct);
      if (!Number.isFinite(pv) || pv < 0 || pv > 100) return { ok: false, error: 'Custom PV share must be between 0 and 100' };
    } else pv = UNIT_PV_SHARE[unit];
    const timing = validateTiming(raw.timing);
    if (!timing.ok) return { ok: false, error: timing.error! };
    parts.push({ percent: share, amount: share, report_line: reportLine, business_unit: unit, pv_pct: round2(pv), vb_pct: round2(100 - pv), timing: timing.value });
  }
  const sum = parts.reduce((a, p) => a + p.percent, 0);
  if (mode === 'percent') {
    if (Math.abs(sum - 100) > 0.01) return { ok: false, error: 'The parts must add up to 100%' };
    for (const p of parts) { p.amount = round2((total * p.percent) / 100); p.percent = round2(p.percent); }
    // Rounding remainder goes to the largest part so amounts still add up to the total.
    const diff = round2(total - parts.reduce((a, p) => a + p.amount, 0));
    if (diff) { const big = parts.reduce((a, p) => (Math.abs(p.amount) > Math.abs(a.amount) ? p : a)); big.amount = round2(big.amount + diff); }
  } else {
    if (Math.abs(round2(sum) - round2(Math.abs(total))) > 0.005) return { ok: false, error: 'The parts must add up to the total' };
    const sign = total < 0 ? -1 : 1;
    for (const p of parts) { p.amount = round2(sign * p.percent); p.percent = total ? round2((Math.abs(p.amount) / Math.abs(total)) * 100) : 0; }
  }
  return { ok: true, value: { mode, total: round2(total), parts } };
}

const norm = (s: string | null | undefined) => (s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9%]+/g, ' ').trim();

/** Answers that confirm the current treatment. Anything not recognised counts as a change (safe side). */
const KEEP_PATTERNS = [
  /^yes,?\s+(it is\s+)?neutral\b/i, /^yes,?\s+eliminate it\b/i, /^leave it\b/i, /^keep (it|as)\b/i,
  /^no,?\s+(zero|it|this) is (right|correct)\b/i, /^(it is )?correct as (it is|booked)\b/i, /^as booked\b/i,
];

/**
 * True when the chosen preset keeps today's treatment, so the movements can be
 * marked reviewed straight away. Free text, splits and timing changes never do.
 */
export function keepsTreatment(option: string | null | undefined, current: { report_lines?: string | null; business_units?: string | null }): boolean {
  if (!option || !option.trim()) return false;
  if (KEEP_PATTERNS.some(p => p.test(option.trim()))) return true;
  const o = norm(option);
  const lines = norm(current.report_lines);
  const units = norm(current.business_units);
  if (lines && !lines.includes(' | ') && o === lines) return true;
  if (units && (o === units || o === `100% ${units}` || o === `${units} 100%` || o === `all ${units}`)) return true;
  return false;
}

/** Season (Jul–Jun) start year for a YYYY-MM month. */
export function seasonStart(month: string): number {
  const y = Number(month.slice(0, 4));
  return Number(month.slice(5, 7)) >= 7 ? y : y - 1;
}
const ym = (y: number, m: number) => `${y + Math.floor((m - 1) / 12)}-${String(((m - 1) % 12) + 1).padStart(2, '0')}`;

/**
 * Month-by-month amounts for a timing choice. Returns null when the calendar is
 * only known when the decision is applied (per home game).
 */
export function previewTiming(amount: number, timing: Timing | null, refMonth: string): { month: string; amount: number }[] | null {
  const spread = (months: string[]) => {
    const each = round2(amount / months.length);
    const out = months.map(month => ({ month, amount: each }));
    out[out.length - 1].amount = round2(amount - each * (months.length - 1));
    return out;
  };
  const season = seasonStart(refMonth);
  switch (timing?.kind ?? 'cost_month') {
    case 'cost_month': return [{ month: refMonth, amount: round2(amount) }];
    case 'specific_month': return [{ month: timing!.month!, amount: round2(amount) }];
    case 'spread_sep_jun': return spread(Array.from({ length: 10 }, (_, i) => ym(season, 9 + i)));
    case 'spread_12': return spread(Array.from({ length: 12 }, (_, i) => ym(season, 7 + i)));
    case 'per_home_game': return null;
    case 'document_period': {
      const from = new Date(`${timing!.from}T00:00:00Z`);
      const to = new Date(`${timing!.to}T00:00:00Z`);
      const days = Math.round((to.getTime() - from.getTime()) / 86_400_000) + 1;
      const byMonth = new Map<string, number>();
      for (let d = 0; d < days; d++) {
        const day = new Date(from.getTime() + d * 86_400_000).toISOString().slice(0, 7);
        byMonth.set(day, (byMonth.get(day) ?? 0) + 1);
      }
      const out = [...byMonth].map(([month, n]) => ({ month, amount: round2((amount * n) / days) }));
      const diff = round2(amount - out.reduce((a, p) => a + p.amount, 0));
      if (diff) out[out.length - 1].amount = round2(out[out.length - 1].amount + diff);
      return out;
    }
  }
  return null;
}

/** Combined preview of all split parts (each with its own timing). */
export function previewSplit(split: Split, refMonth: string): { month: string; amount: number }[] | null {
  const byMonth = new Map<string, number>();
  for (const p of split.parts) {
    const months = previewTiming(p.amount, p.timing, refMonth);
    if (!months) return null;
    for (const m of months) byMonth.set(m.month, round2((byMonth.get(m.month) ?? 0) + m.amount));
  }
  return [...byMonth].sort(([a], [b]) => a.localeCompare(b)).map(([month, amount]) => ({ month, amount }));
}

export interface DecisionAnswer { chosenOption: string | null; freeText: string | null; split: Split | null; timing: Timing | null; treatment: TreatmentPart[] | null }

/**
 * Validate the answer part of a decision. Exactly one of: a preset (must be one
 * of the case's options), "Other…" free text (required), or a split. Timing is
 * optional and only allowed with a preset or free text.
 */
export function validateAnswer(body: Record<string, unknown>, options: string[], total: number): Result<DecisionAnswer> {
  const chosen = typeof body.chosenOption === 'string' && body.chosenOption.trim() ? body.chosenOption.trim() : null;
  const free = typeof body.freeText === 'string' && body.freeText.trim() ? body.freeText.trim() : null;
  const hasSplit = body.split !== undefined && body.split !== null;
  // A structured treatment ("How should it be booked?") goes with a preset or a note, or alone.
  if (body.treatment !== undefined && body.treatment !== null) {
    if (hasSplit || (body.timing !== undefined && body.timing !== null)) return { ok: false, error: 'Set the parts and timing in the booking form' };
    if (chosen && !options.includes(chosen)) return { ok: false, error: 'That answer is not one of the options' };
    if (free && free.length > FREE_TEXT_MAX) return { ok: false, error: `At most ${FREE_TEXT_MAX} characters` };
    const t = validateTreatment(body.treatment);
    if (!t.ok) return { ok: false, error: t.error! };
    return { ok: true, value: { chosenOption: chosen, freeText: free, split: null, timing: null, treatment: t.value! } };
  }
  const given = [chosen, free, hasSplit ? 1 : null].filter(x => x !== null).length;
  if (given === 0) return { ok: false, error: 'Choose an answer, write one, or split' };
  if (chosen && free) return { ok: false, error: 'Choose a preset or write your own answer, not both' };
  if (hasSplit && chosen) return { ok: false, error: 'A split replaces the preset answers' };
  if (chosen && !options.includes(chosen)) return { ok: false, error: 'That answer is not one of the options' };
  if (free && free.length > FREE_TEXT_MAX) return { ok: false, error: `At most ${FREE_TEXT_MAX} characters` };
  const timing = validateTiming(body.timing);
  if (!timing.ok) return { ok: false, error: timing.error! };
  let split: Split | null = null;
  if (hasSplit) {
    if (timing.value) return { ok: false, error: 'Set the timing on each part of the split' };
    const s = validateSplit(body.split, total);
    if (!s.ok) return { ok: false, error: s.error! };
    split = s.value!;
  }
  return { ok: true, value: { chosenOption: chosen, freeText: free, split, timing: timing.value ?? null, treatment: null } };
}

// ---- Structured treatment (applied to the ledger at once through bk_treatments) ----

/** "Not in the P&L". */
export const EXCLUDED_LINE = 'EXCLUDED';
export const TREATMENT_MAX_PARTS = 4;
export const N_MONTHS_MAX = 60;
export const TREATMENT_NOTE_MAX = 500;
/** Lines the ledger uses for the VB side of a PV/VB split (never chosen directly). */
export const VB_REPORT_LINES = ['Varese Basketball', 'Varese Basketball SG&A', 'Varese Basketball Rev'];
const PERIOD = /^\d{4}-(0[1-9]|1[0-2])-01$/;

/**
 * One part of a treatment as stored in bk_treatments: share of the booked
 * amount (0–1), report line (or EXCLUDED), PV share (1 = all PV), first month
 * and number of months. `this_month` = the booked month of each covered case.
 */
export interface TreatmentPart {
  share: number; report_line: string; pv_share: number; start_period: string; n_months: number;
  this_month?: boolean; note?: string | null;
  /** Classification inside the report line (free text, suggested from the ledger). */
  category?: string | null; subcategory?: string | null; detail?: string | null;
}
export const CLASS_MAX = 200;

/** Transfers and contributions between group companies: tracked, never cost or revenue. */
export const INTERCOMPANY_LINE = 'Intercompany (eliso)';
export const INTERCOMPANY_CATEGORY = 'Intercompany';
export const INTERCOMPANY_COMPANIES = ['PV', 'Campus Varese SSD', 'Robur et Fides', 'LSG'] as const;
export const INTERCOMPANY_SUBCATEGORIES = ['Contribution', 'Loan', 'Recharge of costs', 'Other'] as const;
const INTERCOMPANY_DETAIL = /^Intercompany: (.+) → (.+)$/;
export const intercompanyDetail = (from: string, to: string) => `Intercompany: ${from.trim()} → ${to.trim()}`;
export function parseIntercompanyDetail(detail: string | null | undefined): { from: string; to: string } | null {
  const m = INTERCOMPANY_DETAIL.exec((detail ?? '').trim());
  return m ? { from: m[1].trim(), to: m[2].trim() } : null;
}
/** Is this part the "Transfer between group companies" preset? */
export const isIntercompany = (p: Pick<TreatmentPart, 'report_line' | 'category'>) => p.report_line === INTERCOMPANY_LINE && p.category === INTERCOMPANY_CATEGORY;
/** Lines that are tracked but not cost or revenue (previews show them as "Not in the P&L"). */
export const notInPnl = (line: string | null | undefined) => !line || line === EXCLUDED_LINE || line === INTERCOMPANY_LINE;
const cls = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, CLASS_MAX) : null);

/** Shares must add up to 1 (±0.001); 1–4 parts; 1–60 months; PV share 0–1; known line or EXCLUDED. */
export function validateTreatment(input: unknown, knownLines?: readonly string[] | null): Result<TreatmentPart[]> {
  const raw = input && typeof input === 'object' ? (input as Record<string, unknown>).parts : null;
  if (!Array.isArray(raw) || raw.length === 0) return { ok: false, error: 'Describe how it should be booked' };
  if (raw.length > TREATMENT_MAX_PARTS) return { ok: false, error: `At most ${TREATMENT_MAX_PARTS} parts` };
  const parts: TreatmentPart[] = [];
  for (const p of raw as Record<string, unknown>[]) {
    if (!p || typeof p !== 'object') return { ok: false, error: 'Describe how it should be booked' };
    const share = Number(p.share);
    if (!Number.isFinite(share) || share <= 0 || share > 1.0005) return { ok: false, error: 'Every part needs a positive share' };
    const line = typeof p.report_line === 'string' ? p.report_line.trim().slice(0, 200) : '';
    if (!line) return { ok: false, error: 'Every part needs a report line' };
    if (line !== EXCLUDED_LINE && knownLines && !knownLines.includes(line)) return { ok: false, error: 'Unknown report line' };
    const pv = Number(p.pv_share);
    if (p.pv_share === null || p.pv_share === undefined || !Number.isFinite(pv) || pv < 0 || pv > 1) return { ok: false, error: 'PV share must be between 0 and 100' };
    const n = Number(p.n_months);
    if (!Number.isInteger(n) || n < 1 || n > N_MONTHS_MAX) return { ok: false, error: `Spread over 1 to ${N_MONTHS_MAX} months` };
    if (typeof p.start_period !== 'string' || !PERIOD.test(p.start_period)) return { ok: false, error: 'Choose the month' };
    const note = typeof p.note === 'string' && p.note.trim() ? p.note.trim().slice(0, TREATMENT_NOTE_MAX) : null;
    const category = cls(p.category); const subcategory = cls(p.subcategory); const detail = cls(p.detail);
    if (isIntercompany({ report_line: line, category })) {
      const ic = parseIntercompanyDetail(detail);
      if (!ic || ic.from === ic.to) return { ok: false, error: 'Choose both group companies' };
      if (!subcategory || !(INTERCOMPANY_SUBCATEGORIES as readonly string[]).includes(subcategory)) return { ok: false, error: 'Choose the kind of transfer' };
    }
    parts.push({ share, report_line: line, pv_share: pv, start_period: p.start_period, n_months: n, ...(p.this_month === true ? { this_month: true } : {}), note, category, subcategory, detail });
  }
  const sum = parts.reduce((a, p) => a + p.share, 0);
  if (Math.abs(sum - 1) > 0.001) return { ok: false, error: 'The parts must add up to 100%' };
  return { ok: true, value: parts };
}

/** Month-by-month PV / VB / not-in-P&L amounts of a treatment applied to `total`. */
export function previewTreatment(parts: TreatmentPart[], total: number): { month: string; pv: number; vb: number; excluded: number }[] {
  const by = new Map<string, { pv: number; vb: number; excluded: number }>();
  for (const p of parts) {
    const y = Number(p.start_period.slice(0, 4));
    const m = Number(p.start_period.slice(5, 7));
    const each = (total * p.share) / p.n_months;
    for (let i = 0; i < p.n_months; i++) {
      const month = ym(y, m + i);
      const cur = by.get(month) ?? { pv: 0, vb: 0, excluded: 0 };
      if (notInPnl(p.report_line)) cur.excluded += each;
      else { cur.pv += each * p.pv_share; cur.vb += each * (1 - p.pv_share); }
      by.set(month, cur);
    }
  }
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, pv: round2(v.pv), vb: round2(v.vb), excluded: round2(v.excluded) }));
}

/** Current ledger lines → month-by-month PV / VB (VB side = the Varese Basketball lines). */
export function previewLines(lines: { month: string; report_line: string | null; amount: number }[]) {
  const by = new Map<string, { pv: number; vb: number; excluded: number }>();
  for (const l of lines) {
    const cur = by.get(l.month) ?? { pv: 0, vb: 0, excluded: 0 };
    if (notInPnl(l.report_line)) cur.excluded += Number(l.amount) || 0;
    else if (VB_REPORT_LINES.includes(l.report_line!)) cur.vb += Number(l.amount) || 0; else cur.pv += Number(l.amount) || 0;
    by.set(l.month, cur);
  }
  return [...by].sort(([a], [b]) => a.localeCompare(b)).map(([month, v]) => ({ month, pv: round2(v.pv), vb: round2(v.vb), excluded: round2(v.excluded) }));
}

/** First day of a YYYY-MM month. */
export const periodOf = (month: string) => `${month.slice(0, 7)}-01`;
const ymOf = (period: string) => period.slice(0, 7);
const monthsBetween = (a: string, b: string) => (Number(b.slice(0, 4)) - Number(a.slice(0, 4))) * 12 + Number(b.slice(5, 7)) - Number(a.slice(5, 7));

/**
 * Pre-fill the booking form from the current ledger lines: one part with the
 * main (PV-side) report line, the PV share and the months the lines cover.
 * No lines at all = not in the P&L.
 */
export function treatmentFromLines(
  lines: { period?: string | null; report_line?: string | null; amount?: number | string | null; category?: string | null; subcategory?: string | null; detail?: string | null }[],
  fallback: { bookedMonth: string; reportLine?: string | null },
): TreatmentPart[] {
  const real = lines.filter(l => l.period && Number(l.amount));
  const start = periodOf(fallback.bookedMonth);
  if (!real.length) return [{ share: 1, report_line: lines.length ? EXCLUDED_LINE : (fallback.reportLine ?? ''), pv_share: 1, start_period: start, n_months: 1 }];
  let pv = 0; let vb = 0;
  const byLine = new Map<string, number>();
  for (const l of real) {
    const a = Math.abs(Number(l.amount));
    if (l.report_line && VB_REPORT_LINES.includes(l.report_line)) vb += a;
    else { pv += a; if (l.report_line) byLine.set(l.report_line, (byLine.get(l.report_line) ?? 0) + a); }
  }
  const line = [...byLine].sort((x, y) => y[1] - x[1])[0]?.[0] ?? fallback.reportLine ?? '';
  const periods = [...new Set(real.map(l => ymOf(String(l.period))))].sort();
  // The movement's current classification (from its main line) pre-fills the part.
  const main = real.find(l => l.report_line === line) ?? real[0];
  return [{
    share: 1, report_line: line, pv_share: pv + vb ? round2(pv / (pv + vb)) : 1,
    start_period: periodOf(periods[0]), n_months: Math.min(N_MONTHS_MAX, monthsBetween(periods[0], periods[periods.length - 1]) + 1),
    category: cls(main?.category), subcategory: cls(main?.subcategory), detail: cls(main?.detail),
  }];
}

const MONTH_NAMES: [RegExp, number][] = [
  [/\b(january|gennaio)\b/, 1], [/\b(february|febbraio)\b/, 2], [/\b(march|marzo)\b/, 3], [/\b(april|aprile)\b/, 4],
  [/\b(may|maggio)\b/, 5], [/\b(june|giugno)\b/, 6], [/\b(july|luglio)\b/, 7], [/\b(august|agosto)\b/, 8],
  [/\b(september|settembre)\b/, 9], [/\b(october|ottobre)\b/, 10], [/\b(november|novembre)\b/, 11], [/\b(december|dicembre)\b/, 12],
];

/**
 * Best-effort reading of a preset answer into the form ("80% VB / 20% PV" →
 * 20% PV, "November" → that month of the season, "All marketing material" →
 * Marketing, "spread Sep–Jun" → 10 months from September). Parts it can't read
 * are left as they were; the user sees the result and can edit it.
 */
export function treatmentFromPreset(option: string, current: TreatmentPart[], ctx: { bookedMonth: string; reportLines: readonly string[] }): TreatmentPart[] {
  const o = norm(option);
  const season = seasonStart(ctx.bookedMonth);
  let pv: number | null = null;
  const pvPct = o.match(/(\d{1,3})\s*% pv\b/) ?? o.match(/\bpv (\d{1,3})\s*%/);
  const vbPct = o.match(/(\d{1,3})\s*% vb\b/) ?? o.match(/\bvb (\d{1,3})\s*%/);
  if (pvPct) pv = Number(pvPct[1]) / 100;
  else if (vbPct) pv = 1 - Number(vbPct[1]) / 100;
  else if (/\b(all|only|tutto|solo) vb\b|\bvb only\b/.test(o)) pv = 0;
  else if (/\b(all|only|tutto|solo) pv\b|\bpv only\b/.test(o)) pv = 1;
  else if (/\b50 ?50\b|\bhalf\b|\bmeta\b/.test(o)) pv = 0.5;
  if (pv !== null && (pv < 0 || pv > 1)) pv = null;

  let timing: { start_period: string; n_months: number } | null = null;
  if (/\bsep\w* (jun|giu)\w*|\b10 (months|mesi)\b/.test(o)) timing = { start_period: `${season}-09-01`, n_months: 10 };
  else if (/\bjul\w* (jun|giu)\w*|\blug\w* giu\w*|\b12 (months|mesi)\b|\bwhole season\b|\bintera stagione\b/.test(o)) timing = { start_period: `${season}-07-01`, n_months: 12 };
  else {
    const hit = MONTH_NAMES.find(([re]) => re.test(o));
    if (hit) { const m = hit[1]; timing = { start_period: `${m >= 7 ? season : season + 1}-${String(m).padStart(2, '0')}-01`, n_months: 1 }; }
  }

  let line: string | null = null;
  if (/\bnot in the p ?l\b|\bexclude\b|\bnon (va )?nel p ?l\b|\bescludi\b/.test(o)) line = EXCLUDED_LINE;
  else {
    const hits = ctx.reportLines.filter(l => new RegExp(`(^| )${norm(l)}( |$)`).test(o));
    line = hits.sort((a, b) => b.length - a.length)[0] ?? null;
  }
  return current.map(p => ({
    ...p,
    ...(pv !== null ? { pv_share: pv } : {}),
    ...(timing ? { ...timing, this_month: false } : {}),
    ...(line ? { report_line: line } : {}),
  }));
}

/** Same booking (shares, lines, units, months, classification)? Notes and the this-month flag don't count. */
export function sameTreatment(a: TreatmentPart[], b: TreatmentPart[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((p, i) => Math.abs(p.share - b[i].share) < 0.0005 && p.report_line === b[i].report_line
    && Math.abs(p.pv_share - b[i].pv_share) < 0.0005 && p.start_period === b[i].start_period && p.n_months === b[i].n_months
    && cls(p.category) === cls(b[i].category) && cls(p.subcategory) === cls(b[i].subcategory) && cls(p.detail) === cls(b[i].detail));
}

/** What a previous decision answered, to pre-fill "Change this decision". */
export interface DecisionPrefill {
  choice: { type: 'option'; value: string } | { type: 'other' } | { type: 'split' } | null;
  freeText: string;
  split: SplitInput | null;
  timing: Timing | null;
  scope: 'whole_case' | 'rule_from_now_on';
}
const parseMaybe = (v: unknown): any => {
  if (typeof v !== 'string') return v ?? null;
  try { return JSON.parse(v); } catch { return null; }
};
export function prefillFromDecision(d: { chosen_option?: string | null; free_text?: string | null; split?: unknown; proposed_treatment?: unknown; scope?: string | null }, options: string[]): DecisionPrefill {
  const split = parseMaybe(d.split);
  const treatment = parseMaybe(d.proposed_treatment) ?? {};
  const timing = treatment && typeof treatment.timing === 'object' && treatment.timing && TIMING_KINDS.includes(treatment.timing.kind) ? treatment.timing as Timing : null;
  const scope = d.scope === 'rule_from_now_on' ? 'rule_from_now_on' : 'whole_case';
  const free = d.free_text ?? '';
  if (split && Array.isArray(split.parts) && split.parts.length) {
    const mode = split.mode === 'amount' ? 'amount' : 'percent';
    const parts: SplitPartInput[] = split.parts.map((p: any) => ({
      share: Number(mode === 'amount' ? p.amount : p.percent ?? p.share) || 0,
      report_line: String(p.report_line ?? ''),
      business_unit: (UNIT_CHOICES as readonly string[]).includes(p.business_unit) ? p.business_unit : 'custom',
      ...(p.business_unit === 'custom' || !(UNIT_CHOICES as readonly string[]).includes(p.business_unit) ? { pv_pct: Number(p.pv_pct ?? 100) } : {}),
      ...(p.timing ? { timing: p.timing } : {}),
    }));
    return { choice: { type: 'split' }, freeText: free, split: { mode, parts }, timing: null, scope };
  }
  if (d.chosen_option && options.includes(d.chosen_option)) return { choice: { type: 'option', value: d.chosen_option }, freeText: '', split: null, timing, scope };
  if (free || d.chosen_option) return { choice: { type: 'other' }, freeText: free || d.chosen_option || '', split: null, timing, scope };
  return { choice: null, freeText: '', split: null, timing, scope };
}
