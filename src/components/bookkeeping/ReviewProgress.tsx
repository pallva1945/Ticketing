import React from 'react';
import { AlertTriangle, Check, CheckCircle2, CircleDashed, Clock3 } from 'lucide-react';
import type { SummaryResponse } from './api';
import { useBk } from './useBk';

const n = (v: number) => v.toLocaleString('it-IT');

/** First month (chronologically, opening balances excluded) that still has work left. */
export function workingMonth(summary: SummaryResponse | null): string | undefined {
  if (!summary) return undefined;
  const months = summary.months.filter(m => !/apertura/i.test(m.month));
  return months.find(m => m.reviewed < m.total)?.month;
}

interface Props {
  summary: SummaryResponse | null;
  loading: boolean;
  activeMonth?: string;
  activeStatus?: string;
  onMonth: (month: string | undefined) => void;
  onStatus: (status: string | undefined) => void;
}

export const ReviewProgress: React.FC<Props> = ({ summary, loading, activeMonth, activeStatus, onMonth, onStatus }) => {
  const { t, v, month } = useBk();
  if (loading && !summary) {
    return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="h-[100px] animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />
        <div className="flex gap-3">{[0, 1, 2].map(i => <div key={i} className="h-[100px] w-36 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />)}</div>
      </div>
    );
  }
  if (!summary) return null;
  const { counters } = summary;
  const working = workingMonth(summary);
  const done = counters.reviewed + (counters.decided ?? 0);
  const overall = counters.total ? done / counters.total : 0;

  const counter = (key: string, value: number, icon: React.ReactNode, tone: string) => {
    const active = activeStatus === key;
    return (
      <button
        onClick={() => onStatus(active ? undefined : key)}
        aria-pressed={active}
        className={`flex min-w-[8.5rem] flex-col items-start rounded-xl border px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${active
          ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
          : 'border-gray-200 bg-white hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700'}`}
      >
        <span className={`flex items-center gap-1.5 text-xs font-medium ${active ? '' : tone}`}>{icon}{v('status', key)}</span>
        <span className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{n(value)}</span>
      </button>
    );
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('Review progress by booked month')}</span>
          <span className="text-xs tabular-nums text-gray-500">
            {n(done)} / {n(counters.total)} · {(overall * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%
          </span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {summary.months.map(m => {
            const pct = m.total ? (m.reviewed / m.total) * 100 : 0;
            const done = m.total > 0 && m.reviewed >= m.total;
            const active = activeMonth === m.month;
            const isWorking = m.month === working;
            return (
              <button
                key={m.month}
                onClick={() => onMonth(active ? undefined : m.month)}
                aria-pressed={active}
                title={`${month(m.month, true)}: ${t('{a} of {b} reviewed', { a: n(m.reviewed), b: n(m.total) })}${m.changed ? ` · ${n(m.changed)} ${v('status', 'changed_since_review').toLowerCase()}` : ''}`}
                className={`relative min-w-[6.75rem] flex-1 rounded-lg px-2.5 py-2 text-left ring-1 ring-inset transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${active
                  ? 'bg-gray-100 ring-gray-400 dark:bg-gray-800 dark:ring-gray-500'
                  : isWorking ? 'bg-sky-50/70 ring-sky-300/70 hover:bg-sky-50 dark:bg-sky-500/5 dark:ring-sky-500/30 dark:hover:bg-sky-500/10'
                  : 'ring-transparent hover:bg-gray-50 dark:hover:bg-gray-800/60'}`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{month(m.month)}</span>
                  {done ? (
                    <span className="flex h-4 w-4 items-center justify-center rounded-full bg-emerald-500 text-white" aria-label={t('Fully reviewed')}><Check size={11} strokeWidth={3} /></span>
                  ) : m.changed > 0 ? <AlertTriangle size={12} className="text-amber-500" aria-hidden /> : null}
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
                  <div className={`h-full rounded-full transition-[width] duration-150 ${done ? 'bg-emerald-500' : isWorking ? 'bg-sky-500' : 'bg-gray-700 dark:bg-gray-300'}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1 flex items-center justify-between text-[11px] tabular-nums text-gray-500">
                  <span>{n(m.reviewed)} / {n(m.total)}</span>
                  {isWorking && <span className="font-medium text-sky-700 dark:text-sky-300">{t('Working month')}</span>}
                </div>
              </button>
            );
          })}
          {!summary.months.length && <span className="py-3 text-sm text-gray-500">{t('No movements in scope.')}</span>}
        </div>
      </div>
      <div className="flex gap-3 overflow-x-auto">
        {counter('unreviewed', counters.unreviewed, <CircleDashed size={13} />, 'text-gray-500')}
        {counter('reviewed', counters.reviewed, <CheckCircle2 size={13} />, 'text-emerald-600 dark:text-emerald-400')}
        {counter('decided', counters.decided ?? 0, <Clock3 size={13} />, 'text-sky-600 dark:text-sky-400')}
        {counter('changed_since_review', counters.changed_since_review, <AlertTriangle size={13} />, 'text-amber-600 dark:text-amber-400')}
      </div>
    </div>
  );
};
