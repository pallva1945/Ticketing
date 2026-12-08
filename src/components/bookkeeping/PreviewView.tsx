import React, { useState } from 'react';
import { ChevronDown, ChevronRight, Info } from 'lucide-react';
import type { EstimateNote, OriginSplit, PreviewLine, PreviewMonth, PreviewResponse } from './api';
import { formatEuro } from '../../utils/currency';
import { LoadFailed, SkeletonRows, UpdatedStamp, useReadOnly } from './ReadOnlyBits';
import type { Bk } from './useBk';

/** Difference is coloured by whether it is good for the club (positive = good), never by sign of the amount. */
const diffClass = (d: number | null) => d === null || Math.round(d) === 0 ? 'text-gray-500'
  : d > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400';
const signed = (d: number) => (Math.round(d) > 0 ? `+${formatEuro(d)}` : formatEuro(d));

const EstimatedMarker: React.FC<{ bk: Bk; tip: string }> = ({ bk, tip }) => (
  <span title={tip} tabIndex={0} aria-label={`${bk.t('Estimated')}: ${tip}`}
    className="ml-1.5 inline-flex cursor-help items-center gap-0.5 rounded-full bg-violet-50 px-1.5 py-0.5 align-middle text-[10px] font-medium text-violet-700 dark:bg-violet-500/10 dark:text-violet-300">
    <Info size={10} />{bk.t('Estimated')}
  </span>
);

const originTip = (bk: Bk, o: OriginSplit) => [
  `${bk.t('Management ledger')}: ${formatEuro(o.ledger)}`,
  `${bk.t('Invoices not in the journal yet')}: ${formatEuro(o.invoice)}`,
  `${bk.t('Estimates')}: ${formatEuro(o.estimate)}`,
].join('\n');

const OriginBreakdown: React.FC<{ bk: Bk; o: OriginSplit }> = ({ bk, o }) => {
  const parts = [
    Math.round(o.ledger) !== 0 || (Math.round(o.invoice) === 0 && Math.round(o.estimate) === 0) ? `${bk.t('Ledger')} ${formatEuro(o.ledger)}` : null,
    Math.round(o.invoice) !== 0 ? `${bk.t('Invoices')} ${formatEuro(o.invoice)}` : null,
    Math.round(o.estimate) !== 0 ? `${bk.t('Estimated')} ${formatEuro(o.estimate)}` : null,
  ].filter(Boolean);
  if (parts.length <= 1 && Math.round(o.ledger) !== 0) return null;
  return <span className="block text-[11px] font-normal text-gray-500">{parts.join(' · ')}</span>;
};

const estimateTip = (notes: EstimateNote[]) => notes.map(n => `${n.detail ?? n.category ?? ''}${n.detail || n.category ? ': ' : ''}${formatEuro(n.amount)}${n.basis ? ` — ${n.basis}` : ''}`).join('\n');

const SECTION_LABEL: Record<string, string> = {
  'Revenue': 'Revenue', 'Cost of sales': 'Cost of sales', 'SG&A': 'SG&A', 'Below EBITDA': 'Below EBITDA (not in EBITDA)',
};

/** Read-only PV monthly preview: ledger + invoices not in the journal yet + estimates, against the budget. */
export const PreviewView: React.FC<{ bk: Bk }> = ({ bk }) => {
  const { t } = bk;
  const { data, loading, failed, retry, refresh } = useReadOnly<PreviewResponse>('/preview');
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (m: string) => setOpen(prev => { const next = new Set(prev); if (next.has(m)) next.delete(m); else next.add(m); return next; });
  const firstLoad = loading && !data;
  const th = 'px-3 py-2.5 text-right';

  return (
    <div className="space-y-3 pb-10 pt-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-amber-800 dark:text-amber-300">{t('Preview, not published. Includes estimates.')}</p>
        <UpdatedStamp updatedAt={data?.updatedAt} loading={loading} onRefresh={refresh} />
      </div>
      <p className="text-sm text-gray-500">{t('Pallacanestro Varese only. Each month adds invoices not in the journal yet and estimates to the management ledger, compared with the budget.')}</p>

      {failed ? <LoadFailed message={t('Could not load the preview.')} onRetry={retry} /> : (
        <div className={`overflow-x-auto rounded-xl border border-gray-200 bg-white transition-opacity duration-150 dark:border-gray-800 dark:bg-gray-950 ${loading && data ? 'opacity-60' : ''}`} aria-busy={loading}>
          <table className="w-full text-sm tabular-nums">
            <thead>
              <tr className="border-b border-gray-200 text-xs font-medium text-gray-500 dark:border-gray-800">
                <th className="px-3 py-2.5 text-left">{t('Month')}</th>
                <th className={th}>{t('Revenue')}</th><th className={th}>{t('Costs')}</th><th className={th}>EBITDA</th>
                <th className={th}>{t('Budget EBITDA')}</th><th className={th}>{t('Difference')}</th>
              </tr>
            </thead>
            <tbody>
              {firstLoad ? <SkeletonRows rows={6} cols={6} /> : data && data.months.length === 0 ? (
                <tr><td colSpan={6} className="px-6 py-12 text-center text-gray-500">{t('No preview data yet.')}</td></tr>
              ) : data?.months.map(m => <MonthRows key={m.month} bk={bk} m={m} open={open.has(m.month)} onToggle={() => toggle(m.month)} />)}
            </tbody>
            {data && data.totals.months > 0 && (
              <tfoot>
                <tr className="border-t-2 border-gray-200 font-semibold dark:border-gray-700">
                  <td className="px-3 py-3 text-left">
                    {t('Total')}
                    <span className="block text-[11px] font-normal text-gray-500">{t('Completed months only')}</span>
                  </td>
                  <td className="px-3 py-3 text-right">{formatEuro(data.totals.revenue)}</td>
                  <td className="px-3 py-3 text-right">{formatEuro(data.totals.costs)}</td>
                  <td className="px-3 py-3 text-right">{formatEuro(data.totals.ebitda)}</td>
                  <td className="px-3 py-3 text-right">{formatEuro(data.totals.budgetEbitda)}</td>
                  <td className={`px-3 py-3 text-right ${diffClass(data.totals.difference)}`}>{signed(data.totals.difference)}</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500">{t('Difference: green is better for the club than the budget, red is worse.')}</p>
    </div>
  );
};

const MonthRows: React.FC<{ bk: Bk; m: PreviewMonth; open: boolean; onToggle: () => void }> = ({ bk, m, open, onToggle }) => {
  const { t } = bk;
  const revEst = Math.round(m.revenueOrigins.estimate) !== 0;
  const costEst = Math.round(m.costOrigins.estimate) !== 0;
  const estNotes = (section: 'rev' | 'cost') => estimateTip(m.lines.filter(l => l.inEbitda && (section === 'rev' ? l.section === 'Revenue' : l.section !== 'Revenue')).flatMap(l => l.estimates));
  const muted = m.inProgress ? 'text-gray-400 dark:text-gray-500' : '';
  let lastSection = '';
  return (
    <>
      <tr onClick={onToggle} className={`cursor-pointer border-b border-gray-100 transition-colors duration-150 hover:bg-gray-50 dark:border-gray-800/70 dark:hover:bg-gray-900 ${m.inProgress ? 'bg-gray-50/70 dark:bg-gray-900/40' : ''}`}>
        <td className={`px-3 py-2.5 text-left font-medium ${muted}`}>
          <button aria-expanded={open} className="inline-flex items-center gap-1.5" onClick={e => { e.stopPropagation(); onToggle(); }}>
            {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{bk.month(m.month, true)}
          </button>
          {m.inProgress && <span className="ml-2 rounded-full border border-gray-300 px-1.5 py-0.5 text-[10px] font-medium text-gray-500 dark:border-gray-700">{t('Month in progress')}</span>}
        </td>
        <td className={`px-3 py-2.5 text-right ${muted}`} title={originTip(bk, m.revenueOrigins)}>
          {formatEuro(m.revenue)}{revEst && <EstimatedMarker bk={bk} tip={estNotes('rev')} />}
        </td>
        <td className={`px-3 py-2.5 text-right ${muted}`} title={originTip(bk, m.costOrigins)}>
          {formatEuro(m.costs)}{costEst && <EstimatedMarker bk={bk} tip={estNotes('cost')} />}
        </td>
        <td className={`px-3 py-2.5 text-right font-medium ${muted}`}>{formatEuro(m.ebitda)}</td>
        <td className={`px-3 py-2.5 text-right ${muted}`}>{formatEuro(m.budgetEbitda)}</td>
        <td className={`px-3 py-2.5 text-right font-medium ${m.inProgress ? muted : diffClass(m.difference)}`}>{signed(m.difference)}</td>
      </tr>
      {open && (
        <tr className="border-b border-gray-200 dark:border-gray-800">
          <td colSpan={6} className="bg-gray-50/60 px-3 pb-3 pt-1 dark:bg-gray-900/40">
            <table className="w-full text-sm tabular-nums">
              <thead>
                <tr className="text-xs text-gray-500">
                  <th className="py-2 pl-6 text-left font-medium">{t('Report line')}</th>
                  <th className="py-2 text-right font-medium">{t('Actual')}</th>
                  <th className="py-2 text-right font-medium">{t('Budget')}</th>
                  <th className="py-2 pr-1 text-right font-medium">{t('Difference')}</th>
                </tr>
              </thead>
              <tbody>
                {m.lines.map(l => {
                  const header = l.section !== lastSection ? (lastSection = l.section, l.section) : null;
                  return <LineRow key={l.reportLine} bk={bk} l={l} header={header} inProgress={m.inProgress} />;
                })}
              </tbody>
            </table>
          </td>
        </tr>
      )}
    </>
  );
};

const LineRow: React.FC<{ bk: Bk; l: PreviewLine; header: string | null; inProgress: boolean }> = ({ bk, l, header, inProgress }) => (
  <>
    {header && (
      <tr><td colSpan={4} className="pb-1 pl-6 pt-3 text-[11px] font-semibold uppercase tracking-wide text-gray-500">{bk.t(SECTION_LABEL[header] ?? header)}</td></tr>
    )}
    <tr className={`border-t border-gray-200/70 align-top dark:border-gray-800/70 ${l.inEbitda ? '' : 'text-gray-500'}`}>
      <td className="py-2 pl-6 text-left">{l.reportLine}</td>
      <td className="py-2 text-right">
        {formatEuro(l.actual)}
        {Math.round(l.origins.estimate) !== 0 && <EstimatedMarker bk={bk} tip={estimateTip(l.estimates) || bk.t('Estimated')} />}
        <OriginBreakdown bk={bk} o={l.origins} />
      </td>
      <td className="py-2 text-right">{l.budget === null ? '—' : formatEuro(l.budget)}</td>
      <td className={`py-2 pr-1 text-right ${inProgress ? '' : diffClass(l.difference)}`}>{l.difference === null ? '—' : signed(l.difference)}</td>
    </tr>
  </>
);
