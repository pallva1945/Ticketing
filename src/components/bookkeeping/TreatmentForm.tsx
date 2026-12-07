import React, { useEffect, useId, useMemo, useState } from 'react';
import { ArrowLeftRight, Plus, X } from 'lucide-react';
import { fetchClassification, fetchReportLines, type ClassificationRow, type LedgerChange, type LedgerMonths } from './api';
import {
  CLASS_MAX, EXCLUDED_LINE, INTERCOMPANY_CATEGORY, INTERCOMPANY_COMPANIES, INTERCOMPANY_LINE, INTERCOMPANY_SUBCATEGORIES, N_MONTHS_MAX, TREATMENT_MAX_PARTS,
  intercompanyDetail, isIntercompany, periodOf, previewTreatment, seasonStart, validateTreatment, type TreatmentPart,
} from './decisionRules';
import { formatAmount } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

const field = 'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm outline-none transition-colors duration-150 focus:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500';

type Unit = 'PV' | 'VB' | 'PV80' | 'PV50' | 'custom';
const UNIT_PV: Record<Exclude<Unit, 'custom'>, number> = { PV: 1, VB: 0, PV80: 0.8, PV50: 0.5 };
const UNIT_LABEL: Record<Unit, string> = { PV: 'PV', VB: 'VB', PV80: 'PV 80% · VB 20%', PV50: 'PV 50% · VB 50%', custom: 'Custom %' };
const unitOf = (pv: number): Unit => (Object.entries(UNIT_PV).find(([, v]) => Math.abs(v - pv) < 0.0005)?.[0] as Unit | undefined) ?? 'custom';
type TimingMode = 'this' | 'month' | 'spread';
const timingOf = (p: TreatmentPart): TimingMode => (p.this_month ? 'this' : p.n_months > 1 ? 'spread' : 'month');

// Report lines change rarely: one request per page load.
let linesPromise: Promise<{ report_line: string; statement_section: string | null }[]> | null = null;
export function useReportLines() {
  const [lines, setLines] = useState<{ report_line: string; statement_section: string | null }[]>([]);
  useEffect(() => {
    let cancelled = false;
    linesPromise ??= fetchReportLines().then(r => r.lines).catch(e => { linesPromise = null; throw e; });
    linesPromise.then(l => { if (!cancelled) setLines(l); }).catch(() => undefined);
    return () => { cancelled = true; };
  }, []);
  return lines;
}

// Category / subcategory / detail suggestions per report line: one request per line per page load.
const classPromises = new Map<string, Promise<ClassificationRow[]>>();
export function useClassification(line: string) {
  const [rows, setRows] = useState<ClassificationRow[]>([]);
  useEffect(() => {
    if (!line || line === EXCLUDED_LINE) { setRows([]); return; }
    let cancelled = false;
    let p = classPromises.get(line);
    if (!p) {
      p = fetchClassification(line).then(r => r.rows).catch(e => { classPromises.delete(line); throw e; });
      classPromises.set(line, p);
    }
    p.then(r => { if (!cancelled) setRows(r); }).catch(() => { if (!cancelled) setRows([]); });
    return () => { cancelled = true; };
  }, [line]);
  return rows;
}

/** Distinct values, most used first (rows arrive grouped with a count). */
const ranked = (rows: ClassificationRow[], pick: (r: ClassificationRow) => string | null, limit = 60) => {
  const m = new Map<string, number>();
  for (const r of rows) { const v = pick(r); if (v) m.set(v, (m.get(v) ?? 0) + r.n); }
  return [...m].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, limit).map(([v]) => v);
};

/** Category, subcategory and detail: free text, with the values already used on this line suggested. */
const ClassFields: React.FC<{ bk: Bk; part: TreatmentPart; onChange: (patch: Partial<TreatmentPart>) => void }> = ({ bk, part, onChange }) => {
  const { t } = bk;
  const id = useId();
  const rows = useClassification(part.report_line);
  const cat = part.category?.trim() || '';
  const sub = part.subcategory?.trim() || '';
  const lists = useMemo(() => {
    const inCat = cat ? rows.filter(r => r.category === cat) : rows;
    const inSub = sub ? inCat.filter(r => r.subcategory === sub) : inCat;
    return { categories: ranked(rows, r => r.category), subcategories: ranked(inCat.length ? inCat : rows, r => r.subcategory), details: ranked(inSub.length ? inSub : inCat, r => r.detail, 80) };
  }, [rows, cat, sub]);
  const input = (key: 'category' | 'subcategory' | 'detail', label: string, list: string[]) => (
    <label className="flex min-w-[9rem] flex-1 flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
      {t(label)}
      <input type="text" list={`${id}-${key}`} maxLength={CLASS_MAX} value={part[key] ?? ''} autoComplete="off"
        onChange={e => onChange({ [key]: e.target.value } as Partial<TreatmentPart>)} className={`${field} w-full normal-case tracking-normal`} />
      <datalist id={`${id}-${key}`}>{list.map(v => <option key={v} value={v} />)}</datalist>
    </label>
  );
  return (
    <div className="flex flex-wrap gap-2">
      {input('category', 'Category', lists.categories)}
      {input('subcategory', 'Subcategory', lists.subcategories)}
      {input('detail', 'Detail', lists.details)}
    </div>
  );
};

const OTHER = '__other__';
const looseIntercompany = (detail: string | null | undefined) => {
  const m = /^Intercompany:\s*(.*?)\s*→\s*(.*)$/.exec((detail ?? '').trim());
  return { from: m?.[1] ?? '', to: m?.[2] ?? '' };
};
/** Group company of a case, in the names used for transfers. */
export const groupCompanyOf = (company: string | null | undefined) => {
  const c = (company ?? '').trim().toLowerCase();
  if (!c) return '';
  if (c === 'pv' || c.startsWith('pallacanestro')) return 'PV';
  if (c.startsWith('campus')) return 'Campus Varese SSD';
  if (c.startsWith('robur')) return 'Robur et Fides';
  if (c === 'lsg') return 'LSG';
  return company!.trim();
};

/** "Transfer between group companies": from → to, kind; stored as category/subcategory/detail. */
const IntercompanyFields: React.FC<{ bk: Bk; part: TreatmentPart; onChange: (patch: Partial<TreatmentPart>) => void }> = ({ bk, part, onChange }) => {
  const { t } = bk;
  const known = INTERCOMPANY_COMPANIES as readonly string[];
  const parsed = looseIntercompany(part.detail);
  const [fromOther, setFromOther] = useState(!!parsed.from && !known.includes(parsed.from));
  const [toOther, setToOther] = useState(!!parsed.to && !known.includes(parsed.to));
  const set = (from: string, to: string) => onChange({ detail: intercompanyDetail(from, to) });
  const company = (label: string, value: string, other: boolean, setOther: (v: boolean) => void, write: (v: string) => void) => (
    <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
      {t(label)}
      <div className="flex gap-1.5">
        <select value={other ? OTHER : value} className={`${field} normal-case tracking-normal`}
          onChange={e => { if (e.target.value === OTHER) { setOther(true); write(''); } else { setOther(false); write(e.target.value); } }}>
          <option value="">{t('Choose…')}</option>
          {known.map(c => <option key={c} value={c}>{c}</option>)}
          <option value={OTHER}>{t('Other company…')}</option>
        </select>
        {other && <input type="text" maxLength={80} value={value} placeholder={t('Company name')} onChange={e => write(e.target.value)} className={`${field} w-40 normal-case tracking-normal`} />}
      </div>
    </label>
  );
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-end gap-2">
        {company('From company', parsed.from, fromOther, setFromOther, v => set(v, parsed.to))}
        <ArrowLeftRight size={15} className="mb-2.5 text-gray-400" />
        {company('To company', parsed.to, toOther, setToOther, v => set(parsed.from, v))}
        <label className="flex flex-col gap-1 text-[11px] font-medium uppercase tracking-wide text-gray-500">
          {t('Kind')}
          <select value={(INTERCOMPANY_SUBCATEGORIES as readonly string[]).includes(part.subcategory ?? '') ? part.subcategory! : ''} onChange={e => onChange({ subcategory: e.target.value })} className={`${field} normal-case tracking-normal`}>
            <option value="">{t('Choose…')}</option>
            {INTERCOMPANY_SUBCATEGORIES.map(s => <option key={s} value={s}>{t(s)}</option>)}
          </select>
        </label>
      </div>
      <p className="text-xs text-gray-500">{t('Does not count as cost or revenue; it is tracked so both companies match.')}</p>
    </div>
  );
};

export const newPart = (bookedMonth: string, reportLine = ''): TreatmentPart =>
  ({ share: 0, report_line: reportLine, pv_share: 1, start_period: periodOf(bookedMonth), n_months: 1, this_month: true });

/** Month-by-month PV / VB, before → after. */
export const LedgerPreview: React.FC<{ bk: Bk; before: LedgerMonths[] | null; after: LedgerMonths[] }> = ({ bk, before, after }) => {
  const { t } = bk;
  const months = [...new Set([...(before ?? []).map(m => m.month), ...after.map(m => m.month)])].sort();
  if (!months.length) return <p className="text-xs text-gray-500">{t('Nothing in the P&L')}</p>;
  const b = new Map((before ?? []).map(m => [m.month, m]));
  const a = new Map(after.map(m => [m.month, m]));
  const cell = (n: number | undefined) => (n ? formatAmount(n) : '—');
  return (
    <div className="overflow-x-auto">
      <table className="min-w-full text-xs tabular-nums">
        <thead className="text-gray-500">
          <tr>
            <th className="py-1 pr-3 text-left font-medium">{t('Month')}</th>
            {before && <th className="px-2 py-1 text-right font-medium" colSpan={2}>{t('Now')}</th>}
            <th className="px-2 py-1 text-right font-medium" colSpan={2}>{t(before ? 'After' : 'Booked')}</th>
            {after.some(m => m.excluded) && <th className="px-2 py-1 text-right font-medium">{t('Not in the P&L')}</th>}
          </tr>
          <tr className="text-[10px] uppercase tracking-wide">
            <th />
            {before && <><th className="px-2 text-right font-normal">PV</th><th className="px-2 text-right font-normal">VB</th></>}
            <th className="px-2 text-right font-normal">PV</th><th className="px-2 text-right font-normal">VB</th>
            {after.some(m => m.excluded) && <th />}
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-800">
          {months.map(m => {
            const x = a.get(m); const y = b.get(m);
            const changed = before && (Math.abs((x?.pv ?? 0) - (y?.pv ?? 0)) > 0.005 || Math.abs((x?.vb ?? 0) - (y?.vb ?? 0)) > 0.005);
            return (
              <tr key={m} className={changed ? 'text-gray-900 dark:text-white' : 'text-gray-500'}>
                <td className="py-1 pr-3">{bk.month(m)}</td>
                {before && <><td className="px-2 text-right">{cell(y?.pv)}</td><td className="px-2 text-right">{cell(y?.vb)}</td></>}
                <td className={`px-2 text-right ${changed ? 'font-medium' : ''}`}>{cell(x?.pv)}</td>
                <td className={`px-2 text-right ${changed ? 'font-medium' : ''}`}>{cell(x?.vb)}</td>
                {after.some(mm => mm.excluded) && <td className="px-2 text-right">{cell(x?.excluded)}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
};

interface Props {
  bk: Bk;
  value: TreatmentPart[];
  onChange: (parts: TreatmentPart[]) => void;
  total: number;
  bookedMonth: string;
  /** Current month-by-month PV/VB of the covered movements (for the before → after preview). */
  before: LedgerMonths[] | null;
  /** Company of the movements (pre-fills "From" in a transfer between group companies). */
  company?: string | null;
}

/**
 * "How should it be booked?": 1–4 parts, each with a share (% or amount),
 * a report line or "Not in the P&L", the unit (PV/VB) and the timing.
 */
export const TreatmentForm: React.FC<Props> = ({ bk, value, onChange, total, bookedMonth, before, company }) => {
  const { t } = bk;
  const lines = useReportLines();
  const [mode, setMode] = useState<'percent' | 'amount'>('percent');
  const abs = Math.abs(total) || 1;
  const setPart = (i: number, patch: Partial<TreatmentPart>) => onChange(value.map((p, j) => (j === i ? { ...p, ...patch } : p)));
  const sum = value.reduce((a, p) => a + (Number(p.share) || 0), 0);
  const left = Math.round((1 - sum) * 100000) / 100000;
  const check = validateTreatment({ parts: value }, lines.length ? lines.map(l => l.report_line) : null);
  const after = check.ok ? previewTreatment(check.value!, total) : null;
  const season = seasonStart(bookedMonth);
  const sections = [...new Set(lines.map(l => l.statement_section ?? ''))];
  const known = new Set(lines.map(l => l.report_line));

  const transfer = value.length === 1 && isIntercompany(value[0]);
  const toggleTransfer = () => {
    const first = value[0] ?? newPart(bookedMonth);
    if (transfer) { onChange([{ ...first, report_line: '', category: null, subcategory: null, detail: null }]); return; }
    onChange([{ ...first, share: 1, report_line: INTERCOMPANY_LINE, pv_share: 1, category: INTERCOMPANY_CATEGORY, subcategory: null, detail: intercompanyDetail(groupCompanyOf(company), '') }]);
  };

  const addPart = () => {
    const last = value[value.length - 1];
    const base = last ?? newPart(bookedMonth);
    if (left > 0.001 || !last) { onChange([...value, { ...base, share: Math.max(0, Math.round(left * 10000) / 10000), note: null }]); return; }
    // Fully assigned: split the last part in two.
    const half = Math.round((last.share / 2) * 10000) / 10000;
    onChange([...value.slice(0, -1), { ...last, share: last.share - half }, { ...last, share: half, note: null }]);
  };

  return (
    <div className="space-y-3 rounded-xl border border-gray-200 p-3 dark:border-gray-700">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('How should it be booked?')}</span>
        <div className="flex items-center gap-3">
          <span className={`text-xs tabular-nums ${Math.abs(left) <= 0.001 ? 'text-emerald-700 dark:text-emerald-400' : 'text-amber-700 dark:text-amber-400'}`}>
            {Math.abs(left) <= 0.001 ? t('Fully assigned') : t('Left to assign: {x}', { x: mode === 'percent' ? `${(left * 100).toLocaleString('it-IT', { maximumFractionDigits: 2 })}%` : formatAmount(left * abs) })}
          </span>
          <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs dark:border-gray-700 dark:bg-gray-900" role="group">
            {(['percent', 'amount'] as const).map(m => (
              <button key={m} type="button" aria-pressed={mode === m} onClick={() => setMode(m)}
                className={`rounded-md px-2.5 py-1 font-medium transition-colors duration-150 ${mode === m ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`}>
                {m === 'percent' ? '%' : '€'}
              </button>
            ))}
          </div>
        </div>
      </div>

      <button type="button" aria-pressed={transfer} onClick={toggleTransfer}
        className={`flex w-full items-center gap-2 rounded-lg border px-3 py-2 text-left text-sm transition-colors duration-150 ${transfer
          ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
          : 'border-dashed border-gray-300 text-gray-700 hover:border-gray-500 dark:border-gray-600 dark:text-gray-300 dark:hover:border-gray-400'}`}>
        <ArrowLeftRight size={15} className="shrink-0 opacity-70" />{t('Transfer between group companies — not in the P&L')}
      </button>

      {value.map((p, i) => {
        const ic = isIntercompany(p);
        const unit = unitOf(p.pv_share);
        const timing = timingOf(p);
        const shown = mode === 'percent' ? Math.round(p.share * 10000) / 100 : Math.round(p.share * abs * 100) / 100;
        return (
          <div key={i} className="space-y-2 rounded-lg bg-gray-50 p-3 dark:bg-gray-800/50">
            <div className="flex flex-wrap items-center gap-2">
              {value.length > 1 && <span className="w-12 text-xs font-medium text-gray-500">{t('Part {n}', { n: i + 1 })}</span>}
              {value.length > 1 && (
                <div className="relative">
                  <input type="number" min={0} step={mode === 'percent' ? 1 : 0.01} aria-label={t('Share')} value={shown || ''}
                    onChange={e => { const n = Number(e.target.value); setPart(i, { share: mode === 'percent' ? n / 100 : n / abs }); }}
                    className={`${field} w-28 pr-7 tabular-nums`} />
                  <span className="pointer-events-none absolute right-2.5 top-2 text-sm text-gray-400">{mode === 'percent' ? '%' : '€'}</span>
                </div>
              )}
              <select aria-label={t('Report line')} value={p.report_line} onChange={e => setPart(i, { report_line: e.target.value })} className={`${field} min-w-[12rem] flex-1`}>
                <option value="">{t('Choose the line…')}</option>
                {p.report_line && p.report_line !== EXCLUDED_LINE && lines.length > 0 && !known.has(p.report_line) && <option value={p.report_line}>{p.report_line}</option>}
                {sections.map(sec => (
                  <optgroup key={sec} label={sec || t('Other')}>
                    {lines.filter(l => (l.statement_section ?? '') === sec).map(l => <option key={l.report_line} value={l.report_line}>{l.report_line}</option>)}
                  </optgroup>
                ))}
                <option value={EXCLUDED_LINE}>{t('Not in the P&L')}</option>
              </select>
              {value.length > 1 && (
                <button type="button" onClick={() => { const rest = value.filter((_, j) => j !== i); onChange(rest.length === 1 ? [{ ...rest[0], share: 1 }] : rest); }} aria-label={t('Remove part')}
                  className="rounded-lg p-2 text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"><X size={15} /></button>
              )}
            </div>
            {ic ? <IntercompanyFields bk={bk} part={p} onChange={patch => setPart(i, patch)} />
              : p.report_line && <ClassFields bk={bk} part={p} onChange={patch => setPart(i, patch)} />}
            {p.report_line !== EXCLUDED_LINE && !ic && (
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label={t('Business unit')} value={unit} onChange={e => { const u = e.target.value as Unit; setPart(i, { pv_share: u === 'custom' ? p.pv_share : UNIT_PV[u] }); }} className={field}>
                  {(Object.keys(UNIT_LABEL) as Unit[]).map(u => <option key={u} value={u}>{t(UNIT_LABEL[u])}</option>)}
                </select>
                {unit === 'custom' && (
                  <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                    PV <input type="number" min={0} max={100} aria-label={t('PV share')} value={Math.round(p.pv_share * 10000) / 100}
                      onChange={e => setPart(i, { pv_share: Math.max(0, Math.min(100, Number(e.target.value))) / 100 })} className={`${field} w-20`} /> %
                    <span className="ml-1">· VB {Math.round((1 - p.pv_share) * 10000) / 100} %</span>
                  </label>
                )}
              </div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label={t('Timing')} value={timing} className={field} onChange={e => {
                const m = e.target.value as TimingMode;
                if (m === 'this') setPart(i, { this_month: true, start_period: periodOf(bookedMonth), n_months: 1 });
                else if (m === 'month') setPart(i, { this_month: false, n_months: 1 });
                else setPart(i, { this_month: false, n_months: Math.max(2, p.n_months) });
              }}>
                <option value="this">{t('This month')} ({bk.month(bookedMonth)})</option>
                <option value="month">{t('A chosen month')}</option>
                <option value="spread">{t('Spread over months')}</option>
              </select>
              {timing !== 'this' && (
                <input type="month" aria-label={t('From')} value={p.start_period.slice(0, 7)} onChange={e => e.target.value && setPart(i, { start_period: periodOf(e.target.value) })} className={field} />
              )}
              {timing === 'spread' && (
                <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                  <input type="number" min={2} max={N_MONTHS_MAX} aria-label={t('Months')} value={p.n_months}
                    onChange={e => setPart(i, { n_months: Math.round(Number(e.target.value)) })} className={`${field} w-20`} /> {t('months')}
                </label>
              )}
              <button type="button" onClick={() => setPart(i, { this_month: false, start_period: `${season}-09-01`, n_months: 10 })}
                className="rounded-md px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white">{t('10 months Sep–Jun')}</button>
              <button type="button" onClick={() => setPart(i, { this_month: false, start_period: `${season}-07-01`, n_months: 12 })}
                className="rounded-md px-2 py-1 text-xs font-medium text-gray-600 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-gray-800 dark:hover:text-white">{t('12 months Jul–Jun')}</button>
            </div>
            <input type="text" maxLength={500} aria-label={t('Note')} placeholder={t('Note (optional)')} value={p.note ?? ''}
              onChange={e => setPart(i, { note: e.target.value })} className={`${field} w-full`} />
          </div>
        );
      })}

      {value.length < TREATMENT_MAX_PARTS && (
        <button type="button" onClick={addPart} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 transition-colors duration-150 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white">
          <Plus size={15} />{t('Add a part')}
        </button>
      )}
      {!check.ok && <p className="text-xs text-amber-700 dark:text-amber-400">{t(check.error!)}</p>}
      {after && <LedgerPreview bk={bk} before={before} after={after} />}
    </div>
  );
};

/** Before → after report lines of a decision applied in Bookkeeping. */
export const LedgerChangeSummary: React.FC<{ bk: Bk; change: LedgerChange | null; months?: boolean }> = ({ bk, change, months }) => {
  const { t } = bk;
  if (!change) return null;
  const list = (rows: { report_line: string; amount: number }[]) => (rows.length
    ? rows.map(r => `${r.report_line === '' ? t('Not in the P&L') : r.report_line} ${formatAmount(r.amount)}`).join(' · ')
    : t('Not in the P&L'));
  return (
    <div className="space-y-1 text-xs">
      <p><span className="text-gray-500">{t('Before')}:</span> <span className="text-gray-700 dark:text-gray-300">{list(change.before.lines)}</span></p>
      <p><span className="text-gray-500">{t('After')}:</span> <span className="font-medium text-gray-900 dark:text-gray-100">{list(change.after.lines)}</span></p>
      {months && <LedgerPreview bk={bk} before={change.before.months} after={change.after.months} />}
    </div>
  );
};

export const parseChange = (raw: unknown): LedgerChange | null => {
  let v: any = raw;
  if (typeof raw === 'string') { try { v = JSON.parse(raw); } catch { return null; } }
  if (v && typeof v === 'object' && v.change && !v.before) v = v.change;
  return v && v.before && v.after && Array.isArray(v.before.lines) && Array.isArray(v.after.lines) ? v as LedgerChange : null;
};
/** proposed_treatment JSON of a decision applied straight to the ledger? */
export const isLedgerDecision = (proposed: unknown) => {
  let v: any = proposed;
  if (typeof proposed === 'string') { try { v = JSON.parse(proposed); } catch { return false; } }
  return !!v && v.ledger === 'bk_treatments';
};
