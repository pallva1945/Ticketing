import React from 'react';
import { AlertTriangle } from 'lucide-react';
import type { BsResponse, BsSide } from './financeApi';
import { type FinanceReport, CsvButton, dayLabel, downloadCsv, money, MutedNote, ReportFrame, SkeletonTable, stickyCol, stickyCorner, stickyHead } from './FinanceBits';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import type { Bk } from '../bookkeeping/useBk';

/** Traditional balance sheet: opening (30 June) and each closed month end, plus change vs opening. */
export const BsTab: React.FC<{ bk: Bk; report: FinanceReport<BsResponse> }> = ({ bk, report }) => {
  const { t } = bk;
  const { data, loading, failed, retry, refresh } = report;
  const columns = data?.columns ?? [];
  const cols = 1 + (columns.length || 6) + 1;

  const exportCsv = () => {
    if (!data) return;
    const rows: unknown[][] = [['Line', ...data.columns.map(c => c.date), 'Change vs opening']];
    for (const side of data.sides) {
      for (const b of side.blocks) {
        for (const l of b.lines) rows.push([l.line, ...l.values, l.change]);
        rows.push([`${t('Total')} ${b.block}`, ...b.subtotal, b.change]);
      }
      rows.push([t(side.title), ...side.total, side.change]);
    }
    downloadCsv('balance-sheet.csv', rows);
  };

  const numCells = (values: (number | null)[], change: number, cls = '') => (
    <>
      {values.map((v, i) => <td key={i} className={`whitespace-nowrap px-3 py-2 text-right ${cls}`}>{money(v)}</td>)}
      <td className={`whitespace-nowrap border-l border-gray-200 px-3 py-2 text-right dark:border-gray-800 ${cls}`}>{money(change)}</td>
    </>
  );
  const side = (s: BsSide) => [
    <tr key={`h-${s.id}`} className="bg-white dark:bg-gray-950">
      <th scope="rowgroup" className={`${stickyCol} px-3 pb-1 pt-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-700 dark:text-gray-300`}>{t(s.id === 'assets' ? 'Assets' : 'Equity and liabilities')}</th>
      <td colSpan={cols - 1} />
    </tr>,
    ...s.blocks.flatMap(b => [
      <tr key={`b-${s.id}-${b.block}`} className="bg-white dark:bg-gray-950">
        <th scope="rowgroup" className={`${stickyCol} px-3 pb-1 pt-3 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500`}>{t(b.block)}</th>
        <td colSpan={cols - 1} />
      </tr>,
      ...b.lines.map(l => (
        <tr key={`${s.id}-${b.block}-${l.line}`} className="border-b border-gray-100 bg-white dark:border-gray-800/60 dark:bg-gray-950">
          <th scope="row" className={`${stickyCol} whitespace-nowrap px-3 py-2 pl-6 text-left font-normal`}>{l.line}</th>
          {numCells(l.values, l.change)}
        </tr>
      )),
      <tr key={`t-${s.id}-${b.block}`} className="border-y border-gray-200 bg-white font-semibold dark:border-gray-700 dark:bg-gray-950">
        <th scope="row" className={`${stickyCol} whitespace-nowrap px-3 py-2 text-left`}>{t('Total {block}', { block: t(b.block).toLowerCase() })}</th>
        {numCells(b.subtotal, b.change)}
      </tr>,
    ]),
    <tr key={`T-${s.id}`} className="border-y border-gray-300 bg-gray-50 font-bold dark:border-gray-600 dark:bg-gray-900">
      <th scope="row" className={`${stickyCol} whitespace-nowrap bg-gray-50 px-3 py-2.5 text-left dark:bg-gray-900`}>{t(s.title)}</th>
      {numCells(s.total, s.change)}
    </tr>,
  ];

  return (
    <div className="space-y-3 pb-10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MutedNote>{t('Balance sheet budget not loaded yet')}</MutedNote>
        <div className="flex items-center gap-3">
          <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
          <CsvButton bk={bk} onClick={exportCsv} disabled={!data} />
        </div>
      </div>
      {failed ? <LoadFailed message={t('Could not load the balance sheet.')} onRetry={retry} /> : (
        <ReportFrame stale={loading && !!data} busy={loading}>
          <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
            <thead>
              <tr className="text-xs font-medium text-gray-700 dark:text-gray-300">
                <th className={`${stickyCorner} min-w-[260px] border-b border-gray-200 px-3 py-2 text-left dark:border-gray-800`} />
                {(data ? columns : Array.from({ length: 6 }, (_, i) => ({ monthEnd: String(i), date: '', opening: false }))).map((c, i) => {
                  const off = data && Math.abs(data.difference[i]) > 1;
                  return (
                    <th key={c.monthEnd} className={`${stickyHead} min-w-[110px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right align-bottom dark:border-gray-800`}>
                      {c.opening && <span className="block text-[10px] font-normal text-gray-500">{t('Opening')}</span>}
                      {c.date ? dayLabel(bk, c.date) : ''}
                      {off && (
                        <span title={t('Assets and equity + liabilities differ by {amount}', { amount: money(data.difference[i]) })}
                          className="mt-1 flex items-center justify-end gap-1 text-[10px] font-medium text-amber-700 dark:text-amber-400">
                          <AlertTriangle size={11} />{t('Does not balance')}
                        </span>
                      )}
                    </th>
                  );
                })}
                <th className={`${stickyHead} min-w-[120px] whitespace-nowrap border-b border-l border-gray-200 px-3 py-2 text-right align-bottom dark:border-gray-800`}>{t('Change vs opening')}</th>
              </tr>
            </thead>
            {loading && !data ? <SkeletonTable cols={cols} /> : data && (
              <tbody>{data.sides.flatMap(side)}</tbody>
            )}
          </table>
        </ReportFrame>
      )}
    </div>
  );
};
