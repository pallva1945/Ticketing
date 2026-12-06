import React from 'react';
import { AlertTriangle, CheckCircle2, CircleDashed } from 'lucide-react';
import type { SummaryResponse } from './api';
import { formatMonth } from '../../utils/bookkeepingFormat';

const n = (v: number) => v.toLocaleString('it-IT');

interface Props {
  summary: SummaryResponse | null;
  loading: boolean;
  activeMonth?: string;
  activeStatus?: string;
  onMonth: (month: string | undefined) => void;
  onStatus: (status: string | undefined) => void;
}

export const ReviewProgress: React.FC<Props> = ({ summary, loading, activeMonth, activeStatus, onMonth, onStatus }) => {
  if (loading && !summary) {
    return (
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
        <div className="h-[92px] animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />
        <div className="flex gap-3">{[0, 1, 2].map(i => <div key={i} className="h-[92px] w-36 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />)}</div>
      </div>
    );
  }
  if (!summary) return null;
  const { counters } = summary;
  const months = summary.months;
  const overall = counters.total ? counters.reviewed / counters.total : 0;

  const counter = (key: string, title: string, value: number, icon: React.ReactNode, tone: string) => {
    const active = activeStatus === key;
    return (
      <button
        onClick={() => onStatus(active ? undefined : key)}
        aria-pressed={active}
        className={`flex min-w-[8.5rem] flex-col items-start rounded-xl border px-4 py-3 text-left transition-colors duration-150 ${active
          ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
          : 'border-gray-200 bg-white hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700'}`}
      >
        <span className={`flex items-center gap-1.5 text-xs font-medium ${active ? '' : tone}`}>{icon}{title}</span>
        <span className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{n(value)}</span>
      </button>
    );
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_auto]">
      <div className="rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900">
        <div className="mb-2.5 flex items-baseline justify-between gap-3">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-500">Review progress by booked month</span>
          <span className="text-xs tabular-nums text-gray-500">
            {n(counters.reviewed)} / {n(counters.total)} · {(overall * 100).toLocaleString('it-IT', { maximumFractionDigits: 1 })}%
          </span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-1">
          {months.map(m => {
            const pct = m.total ? (m.reviewed / m.total) * 100 : 0;
            const active = activeMonth === m.month;
            return (
              <button
                key={m.month}
                onClick={() => onMonth(active ? undefined : m.month)}
                aria-pressed={active}
                title={`${formatMonth(m.month, true)}: ${n(m.reviewed)} of ${n(m.total)} reviewed${m.changed ? `, ${n(m.changed)} changed since review` : ''}`}
                className={`min-w-[6.5rem] flex-1 rounded-lg px-2.5 py-2 text-left transition-colors duration-150 ${active ? 'bg-gray-100 ring-1 ring-gray-300 dark:bg-gray-800 dark:ring-gray-600' : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}`}
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium text-gray-900 dark:text-gray-100">{formatMonth(m.month)}</span>
                  {m.changed > 0 && <AlertTriangle size={12} className="text-amber-500" aria-label={`${m.changed} changed since review`} />}
                </div>
                <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-gray-200 dark:bg-gray-800">
                  <div className={`h-full rounded-full transition-[width] duration-150 ${pct >= 100 ? 'bg-emerald-500' : 'bg-gray-700 dark:bg-gray-300'}`} style={{ width: `${pct}%` }} />
                </div>
                <div className="mt-1 text-[11px] tabular-nums text-gray-500">{n(m.reviewed)} / {n(m.total)}</div>
              </button>
            );
          })}
          {!months.length && <span className="py-3 text-sm text-gray-500">No movements in scope.</span>}
        </div>
      </div>
      <div className="flex gap-3 overflow-x-auto">
        {counter('unreviewed', 'Unreviewed', counters.unreviewed, <CircleDashed size={13} />, 'text-gray-500')}
        {counter('reviewed', 'Reviewed', counters.reviewed, <CheckCircle2 size={13} />, 'text-emerald-600 dark:text-emerald-400')}
        {counter('changed_since_review', 'Changed since review', counters.changed_since_review, <AlertTriangle size={13} />, 'text-amber-600 dark:text-amber-400')}
      </div>
    </div>
  );
};
