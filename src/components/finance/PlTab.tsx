import React, { useState } from 'react';
import type { PlResponse, PlRow, PlSection } from './financeApi';
import { type FinanceReport, goodBad, money, pct, ReportFrame, SkeletonTable, stickyCol, stickyCorner, stickyHead } from './FinanceBits';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import type { Bk } from '../bookkeeping/useBk';

type Mode = 'actual' | 'budget' | 'variance';
type Kind = 'line' | 'subtotal' | 'key';

/**
 * Traditional income statement, July–June. The toggle views are exclusive: Actual (closed
 * months + YTD Actual, each with the budget in small type underneath), Budget (12 months + YTD Budget + Full year Budget), Variance (closed
 * months + YTD Variance + YTD Variance %). Year to date covers closed months only.
 * Amounts: revenue positive, cost negative, so Variance = Actual − Budget is good when positive.
 */
export const PlTab: React.FC<{ bk: Bk; report: FinanceReport<PlResponse> }> = ({ bk, report }) => {
  const { t } = bk;
  const { data, loading, failed, retry, refresh } = report;
  const [mode, setMode] = useState<Mode>('actual');
  // Actual / Variance: closed months only. Budget: all 12 months plus the full-year total.
  const allMonths = data?.months ?? [];
  const months = allMonths.map((m, i) => ({ ...m, i })).filter(m => mode === 'budget' || m.closed);
  const cols = 1 + (data ? months.length : 12) + (mode === 'actual' ? 1 : 2);
  const seg = (active: boolean) => `rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`;

  /** Actual view only: the budget in small muted type under the actual. */
  const withBudget = (main: React.ReactNode, budget: number | null) => (
    <>
      <span>{main}</span>
      <span className="block text-[10px] font-normal leading-tight text-gray-400 dark:text-gray-500">{money(budget)}</span>
    </>
  );
  /** Each view shows one kind of figure only: actuals (budget underneath), budgets, or variances. */
  const cell = (r: PlRow, i: number) => {
    const closed = allMonths[i]?.closed;
    const a = r.actual[i]; const b = r.budget[i];
    if (mode === 'budget') return <span className={closed ? '' : 'text-gray-400 dark:text-gray-500'}>{money(b)}</span>;
    if (mode === 'variance') {
      if (b === null && Math.round(a ?? 0) === 0) return <span className="text-gray-400">—</span>;
      const v = (a ?? 0) - (b ?? 0);
      return <span className={goodBad(v)}>{money(v)}</span>;
    }
    return withBudget(money(a), b);
  };
  const fullYearBudget = (r: PlRow) => (r.budget.some(b => b !== null) ? money(r.budget.reduce<number>((sum, b) => sum + (b ?? 0), 0)) : '—');
  const totals: { head: string; value: (r: PlRow) => React.ReactNode; tone?: (r: PlRow) => string }[] =
    mode === 'actual' ? [{ head: 'YTD Actual', value: r => withBudget(money(r.ytd.actual), r.ytd.budget) }]
      : mode === 'budget' ? [{ head: 'YTD Budget', value: r => money(r.ytd.budget) }, { head: 'Full year Budget', value: fullYearBudget }]
        : [
          { head: 'YTD Variance', value: r => money(r.ytd.variance), tone: r => goodBad(r.ytd.variance) },
          { head: 'YTD Variance %', value: r => pct(r.ytd.variancePct), tone: r => goodBad(r.ytd.variance) },
        ];

  const rowEl = (label: string, r: PlRow, kind: Kind, key: string) => {
    const strong = kind !== 'line';
    const bg = kind === 'key' ? 'bg-gray-50 dark:bg-gray-900' : 'bg-white dark:bg-gray-950';
    return (
      <tr key={key} className={`${kind === 'line' ? 'border-b border-gray-100 dark:border-gray-800/60' : 'border-y border-gray-200 dark:border-gray-700'} ${bg} ${strong ? 'font-semibold' : ''}`}>
        <th scope="row" className={`${stickyCol} ${bg} whitespace-nowrap px-3 py-2 text-left ${kind === 'line' ? 'pl-6 font-normal' : ''}`}>{label}</th>
        {months.map(m => (
          <td key={m.month} className={`whitespace-nowrap px-3 py-2 text-right ${m.closed ? '' : 'bg-gray-50/60 dark:bg-gray-900/30'}`}>{cell(r, m.i)}</td>
        ))}
        {totals.map((c, i) => (
          <td key={c.head} className={`whitespace-nowrap px-3 py-2 text-right ${i === 0 ? 'border-l border-gray-200 dark:border-gray-800' : ''} ${c.tone?.(r) ?? ''}`}>{c.value(r)}</td>
        ))}
      </tr>
    );
  };
  const sectionHead = (title: string, key: string) => (
    <tr key={key} className="bg-white dark:bg-gray-950">
      <th scope="rowgroup" className={`${stickyCol} px-3 pb-1 pt-4 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500`}>{title}</th>
      <td colSpan={cols - 1} />
    </tr>
  );
  const section = (s: PlSection) => [
    sectionHead(t(s.title), `h-${s.id}`),
    ...s.lines.map(l => rowEl(l.label, l, 'line', `${s.id}-${l.label}`)),
    rowEl(t(s.subtotal.label), s.subtotal, 'subtotal', `t-${s.id}`),
  ];

  return (
    <div className="space-y-3 pb-10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group" aria-label={t('Monthly columns')}>
          {(['actual', 'budget', 'variance'] as const).map(id => (
            <button key={id} onClick={() => setMode(id)} aria-pressed={mode === id} className={seg(mode === id)}>{t(id === 'actual' ? 'Actual' : id === 'budget' ? 'Budget' : 'Variance')}</button>
          ))}
        </div>
        <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
      </div>

      {failed ? <LoadFailed message={t('Could not load the P&L.')} onRetry={retry} /> : (
        <ReportFrame stale={loading && !!data} busy={loading}>
          <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
            <thead>
              <tr className="text-xs font-medium text-gray-500">
                <th className={`${stickyCorner} min-w-[220px] border-b border-gray-200 px-3 py-2 text-left align-bottom dark:border-gray-800`}>{data ? t('Season {season}', { season: data.fiscalYear }) : ''}</th>
                {(data ? months : Array.from({ length: 12 }, (_, i) => ({ month: String(i), closed: true, i }))).map(m => (
                  <th key={m.month} className={`${stickyHead} min-w-[96px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom dark:border-gray-800 ${m.closed ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400 dark:text-gray-600'}`}>
                    {data ? bk.month(m.month) : ''}
                    <span className="block text-[10px] font-normal">{data ? t(mode === 'actual' ? 'Actual · budget' : mode === 'budget' ? 'Budget' : 'Variance') : ''}</span>
                  </th>
                ))}
                {totals.map((c, i) => (
                  <th key={c.head} className={`${stickyHead} min-w-[110px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom text-gray-700 dark:border-gray-800 dark:text-gray-300 ${i === 0 ? 'border-l' : ''}`}>{t(c.head)}</th>
                ))}
              </tr>
            </thead>
            {loading && !data ? <SkeletonTable cols={cols} /> : data && (
              <tbody>
                {section(data.revenue)}
                {data.costs.flatMap(section)}
                {rowEl('EBITDA', data.ebitda, 'key', 'ebitda')}
                {section(data.below)}
                {rowEl(t('Net result'), data.net, 'key', 'net')}
              </tbody>
            )}
          </table>
        </ReportFrame>
      )}
      <p className="text-xs text-gray-500">
        {t('Year to date compares the closed months only ({months}). Variance: green is better for the club than the budget, red is worse.', {
          months: data?.closedMonths.length ? `${bk.month(data.closedMonths[0])} – ${bk.month(data.closedMonths[data.closedMonths.length - 1])}` : '—',
        })}
      </p>
    </div>
  );
};
