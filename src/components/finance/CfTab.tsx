import React from 'react';
import type { CfBlock, CfResponse } from './financeApi';
import { type FinanceReport, CsvButton, downloadCsv, money, MutedNote, ReportFrame, SkeletonTable, stickyCol, stickyCorner, stickyHead } from './FinanceBits';
import { LoadFailed, UpdatedStamp } from '../bookkeeping/ReadOnlyBits';
import type { Bk } from '../bookkeeping/useBk';

/** Indirect-method cash flow, one column per closed month plus Year to date. Cash in positive. */
export const CfTab: React.FC<{ bk: Bk; report: FinanceReport<CfResponse> }> = ({ bk, report }) => {
  const { t } = bk;
  const { data, loading, failed, retry, refresh } = report;
  const months = data?.months ?? [];
  const cols = 1 + (months.length || 5) + 1;

  const exportCsv = () => {
    if (!data) return;
    const rows: unknown[][] = [['Line', ...data.months, 'Year to date']];
    for (const b of data.blocks) {
      for (const l of b.lines) rows.push([l.line, ...l.values, l.ytd]);
      rows.push([t('Net cash from {block}', { block: t(b.block).toLowerCase() }), ...b.subtotal, b.ytd]);
    }
    for (const b of [data.reconcile, data.net]) if (b) for (const l of b.lines) rows.push([l.line, ...l.values, l.ytd]);
    downloadCsv('cash-flow.csv', rows);
  };

  const numCells = (values: number[], ytd: number) => (
    <>
      {values.map((v, i) => <td key={i} className="whitespace-nowrap px-3 py-2 text-right">{money(v)}</td>)}
      <td className="whitespace-nowrap border-l border-gray-200 px-3 py-2 text-right dark:border-gray-800">{money(ytd)}</td>
    </>
  );
  const head = (title: string, key: string) => (
    <tr key={key} className="bg-white dark:bg-gray-950">
      <th scope="rowgroup" className={`${stickyCol} px-3 pb-1 pt-4 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500`}>{title}</th>
      <td colSpan={cols - 1} />
    </tr>
  );
  const lines = (b: CfBlock) => b.lines.map(l => (
    <tr key={`${b.block}-${l.line}`} className="border-b border-gray-100 bg-white dark:border-gray-800/60 dark:bg-gray-950">
      <th scope="row" className={`${stickyCol} whitespace-nowrap px-3 py-2 pl-6 text-left font-normal`}>{l.line}</th>
      {numCells(l.values, l.ytd)}
    </tr>
  ));
  const block = (b: CfBlock) => [
    head(t(b.block), `h-${b.block}`),
    ...lines(b),
    <tr key={`t-${b.block}`} className="border-y border-gray-200 bg-white font-semibold dark:border-gray-700 dark:bg-gray-950">
      <th scope="row" className={`${stickyCol} whitespace-nowrap px-3 py-2 text-left`}>{t('Net cash from {block}', { block: t(b.block).toLowerCase() })}</th>
      {numCells(b.subtotal, b.ytd)}
    </tr>,
  ];

  return (
    <div className="space-y-3 pb-10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MutedNote>{t('Cash flow budget not loaded yet')}</MutedNote>
        <div className="flex items-center gap-3">
          <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
          <CsvButton bk={bk} onClick={exportCsv} disabled={!data} />
        </div>
      </div>
      {failed ? <LoadFailed message={t('Could not load the cash flow.')} onRetry={retry} /> : (
        <ReportFrame stale={loading && !!data} busy={loading}>
          <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
            <thead>
              <tr className="text-xs font-medium text-gray-700 dark:text-gray-300">
                <th className={`${stickyCorner} min-w-[300px] border-b border-gray-200 px-3 py-2 text-left dark:border-gray-800`} />
                {(data ? months : Array.from({ length: 5 }, (_, i) => String(i))).map(m => (
                  <th key={m} className={`${stickyHead} min-w-[100px] whitespace-nowrap border-b border-gray-200 px-3 py-2 text-right dark:border-gray-800`}>{data ? bk.month(m) : ''}</th>
                ))}
                <th className={`${stickyHead} min-w-[110px] whitespace-nowrap border-b border-l border-gray-200 px-3 py-2 text-right dark:border-gray-800`}>{t('Year to date')}</th>
              </tr>
            </thead>
            {loading && !data ? <SkeletonTable cols={cols} /> : data && (
              <tbody>
                {data.blocks.flatMap(block)}
                {data.reconcile && [head(t(data.reconcile.block), 'h-reconcile'), ...lines(data.reconcile)]}
                {data.net && data.net.lines.map(l => (
                  <tr key={`net-${l.line}`} className="border-y border-gray-300 bg-gray-50 font-bold dark:border-gray-600 dark:bg-gray-900">
                    <th scope="row" className={`${stickyCol} whitespace-nowrap bg-gray-50 px-3 py-2.5 text-left dark:bg-gray-900`}>{data.net!.lines.length === 1 ? t('Net change in cash') : l.line}</th>
                    {numCells(l.values, l.ytd)}
                  </tr>
                ))}
              </tbody>
            )}
          </table>
        </ReportFrame>
      )}
    </div>
  );
};
