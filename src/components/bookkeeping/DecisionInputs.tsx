import React from 'react';
import { Plus, X } from 'lucide-react';
import {
  SPLIT_MAX_PARTS, TIMING_KINDS, UNIT_CHOICES, previewSplit, previewTiming, validateSplit,
  type SplitInput, type SplitPartInput, type Timing, type TimingKind, type UnitChoice,
} from './decisionRules';
import { formatAmount } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

export const TIMING_LABELS: Record<TimingKind, string> = {
  cost_month: 'Month of the cost',
  specific_month: 'A specific month',
  spread_sep_jun: 'Spread 10 months (Sep–Jun)',
  spread_12: 'Spread 12 months (Jul–Jun)',
  per_home_game: 'Per home game',
  document_period: 'Period on the document',
};
export const UNIT_LABELS: Record<UnitChoice, string> = {
  PV: 'PV', VB: 'VB', PV80_VB20: 'PV 80% · VB 20%', PV50_VB50: 'PV 50% · VB 50%', custom: 'Custom %',
};

const field = 'h-9 rounded-lg border border-gray-200 bg-white px-2.5 text-sm outline-none transition-colors duration-150 focus:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500';

/** Timing choice: a select plus the month or date pickers it needs. `null` = keep as booked. */
export const TimingPicker: React.FC<{ bk: Bk; value: Timing | null; onChange: (t: Timing | null) => void; allowKeep?: boolean; compact?: boolean }> = ({ bk, value, onChange, allowKeep = true, compact }) => {
  const { t } = bk;
  const kind = value?.kind ?? (allowKeep ? '' : 'cost_month');
  return (
    <div className={`flex flex-wrap items-center gap-2 ${compact ? '' : 'text-sm'}`}>
      <select aria-label={t('Timing')} value={kind} onChange={e => onChange(e.target.value ? { kind: e.target.value as TimingKind } : null)} className={field}>
        {allowKeep && <option value="">{t('Keep the current timing')}</option>}
        {TIMING_KINDS.map(k => <option key={k} value={k}>{t(TIMING_LABELS[k])}</option>)}
      </select>
      {value?.kind === 'specific_month' && (
        <input type="month" aria-label={t('Month')} value={value.month ?? ''} onChange={e => onChange({ kind: 'specific_month', month: e.target.value })} className={field} />
      )}
      {value?.kind === 'document_period' && (
        <>
          <input type="date" aria-label={t('From')} value={value.from ?? ''} onChange={e => onChange({ ...value, from: e.target.value })} className={field} />
          <span className="text-gray-400">→</span>
          <input type="date" aria-label={t('To')} value={value.to ?? ''} onChange={e => onChange({ ...value, to: e.target.value })} className={field} />
        </>
      )}
    </div>
  );
};

/** Small month-by-month bars of the resulting amounts. */
export const PreviewBar: React.FC<{ bk: Bk; months: { month: string; amount: number }[] | null }> = ({ bk, months }) => {
  const { t } = bk;
  if (months === null) return <p className="text-xs text-gray-500">{t('Spread over the home-game calendar when the decision is applied.')}</p>;
  if (!months.length) return null;
  const max = Math.max(...months.map(m => Math.abs(m.amount)), 1);
  return (
    <div>
      <div className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{t('Month by month')}</div>
      <div className="mt-2 flex items-end gap-1 overflow-x-auto pb-1">
        {months.map(m => (
          <div key={m.month} className="flex min-w-[3.25rem] flex-col items-center gap-1" title={`${bk.month(m.month)} · ${formatAmount(m.amount)}`}>
            <span className="text-[10px] tabular-nums text-gray-500">{Math.round(m.amount).toLocaleString('it-IT')}</span>
            <div className="flex h-10 w-full items-end rounded bg-gray-100 dark:bg-gray-800">
              <div className="w-full rounded bg-gray-700 dark:bg-gray-300" style={{ height: `${Math.max(6, (Math.abs(m.amount) / max) * 100)}%` }} />
            </div>
            <span className="text-[10px] text-gray-600 dark:text-gray-400">{bk.month(m.month)}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

export function timingPreview(amount: number, timing: Timing | null, refMonth: string) {
  return previewTiming(amount, timing, refMonth);
}

export const emptyPart = (reportLine = ''): SplitPartInput => ({ share: 0, report_line: reportLine, business_unit: 'PV' });

/** Split across up to 4 parts by percentage or amount; each part has line, unit and timing. */
export const SplitEditor: React.FC<{
  bk: Bk; value: SplitInput; onChange: (s: SplitInput) => void; total: number; refMonth: string; reportLines: string[];
}> = ({ bk, value, onChange, total, refMonth, reportLines }) => {
  const { t } = bk;
  const setPart = (i: number, patch: Partial<SplitPartInput>) => onChange({ ...value, parts: value.parts.map((p, j) => (j === i ? { ...p, ...patch } : p)) });
  const sum = value.parts.reduce((a, p) => a + (Number(p.share) || 0), 0);
  const target = value.mode === 'percent' ? 100 : Math.abs(total);
  const left = Math.round((target - sum) * 100) / 100;
  const check = validateSplit(value, total);
  const preview = check.ok ? previewSplit(check.value!, refMonth) : undefined;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-xs dark:border-gray-700 dark:bg-gray-900" role="group">
          {(['percent', 'amount'] as const).map(m => (
            <button key={m} type="button" aria-pressed={value.mode === m} onClick={() => onChange({ ...value, mode: m, parts: value.parts.map(p => ({ ...p, share: 0 })) })}
              className={`rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${value.mode === m ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`}>
              {t(m === 'percent' ? 'By percentage' : 'By amount')}
            </button>
          ))}
        </div>
        <span className={`text-xs tabular-nums ${left === 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-gray-600 dark:text-gray-400'}`}>
          {left === 0 ? t('Fully assigned') : t('Left to assign: {x}', { x: value.mode === 'percent' ? `${left.toLocaleString('it-IT')}%` : formatAmount(left) })}
        </span>
      </div>
      <datalist id="bk-report-lines">{reportLines.map(l => <option key={l} value={l} />)}</datalist>
      {value.parts.map((p, i) => (
        <div key={i} className="rounded-lg border border-gray-200 p-3 dark:border-gray-700">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 text-xs font-medium text-gray-500">{t('Part {n}', { n: i + 1 })}</span>
            <div className="relative">
              <input type="number" min={0} step={value.mode === 'percent' ? 1 : 0.01} aria-label={t('Share')} value={p.share || ''} onChange={e => setPart(i, { share: Number(e.target.value) })}
                className={`${field} w-28 pr-7 tabular-nums`} />
              <span className="pointer-events-none absolute right-2.5 top-2 text-sm text-gray-400">{value.mode === 'percent' ? '%' : '€'}</span>
            </div>
            <input list="bk-report-lines" aria-label={t('Report line')} placeholder={t('Report line')} value={p.report_line} onChange={e => setPart(i, { report_line: e.target.value })} className={`${field} min-w-[14rem] flex-1`} />
            {value.parts.length > 2 && (
              <button type="button" onClick={() => onChange({ ...value, parts: value.parts.filter((_, j) => j !== i) })} aria-label={t('Remove part')} className="rounded-lg p-2 text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"><X size={15} /></button>
            )}
          </div>
          <div className="mt-2 flex flex-wrap items-center gap-2 pl-16">
            <select aria-label={t('Business unit')} value={p.business_unit} onChange={e => setPart(i, { business_unit: e.target.value as UnitChoice })} className={field}>
              {UNIT_CHOICES.map(u => <option key={u} value={u}>{t(UNIT_LABELS[u])}</option>)}
            </select>
            {p.business_unit === 'custom' && (
              <label className="flex items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400">
                PV <input type="number" min={0} max={100} value={p.pv_pct ?? ''} onChange={e => setPart(i, { pv_pct: Number(e.target.value) })} className={`${field} w-20`} /> %
                <span className="ml-1">· VB {p.pv_pct !== undefined && Number.isFinite(p.pv_pct) ? 100 - p.pv_pct : '—'} %</span>
              </label>
            )}
            <TimingPicker bk={bk} value={p.timing ?? null} onChange={timing => setPart(i, { timing: timing ?? undefined })} />
          </div>
        </div>
      ))}
      {value.parts.length < SPLIT_MAX_PARTS && (
        <button type="button" onClick={() => onChange({ ...value, parts: [...value.parts, emptyPart()] })} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-700 transition-colors duration-150 hover:text-gray-900 dark:text-gray-300 dark:hover:text-white">
          <Plus size={15} />{t('Add a part')}
        </button>
      )}
      {!check.ok && sum > 0 && <p className="text-xs text-amber-700 dark:text-amber-400">{t(check.error!)}</p>}
      {preview !== undefined && <PreviewBar bk={bk} months={preview} />}
    </div>
  );
};
