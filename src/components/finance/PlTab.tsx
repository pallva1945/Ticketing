import React, { useState } from 'react';
import type { PlResponse, PlRow, PlSection } from './financeApi';
import { type FinanceReport, CsvButton, downloadCsv, goodBad, money, pct, ReportFrame, SkeletonTable, stickyCol, stickyCorner, stickyHead } from './FinanceBits';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import type { Bk } from '../bookkeeping/useBk';

type Mode = 'actual' | 'budget' | 'variance';
type Kind = 'line' | 'subtotal' | 'key';

/**
 * Traditional income statement, July–June. Closed months show actuals; later months
 * show the budget only, greyed. Year to date compares closed months only.
 * Amounts: revenue positive, cost negative, so Variance = Actual − Budget is good when positive.
 */
export const PlTab: React.FC<{ bk: Bk; report: FinanceReport<PlResponse> }> = ({ bk, report }) => {
  const { t } = bk;
  const { data, loading, failed, retry, refresh } = report;
  const [mode, setMode] = useState<Mode>('actual');
  const months = data?.months ?? [];
  const cols = 1 + (months.length || 12) + 4;
  const seg = (active: boolean) => `rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`;

  const exportCsv = () => {
    if (!data) return;
    const head = ['Line', ...data.months.flatMap(m => [`${m.month} Actual`, `${m.month} Budget`]), 'YTD Actual', 'YTD Budget', 'YTD Variance', 'YTD Variance %'];
    const row = (label: string, r: PlRow) => [label, ...data.months.flatMap((_, i) => [r.actual[i], r.budget[i]]), r.ytd.actual, r.ytd.budget, r.ytd.variance,
      r.ytd.variancePct === null ? '' : (r.ytd.variancePct * 100).toFixed(1)];
    const section = (s: PlSection) => [...s.lines.map(l => row(l.label, l)), row(t(s.subtotal.label), s.subtotal)];
    downloadCsv(`pl-${data.fiscalYear.replace('/', '-')}.csv`, [
      head, ...section(data.revenue), ...data.costs.flatMap(section), row('EBITDA', data.ebitda), ...section(data.below), row(t('Net result'), data.net),
    ]);
  };

  const cell = (r: PlRow, i: number, kind: Kind) => {
    const closed = months[i]?.closed;
    const a = r.actual[i]; const b = r.budget[i];
    if (mode === 'budget') return <span className={closed ? '' : 'text-gray-400 dark:text-gray-500'}>{money(b)}</span>;
    if (mode === 'variance') {
      if (!closed) return <span className="text-gray-300 dark:text-gray-600">—</span>;
      const v = (a ?? 0) - (b ?? 0);
      return <span className={b === null && Math.round(a ?? 0) === 0 ? 'text-gray-400' : goodBad(v)}>{b === null && Math.round(a ?? 0) === 0 ? '—' : money(v)}</span>;
    }
    if (!closed) return <span className="text-gray-400 dark:text-gray-500">{money(b)}</span>;
    return (
      <>
        <span className={kind === 'line' ? '' : 'font-semibold'}>{money(a)}</span>
        <span className="block text-[10px] font-normal leading-tight text-gray-400 dark:text-gray-500">{money(b)}</span>
      </>
    );
  };

  const rowEl = (label: string, r: PlRow, kind: Kind, key: string) => {
    const strong = kind !== 'line';
    const bg = kind === 'key' ? 'bg-gray-50 dark:bg-gray-900' : 'bg-white dark:bg-gray-950';
    return (
      <tr key={key} className={`${kind === 'line' ? 'border-b border-gray-100 dark:border-gray-800/60' : 'border-y border-gray-200 dark:border-gray-700'} ${bg} ${strong ? 'font-semibold' : ''}`}>
        <th scope="row" className={`${stickyCol} ${bg} whitespace-nowrap px-3 py-2 text-left ${kind === 'line' ? 'pl-6 font-normal' : ''}`}>{label}</th>
        {months.map((m, i) => (
          <td key={m.month} className={`whitespace-nowrap px-3 py-2 text-right ${m.closed ? '' : 'bg-gray-50/60 dark:bg-gray-900/30'}`}>{cell(r, i, kind)}</td>
        ))}
        <td className="whitespace-nowrap border-l border-gray-200 px-3 py-2 text-right dark:border-gray-800">{money(r.ytd.actual)}</td>
        <td className="whitespace-nowrap px-3 py-2 text-right text-gray-600 dark:text-gray-400">{money(r.ytd.budget)}</td>
        <td className={`whitespace-nowrap px-3 py-2 text-right ${goodBad(r.ytd.variance)}`}>{money(r.ytd.variance)}</td>
        <td className={`whitespace-nowrap px-3 py-2 text-right ${goodBad(r.ytd.variance)}`}>{pct(r.ytd.variancePct)}</td>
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
        <div className="flex items-center gap-3">
          <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
          <CsvButton bk={bk} onClick={exportCsv} disabled={!data} />
        </div>
      </div>

      {failed ? <LoadFailed message={t('Could not load the P&L.')} onRetry={retry} /> : (
        <ReportFrame stale={loading && !!data} busy={loading}>
          <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
            <thead>
              <tr className="text-xs font-medium text-gray-500">
                <th className={`${stickyCorner} min-w-[220px] border-b border-gray-200 px-3 py-2 text-left align-bottom dark:border-gray-800`}>{data ? t('Season {season}', { season: data.fiscalYear }) : ''}</th>
                {(data ? months : Array.from({ length: 12 }, (_, i) => ({ month: String(i), closed: true }))).map(m => (
                  <th key={m.month} className={`${stickyHead} min-w-[96px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom dark:border-gray-800 ${m.closed ? 'text-gray-700 dark:text-gray-300' : 'text-gray-400 dark:text-gray-600'}`}>
                    {data ? bk.month(m.month) : ''}
                    <span className="block text-[10px] font-normal">{data ? (m.closed ? (mode === 'actual' ? t('Actual · budget') : t(mode === 'budget' ? 'Budget' : 'Variance')) : t('Budget only')) : ''}</span>
                  </th>
                ))}
                {['Actual', 'Budget', 'Variance', 'Variance %'].map((h, i) => (
                  <th key={h} className={`${stickyHead} min-w-[100px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom text-gray-700 dark:border-gray-800 dark:text-gray-300 ${i === 0 ? 'border-l' : ''}`}>
                    <span className="block text-[10px] font-normal text-gray-500">{t('Year to date')}</span>{t(h)}
                  </th>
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
