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

export interface DecisionAnswer { chosenOption: string | null; freeText: string | null; split: Split | null; timing: Timing | null }

/**
 * Validate the answer part of a decision. Exactly one of: a preset (must be one
 * of the case's options), "Other…" free text (required), or a split. Timing is
 * optional and only allowed with a preset or free text.
 */
export function validateAnswer(body: Record<string, unknown>, options: string[], total: number): Result<DecisionAnswer> {
  const chosen = typeof body.chosenOption === 'string' && body.chosenOption.trim() ? body.chosenOption.trim() : null;
  const free = typeof body.freeText === 'string' && body.freeText.trim() ? body.freeText.trim() : null;
  const hasSplit = body.split !== undefined && body.split !== null;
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
  return { ok: true, value: { chosenOption: chosen, freeText: free, split, timing: timing.value ?? null } };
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
