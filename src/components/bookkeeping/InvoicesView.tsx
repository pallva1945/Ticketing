import React, { useEffect, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronLeft, ChevronRight, FileText, Search, X } from 'lucide-react';
import type { FilterState, InvoiceRow, InvoicesResponse, InvoiceStatus } from './api';
import { formatAmount } from '../../utils/bookkeepingFormat';
import { LoadFailed, SkeletonCards, SkeletonRows, UpdatedStamp, useReadOnly } from './ReadOnlyBits';
import { InvoiceDrawer } from './InvoiceDrawer';
import type { Bk } from './useBk';

const STATUS_OPTIONS: { id: InvoiceStatus | undefined; label: string }[] = [
  { id: undefined, label: 'All' },
  { id: 'journal', label: 'In the journal' },
  { id: 'not_yet', label: 'Not in the journal yet' },
  { id: 'differs', label: 'Amount differs' },
];

export const InvoiceStatusChip: React.FC<{ bk: Bk; status: InvoiceStatus }> = ({ bk, status }) => {
  const tone = status === 'journal' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
    : status === 'differs' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
      : status === 'not_yet' ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300'
        : 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300';
  const label = status === 'journal' ? 'In the journal' : status === 'differs' ? 'Amount differs' : status === 'not_yet' ? 'Not in the journal yet' : 'Unknown';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>{bk.t(label)}</span>;
};

/** Read-only supplier invoices (`finance.inv_documents`), filters mirrored in the hash. */
export const InvoicesView: React.FC<{ bk: Bk; filters: FilterState; onFilters: (next: FilterState) => void }> = ({ bk, filters, onFilters }) => {
  const { t } = bk;
  const [text, setText] = useState(filters.q ?? '');
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => { setText(filters.q ?? ''); }, [filters.q]);
  useEffect(() => {
    const next = text.trim();
    if (next === (filters.q ?? '')) return;
    const timer = setTimeout(() => onFilters({ ...filters, q: next || undefined, page: undefined }), 300);
    return () => clearTimeout(timer);
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps

  const params = new URLSearchParams();
  if (filters.bookedMonth) params.set('month', filters.bookedMonth);
  if (filters.status) params.set('status', filters.status);
  if (filters.q) params.set('q', filters.q);
  if (filters.sort) params.set('sort', filters.sort);
  if (filters.page) params.set('page', filters.page);
  const { data, loading, failed, retry, refresh } = useReadOnly<InvoicesResponse>(`/invoices?${params.toString()}`);

  const sort = filters.sort ?? 'date_desc';
  const page = Number(filters.page ?? 1);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;
  const setPage = (p: number) => onFilters({ ...filters, page: p === 1 ? undefined : String(p) });
  const sortBy = (key: 'date' | 'supplier' | 'net') => {
    const [cur, dir] = sort.split('_');
    const next = cur === key ? `${key}_${dir === 'asc' ? 'desc' : 'asc'}` : `${key}_${key === 'supplier' ? 'asc' : 'desc'}`;
    onFilters({ ...filters, sort: next === 'date_desc' ? undefined : next, page: undefined });
  };
  const sortIcon = (key: string) => {
    const [cur, dir] = sort.split('_');
    if (cur !== key) return null;
    return dir === 'asc' ? <ArrowUp size={12} /> : <ArrowDown size={12} />;
  };
  const segBtn = (active: boolean) => `rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`;
  const firstLoad = loading && !data;
  const stale = loading && !!data;

  return (
    <div className="space-y-4 pb-10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-500">{t('Supplier invoices received and whether each one is already in the accountant’s journal. Read-only.')}</p>
        <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
      </div>

      {failed ? <LoadFailed message={t('Could not load the invoices.')} onRetry={retry} /> : <>
        <div className="flex gap-2 overflow-x-auto pb-1" role="group" aria-label={t('Months')}>
          {firstLoad ? <SkeletonCards /> : data?.months.map(m => {
            const active = filters.bookedMonth === m.month;
            return (
              <button key={m.month} onClick={() => onFilters({ ...filters, bookedMonth: active ? undefined : m.month, page: undefined })} aria-pressed={active}
                className={`min-w-[160px] flex-1 rounded-xl border p-3 text-left transition-colors duration-150 ${active ? 'border-gray-900 bg-white ring-1 ring-gray-900 dark:border-gray-100 dark:bg-gray-900 dark:ring-gray-100' : 'border-gray-200 bg-white hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:hover:border-gray-700'}`}>
                <span className="text-xs font-medium text-gray-500">{bk.month(m.month, true)}</span>
                <span className="mt-0.5 block text-base font-semibold tabular-nums">{formatAmount(m.net)}</span>
                <span className="mt-1 block text-[11px] tabular-nums text-gray-500">{bk.count(m.count, '1 invoice', '{n} invoices')}</span>
                <span className="mt-1 flex flex-wrap gap-x-2 text-[11px] tabular-nums">
                  <span className="text-emerald-700 dark:text-emerald-400">{t('{n} in the journal', { n: m.journal })}</span>
                  {m.notYet > 0 && <span className="text-amber-700 dark:text-amber-400">{t('{n} not yet', { n: m.notYet })}</span>}
                  {m.differs > 0 && <span className="text-red-700 dark:text-red-400">{t('{n} differ', { n: m.differs })}</span>}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <label className="relative">
            <span className="sr-only">{t('Search supplier or document number')}</span>
            <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
            <input value={text} onChange={e => setText(e.target.value)} placeholder={t('Supplier or document number')}
              className="h-9 w-72 rounded-lg border border-gray-200 bg-white pl-9 pr-8 text-sm outline-none transition-colors duration-150 focus:border-gray-400 dark:border-gray-800 dark:bg-gray-900 dark:focus:border-gray-600" />
            {text && <button onClick={() => setText('')} aria-label={t('Clear')} className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"><X size={14} /></button>}
          </label>
          <select value={filters.bookedMonth ?? ''} onChange={e => onFilters({ ...filters, bookedMonth: e.target.value || undefined, page: undefined })} aria-label={t('Month')}
            className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm dark:border-gray-800 dark:bg-gray-900">
            <option value="">{t('All months')}</option>
            {data?.months.map(m => <option key={m.month} value={m.month}>{bk.month(m.month, true)}</option>)}
          </select>
          <div className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group" aria-label={t('Status')}>
            {STATUS_OPTIONS.map(o => (
              <button key={o.label} onClick={() => onFilters({ ...filters, status: o.id, page: undefined })} aria-pressed={(filters.status ?? undefined) === o.id} className={segBtn((filters.status ?? undefined) === o.id)}>{t(o.label)}</button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
          <span className="tabular-nums text-gray-600 dark:text-gray-400">
            {data ? <><span className="font-semibold text-gray-900 dark:text-white">{bk.count(data.total, '1 invoice', '{n} invoices')}</span> · {t('Net')} <span className="font-medium text-gray-900 dark:text-gray-100">{formatAmount(data.net)}</span></>
              : <span className="inline-block h-4 w-40 animate-pulse rounded bg-gray-200 align-middle dark:bg-gray-800" />}
          </span>
          <Pager bk={bk} page={page} pages={pages} onPage={setPage} />
        </div>

        <div className={`overflow-x-auto rounded-xl border border-gray-200 bg-white transition-opacity duration-150 dark:border-gray-800 dark:bg-gray-950 ${stale ? 'opacity-60' : ''}`} aria-busy={loading}>
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-gray-200 text-left text-xs font-medium text-gray-500 dark:border-gray-800">
                <th className="px-3 py-2.5"><button onClick={() => sortBy('date')} className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-white">{t('Date')}{sortIcon('date')}</button></th>
                <th className="px-3 py-2.5"><button onClick={() => sortBy('supplier')} className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-white">{t('Supplier')}{sortIcon('supplier')}</button></th>
                <th className="px-3 py-2.5">{t('Document')}</th>
                <th className="px-3 py-2.5">{t('Status')}</th>
                <th className="px-3 py-2.5">{t('Journal month')}</th>
                <th className="px-3 py-2.5 text-right"><button onClick={() => sortBy('net')} className="inline-flex items-center gap-1 hover:text-gray-900 dark:hover:text-white">{t('Net')}{sortIcon('net')}</button></th>
              </tr>
            </thead>
            <tbody>
              {firstLoad ? <SkeletonRows cols={6} /> : data && data.rows.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-14 text-center">
                  <FileText size={22} className="mx-auto mb-2 text-gray-400" />
                  <p className="font-medium">{t('No invoices match these filters')}</p>
                  <p className="mt-1 text-sm text-gray-500">{t('Try removing a filter.')}</p>
                </td></tr>
              ) : data?.rows.map(row => <InvoiceTableRow key={row.docId} bk={bk} row={row} open={openId === row.docId} onOpen={() => setOpenId(row.docId)} />)}
            </tbody>
          </table>
        </div>
        <div className="flex justify-end"><Pager bk={bk} page={page} pages={pages} onPage={setPage} /></div>
      </>}

      <InvoiceDrawer bk={bk} docId={openId} onClose={() => setOpenId(null)} />
    </div>
  );
};

const InvoiceTableRow: React.FC<{ bk: Bk; row: InvoiceRow; open: boolean; onOpen: () => void }> = ({ bk, row, open, onOpen }) => (
  <tr onClick={onOpen} onKeyDown={e => { if (e.key === 'Enter') onOpen(); }} tabIndex={0}
    className={`cursor-pointer border-b border-gray-100 transition-colors duration-150 last:border-0 hover:bg-gray-50 focus:bg-gray-50 focus:outline-none dark:border-gray-800/70 dark:hover:bg-gray-900 dark:focus:bg-gray-900 ${open ? 'bg-gray-50 dark:bg-gray-900' : ''}`}>
    <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-gray-600 dark:text-gray-400">{row.docDate ?? '—'}</td>
    <td className="max-w-[320px] truncate px-3 py-2.5 font-medium" title={row.supplierName ?? ''}>{row.supplierName ?? '—'}</td>
    <td className="whitespace-nowrap px-3 py-2.5 text-gray-600 dark:text-gray-400">
      {row.docNumber ?? '—'}
      {row.creditNote && <span className="ml-1.5 rounded bg-gray-100 px-1.5 py-0.5 text-[10px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">{bk.t('Credit note')}</span>}
    </td>
    <td className="px-3 py-2.5"><InvoiceStatusChip bk={bk} status={row.status} /></td>
    <td className="whitespace-nowrap px-3 py-2.5 text-gray-600 dark:text-gray-400">{row.journalMonth ? bk.month(row.journalMonth) : '—'}</td>
    <td className="whitespace-nowrap px-3 py-2.5 text-right font-medium tabular-nums">{formatAmount(row.net)}</td>
  </tr>
);

const Pager: React.FC<{ bk: Bk; page: number; pages: number; onPage: (p: number) => void }> = ({ bk, page, pages, onPage }) => (
  <div className="inline-flex items-center gap-1 text-sm tabular-nums text-gray-600 dark:text-gray-400">
    <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={bk.t('Previous page')} className="rounded-lg p-1.5 transition-colors duration-150 hover:bg-gray-200/70 disabled:opacity-30 dark:hover:bg-gray-800"><ChevronLeft size={16} /></button>
    <span className="px-1">{bk.t('Page {a} of {b}', { a: page.toLocaleString('it-IT'), b: pages.toLocaleString('it-IT') })}</span>
    <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={bk.t('Next page')} className="rounded-lg p-1.5 transition-colors duration-150 hover:bg-gray-200/70 disabled:opacity-30 dark:hover:bg-gray-800"><ChevronRight size={16} /></button>
  </div>
);
