import React, { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowDown, ArrowUp, Download, ExternalLink, Search, X } from 'lucide-react';
import { financeFetch } from './financeApi';
import { LoadFailed } from '../bookkeeping/ReadOnlyBits';
import { useBookkeepingAccess } from '../bookkeeping/useBookkeepingAccess';
import type { Bk } from '../bookkeeping/useBk';
import { plLineLabel } from '../../utils/plLabels';
import {
  detailCsv, detailQuery, euro2, filterRows, groupRows, isMulti, sortRows,
  type Grouping, type PlDetailResponse, type PlDetailRow, type PlDetailTarget, type SortKey,
} from './plDetail';

const PAGE = 100;
const STICKY_AMOUNT = 'sticky right-0 bg-white dark:bg-gray-950 shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.15)]';

/** Header figures of the clicked cell, taken from the P&L the reader is looking at. */
export interface CellFigures { title: string; actual: number; budget: number | null; showVariance: boolean; }

/**
 * Right-hand drawer listing the ledger entries behind one P&L cell (always the Actual).
 * Read-only. Opened from the P&L table or a shared `#finance?detail=…` link.
 */
export const PlDetailDrawer: React.FC<{ bk: Bk; target: PlDetailTarget; cell: CellFigures | null; onClose: () => void }> = ({ bk, target, cell, onClose }) => {
  const { t } = bk;
  const multi = isMulti(target);
  const [data, setData] = useState<PlDetailResponse | null>(null);
  const [failed, setFailed] = useState(false);
  const [token, setToken] = useState(0);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' }>({ key: 'amount', dir: 'desc' });
  const [grouping, setGrouping] = useState<Grouping>(target.month === 'ytd' ? 'month' : multi ? 'line' : 'flat');
  const [page, setPage] = useState(0);
  const canBookkeeping = useBookkeepingAccess() === 'allowed';
  const closeRef = useRef<HTMLButtonElement>(null);

  const path = detailQuery(target);
  useEffect(() => {
    let cancelled = false;
    setData(null); setFailed(false);
    financeFetch<PlDetailResponse>(path)
      .then(d => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) setFailed(true); });
    return () => { cancelled = true; };
  }, [path, token]);
  useEffect(() => { setPage(0); }, [query, sort, grouping, path]);
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const filtered = useMemo(() => sortRows(filterRows(data?.rows ?? [], query), sort.key, sort.dir), [data, query, sort]);
  // Grouped views keep the sort inside each group, so a page simply walks the groups in order.
  const groups = useMemo(() => groupRows(filtered, multi ? grouping : 'flat'), [filtered, grouping, multi]);
  const ordered = useMemo(() => groups.flatMap(g => g.rows), [groups]);
  const pages = Math.max(1, Math.ceil(ordered.length / PAGE));
  const visible = ordered.slice(page * PAGE, page * PAGE + PAGE);
  const groupOf = useMemo(() => {
    const m = new Map<PlDetailRow, (typeof groups)[number]>();
    groups.forEach(g => g.rows.forEach(r => m.set(r, g)));
    return m;
  }, [groups]);

  // Title before the P&L has loaded (shared link): never show the internal tokens.
  const fallbackTitle = target.line === '__all_revenue__' ? t('Total revenue') : target.line === '__ebitda__' ? 'EBITDA'
    : target.line === '__all__' ? t('Net result') : target.line === '__section__' ? (target.section ?? '') : plLineLabel(target.line);
  const longMonth = (m: string) => `${bk.month(m, true)} ${m.slice(0, 4)}`;
  const monthText = target.month === 'ytd' ? t('Year to date') : longMonth(target.month);
  const dateText = (r: PlDetailRow) => {
    if (!r.bookedDate) return bk.month(r.period.slice(0, 7));
    const [y, m, d] = r.bookedDate.split('-');
    return `${Number(d)} ${bk.month(`${y}-${m}`).split(' ')[0]} ${y.slice(2)}`;
  };
  const mismatch = data && cell ? Math.abs(data.total - cell.actual) > 1 : false;
  const download = () => {
    if (!data) return;
    const blob = new Blob(['\ufeff' + detailCsv(data.rows, plLineLabel)], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `PL_${(cell?.title ?? fallbackTitle).replace(/[^\w-]+/g, '_')}_${target.month}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const cols = 7 + (multi ? 2 : 0);
  const th = (key: SortKey, label: string, right = false, extra = '') => {
    const active = sort.key === key;
    return (
      <th key={key} scope="col" aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
        className={`sticky top-0 ${right ? 'right-0 z-20' : 'z-10'} ${extra} whitespace-nowrap border-b border-gray-200 bg-gray-50 px-2 py-2 text-xs font-medium text-gray-500 dark:border-gray-800 dark:bg-gray-900 ${right ? 'text-right' : 'text-left'}`}>
        <button onClick={() => setSort(s => ({ key, dir: s.key === key && s.dir === 'desc' ? 'asc' : 'desc' }))}
          className={`inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-white ${active ? 'text-gray-900 dark:text-white' : ''}`}>
          {t(label)}{active && (sort.dir === 'asc' ? <ArrowUp size={11} /> : <ArrowDown size={11} />)}
        </button>
      </th>
    );
  };
  const seg = (active: boolean) => `rounded-md px-2.5 py-1 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`;

  return (
    <>
      <div onClick={onClose} className="fixed inset-0 z-40 bg-gray-950/30" aria-hidden />
      <aside role="dialog" aria-modal="true" aria-label={t('Ledger entries')}
        className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-gray-200 bg-white text-gray-900 shadow-2xl sm:max-w-[720px] dark:border-gray-800 dark:bg-gray-950 dark:text-gray-100">
        <header className="border-b border-gray-200 px-5 pb-4 pt-5 dark:border-gray-800">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-base font-semibold">{cell?.title ?? fallbackTitle} · {monthText}</h2>
              {cell && <p className="mt-1 text-2xl font-semibold tabular-nums">{euro2(cell.actual)}</p>}
              {cell?.showVariance && (
                <p className="mt-1 text-xs tabular-nums text-gray-500">
                  {t('Actual')} {euro2(cell.actual)} · {t('Budget')} {cell.budget === null ? '—' : euro2(cell.budget)} · {t('Variance')}{' '}
                  <span className={cell.actual - (cell.budget ?? 0) >= 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400'}>{euro2(cell.actual - (cell.budget ?? 0))}</span>
                  <span className="block">{t('The list shows the entries behind the Actual.')}</span>
                </p>
              )}
              {data && (
                <p className="mt-1 text-xs text-gray-500">
                  {bk.count(data.count, '{n} entry', '{n} entries')} · {t('Entries add up to {amount}', { amount: euro2(data.total) })}
                </p>
              )}
              {mismatch && (
                <p role="status" className="mt-2 inline-flex items-center gap-1.5 rounded-md bg-amber-50 px-2 py-1 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                  <AlertTriangle size={12} />{t('The entries differ from the cell by {amount}.', { amount: euro2((data?.total ?? 0) - (cell?.actual ?? 0)) })}
                </p>
              )}
              {data?.truncated && <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">{t('Showing the largest {n} entries; totals cover all of them.', { n: data.rows.length })}</p>}
            </div>
            <button ref={closeRef} onClick={onClose} aria-label={t('Close')} className="rounded-lg p-2 text-gray-500 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white"><X size={18} /></button>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <label className="relative min-w-[200px] flex-1">
              <span className="sr-only">{t('Search entries')}</span>
              <Search size={14} className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
              <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('Search description, document, account')}
                className="w-full rounded-lg border border-gray-200 bg-white py-1.5 pl-8 pr-2 text-sm outline-none focus:border-blue-500 dark:border-gray-800 dark:bg-gray-900" />
            </label>
            {multi && (
              <div className="inline-flex rounded-lg border border-gray-200 p-0.5 text-xs dark:border-gray-800" role="group" aria-label={t('Group entries')}>
                {(['month', 'line', 'flat'] as const).map(g => (
                  <button key={g} onClick={() => setGrouping(g)} aria-pressed={grouping === g} className={seg(grouping === g)}>{t(g === 'month' ? 'By month' : g === 'line' ? 'By line' : 'Flat')}</button>
                ))}
              </div>
            )}
            <button onClick={download} disabled={!data}
              className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 px-2.5 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-800 dark:text-gray-300 dark:hover:bg-gray-800">
              <Download size={13} />{t('Download CSV')}
            </button>
          </div>
        </header>

        <div className="min-h-0 flex-1 overflow-auto">
          {failed ? <div className="p-5"><LoadFailed message={t('Could not load the entries.')} onRetry={() => setToken(x => x + 1)} /></div> : (
            <table className="w-full border-separate border-spacing-0 text-sm tabular-nums">
              <thead>
                <tr>
                  {th('date', 'Date')}
                  {multi && th('month', 'Month')}
                  {multi && th('line', 'Line')}
                  {th('description', 'Description', false, 'min-w-[220px]')}
                  {th('type', 'Type')}
                  {th('company', 'Company')}
                  {th('unit', 'Unit')}
                  {th('rule', 'Rule')}
                  {th('amount', 'Amount', true)}
                </tr>
              </thead>
              <tbody>
                {!data ? Array.from({ length: 10 }, (_, i) => (
                  <tr key={i}>{Array.from({ length: cols }, (_, j) => <td key={j} className="border-b border-gray-100 px-2 py-3 dark:border-gray-800/60"><span className="block h-3.5 animate-pulse rounded bg-gray-200 dark:bg-gray-800" /></td>)}</tr>
                )) : !visible.length ? (
                  <tr><td colSpan={cols} className="px-5 py-10 text-center text-sm text-gray-500">{data.rows.length ? t('No entries match the search.') : t('No entries for this cell')}</td></tr>
                ) : visible.flatMap((r, i) => {
                  const g = groupOf.get(r);
                  const head = multi && grouping !== 'flat' && g && (i === 0 || groupOf.get(visible[i - 1]) !== g) ? (
                    <tr key={`g-${g.key}-${i}`} className="bg-gray-50 dark:bg-gray-900/60">
                      <th colSpan={cols - 1} scope="rowgroup" className="border-b border-gray-200 px-2 py-1.5 text-left text-xs font-semibold dark:border-gray-800">
                        {grouping === 'month' ? longMonth(g.key) : plLineLabel(g.key)} <span className="font-normal text-gray-500">· {bk.count(g.count, '{n} entry', '{n} entries')}</span>
                      </th>
                      <td className="sticky right-0 whitespace-nowrap border-b border-gray-200 bg-gray-50 px-2 py-1.5 text-right text-xs font-semibold dark:border-gray-800 dark:bg-gray-900">{euro2(g.total)}</td>
                    </tr>
                  ) : null;
                  const row = (
                    <tr key={`${page}-${i}`} className="align-top">
                      <td className="whitespace-nowrap border-b border-gray-100 px-2 py-2 text-xs text-gray-600 dark:border-gray-800/60 dark:text-gray-400">{dateText(r)}</td>
                      {multi && <td className="whitespace-nowrap border-b border-gray-100 px-2 py-2 text-xs text-gray-600 dark:border-gray-800/60 dark:text-gray-400">{bk.month(r.period.slice(0, 7))}</td>}
                      {multi && <td className="min-w-[90px] border-b border-gray-100 px-2 py-2 text-xs dark:border-gray-800/60">{plLineLabel(r.reportLine)}</td>}
                      <td className="border-b border-gray-100 px-2 py-2 dark:border-gray-800/60">
                        <div className="break-words">{r.description || '—'}</div>
                        {(r.sourceText || r.documentRef) && (
                          <div className="mt-0.5 break-words text-[11px] text-gray-500">{[r.sourceText, r.documentRef].filter(Boolean).join(' · ')}</div>
                        )}
                        {canBookkeeping && r.movementKey && (
                          <a href={`#bookkeeping?movement=${encodeURIComponent(r.movementKey)}`} className="mt-0.5 inline-flex items-center gap-1 text-[11px] text-blue-600 hover:underline dark:text-blue-400">
                            <ExternalLink size={10} />{t('Open in Bookkeeping')}
                          </a>
                        )}
                      </td>
                      <td className="border-b border-gray-100 px-2 py-2 text-xs dark:border-gray-800/60">{bk.v('entryType', r.entryType) || '—'}</td>
                      <td className="border-b border-gray-100 px-2 py-2 text-xs dark:border-gray-800/60">{r.company || '—'}</td>
                      <td className="border-b border-gray-100 px-2 py-2 text-xs dark:border-gray-800/60">{bk.v('businessUnit', r.businessUnit) || '—'}</td>
                      <td className="max-w-[140px] border-b border-gray-100 px-2 py-2 text-xs text-gray-600 dark:border-gray-800/60 dark:text-gray-400" title={r.ruleSource ?? undefined}>{bk.v('rule', r.accrualRule) || '—'}</td>
                      <td className={`${STICKY_AMOUNT} whitespace-nowrap border-b border-gray-100 px-2 py-2 text-right dark:border-gray-800/60`}>{euro2(r.amount)}</td>
                    </tr>
                  );
                  return head ? [head, row] : [row];
                })}
              </tbody>
            </table>
          )}
        </div>

        {data && pages > 1 && (
          <footer className="flex items-center justify-between border-t border-gray-200 px-5 py-2 text-xs text-gray-500 dark:border-gray-800">
            <span>{t('{from}–{to} of {n}', { from: page * PAGE + 1, to: Math.min(ordered.length, (page + 1) * PAGE), n: ordered.length })}</span>
            <div className="flex gap-2">
              <button onClick={() => setPage(p => Math.max(0, p - 1))} disabled={page === 0} className="rounded-md border border-gray-200 px-2 py-1 disabled:opacity-40 dark:border-gray-800">{t('Previous')}</button>
              <button onClick={() => setPage(p => Math.min(pages - 1, p + 1))} disabled={page >= pages - 1} className="rounded-md border border-gray-200 px-2 py-1 disabled:opacity-40 dark:border-gray-800">{t('Next')}</button>
            </div>
          </footer>
        )}
      </aside>
    </>
  );
};
