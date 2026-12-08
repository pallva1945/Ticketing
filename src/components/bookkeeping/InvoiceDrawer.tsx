import React, { useEffect } from 'react';
import { X } from 'lucide-react';
import type { InvoiceDetailResponse, ProposedRow } from './api';
import { formatAmount } from '../../utils/bookkeepingFormat';
import { LoadFailed, Skeleton, useReadOnly } from './ReadOnlyBits';
import { InvoiceStatusChip } from './InvoicesView';
import type { Bk } from './useBk';

const ProposedStatusChip: React.FC<{ bk: Bk; status: string | null }> = ({ bk, status }) => {
  const tone = status === 'confirmed' ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'
    : status === 'question' ? 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300'
      : 'bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300';
  const label = status === 'confirmed' ? 'Confirmed' : status === 'question' ? 'Question' : 'Proposed';
  return <span className={`inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-medium ${tone}`}>{bk.t(label)}</span>;
};

/** Read-only invoice drawer, same frame as the movement drawer. */
export const InvoiceDrawer: React.FC<{ bk: Bk; docId: string | null; onClose: () => void }> = ({ bk, docId, onClose }) => {
  const open = !!docId;
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  return (
    <>
      <div onClick={onClose} className={`fixed inset-0 z-40 bg-gray-950/30 transition-opacity duration-150 ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`} aria-hidden />
      <aside role="dialog" aria-modal="true" aria-label={bk.t('Invoice details')}
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[620px] flex-col border-l border-gray-200 bg-white shadow-2xl transition-transform duration-150 ease-out dark:border-gray-800 dark:bg-gray-950 ${open ? 'translate-x-0' : 'translate-x-full'}`}>
        {docId && <InvoiceDetail bk={bk} docId={docId} onClose={onClose} />}
      </aside>
    </>
  );
};

const InvoiceDetail: React.FC<{ bk: Bk; docId: string; onClose: () => void }> = ({ bk, docId, onClose }) => {
  const { t } = bk;
  const { data, loading, failed, retry } = useReadOnly<InvoiceDetailResponse>(`/invoice?id=${encodeURIComponent(docId)}`);
  const inv = data?.invoice.docId === docId ? data.invoice : null;
  const field = (label: string, value: React.ReactNode) => (
    <div><dt className="text-xs text-gray-500">{label}</dt><dd className="mt-0.5 break-words text-sm">{value ?? '—'}</dd></div>
  );
  const proposed = data?.invoice.docId === docId ? data.proposed : [];
  const bases = [...new Set(proposed.map(p => p.basis).filter((b): b is string => !!b))];
  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 border-b border-gray-200 px-6 py-4 dark:border-gray-800">
        <div className="min-w-0">
          {inv ? <>
            <p className="text-xs text-gray-500">{t('Supplier invoice')}{inv.creditNote ? ` · ${t('Credit note')}` : ''}</p>
            <h2 className="mt-0.5 truncate text-lg font-semibold" title={inv.supplierName ?? ''}>{inv.supplierName ?? '—'}</h2>
            <p className="mt-0.5 text-sm tabular-nums text-gray-500">{inv.docNumber ?? '—'} · {inv.docDate ?? '—'}</p>
          </> : <><Skeleton className="h-3 w-24" /><Skeleton className="mt-2 h-5 w-56" /><Skeleton className="mt-2 h-3 w-40" /></>}
        </div>
        <button onClick={onClose} aria-label={t('Close')} className="rounded-lg p-2 text-gray-500 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white"><X size={18} /></button>
      </div>
      <div className="flex-1 space-y-6 overflow-y-auto px-6 py-5">
        {failed ? <LoadFailed message={t('Could not load this invoice.')} onRetry={retry} />
          : !inv ? (
            <div className="grid grid-cols-2 gap-4">{Array.from({ length: 10 }, (_, i) => <div key={i}><Skeleton className="h-3 w-20" /><Skeleton className="mt-1.5 h-4 w-32" /></div>)}</div>
          ) : <>
            <div className="flex flex-wrap items-center gap-3">
              <InvoiceStatusChip bk={bk} status={inv.status} />
              <span className="text-2xl font-semibold tabular-nums">{formatAmount(inv.net)}</span>
              <span className="text-sm tabular-nums text-gray-500">{t('Total incl. VAT')} {formatAmount(inv.total)}</span>
            </div>
            <dl className="grid grid-cols-2 gap-4">
              {field(t('Supplier VAT number'), inv.supplierVat)}
              {field(t('Document type'), inv.docType)}
              {field(t('Document number'), inv.docNumber)}
              {field(t('Document date'), inv.docDate)}
              {field(t('Competence'), inv.competenceStart || inv.competenceEnd ? `${inv.competenceStart ?? '…'} → ${inv.competenceEnd ?? '…'}` : null)}
              {field(t('Journal month'), inv.journalMonth ? bk.month(inv.journalMonth, true) : null)}
              {field(t('Registration no.'), inv.registrationNo)}
              {field(t('Batch'), inv.batch)}
              {field(t('Match status'), inv.matchStatus)}
              {field(t('Source file'), inv.sourceFile)}
            </dl>
            {proposed.length > 0 && <ProposedTreatment bk={bk} rows={proposed} bases={bases} />}
          </>}
        {loading && inv && <span className="sr-only">{t('Loading')}</span>}
      </div>
    </div>
  );
};

const ProposedTreatment: React.FC<{ bk: Bk; rows: ProposedRow[]; bases: string[] }> = ({ bk, rows, bases }) => {
  const { t } = bk;
  const total = rows.reduce((s, r) => s + r.amount, 0);
  return (
    <section>
      <h3 className="text-sm font-semibold">{t('Proposed treatment')}</h3>
      <p className="mt-0.5 text-xs text-gray-500">{t('How this invoice is expected to reach the management P&L until it is in the journal.')}</p>
      <div className="mt-3 overflow-hidden rounded-xl border border-gray-200 dark:border-gray-800">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-gray-200 bg-gray-50 text-left text-xs font-medium text-gray-500 dark:border-gray-800 dark:bg-gray-900">
              <th className="px-3 py-2">{t('Month')}</th><th className="px-3 py-2">{t('Report line')}</th><th className="px-3 py-2">{t('Rule')}</th>
              <th className="px-3 py-2">{t('Status')}</th><th className="px-3 py-2 text-right">{t('Amount')}</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i} className="border-b border-gray-100 last:border-0 dark:border-gray-800/70">
                <td className="whitespace-nowrap px-3 py-2 tabular-nums">{bk.month(r.period)}</td>
                <td className="px-3 py-2">{r.reportLine ?? '—'}{r.businessUnit && r.businessUnit !== 'PV' ? <span className="ml-1 text-xs text-gray-500">· {bk.v('businessUnit', r.businessUnit)}</span> : null}</td>
                <td className="px-3 py-2 text-gray-600 dark:text-gray-400">{r.accrualRule ? bk.v('rule', r.accrualRule) : '—'}</td>
                <td className="px-3 py-2"><ProposedStatusChip bk={bk} status={r.status} /></td>
                <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums">{formatAmount(r.amount)}</td>
              </tr>
            ))}
          </tbody>
          {rows.length > 1 && (
            <tfoot><tr className="border-t border-gray-200 font-medium dark:border-gray-800">
              <td className="px-3 py-2" colSpan={4}>{t('Total')}</td><td className="px-3 py-2 text-right tabular-nums">{formatAmount(total)}</td>
            </tr></tfoot>
          )}
        </table>
      </div>
      {bases.length > 0 && (
        <div className="mt-3 space-y-1.5 rounded-xl bg-gray-50 px-4 py-3 text-sm dark:bg-gray-900">
          <p className="text-xs font-medium text-gray-500">{t('Basis')}</p>
          {bases.map(b => <p key={b}>{b}</p>)}
        </div>
      )}
    </section>
  );
};
