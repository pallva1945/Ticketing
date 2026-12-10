import React, { useEffect, useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { GameDayData } from '../types';
import type { MerchandisingData } from '../types/merchandising';
import type { CorpVerticalsState } from '../utils/corpVerticals';
import { useLanguage } from '../contexts/LanguageContext';
import { compileProductMap, type XShopProductMap } from '../utils/xshopTreatments';
import { buildMerchReport, merchReportMonths } from '../utils/merchBoardReport';
import { monthLabelIt } from '../utils/ticketingBoardReport';
import { printMerchReport } from './merchReportHtml';

interface Props { gameDays: GameDayData[]; asOf: string; corpVerticals: CorpVerticalsState; onClose: () => void }

const dayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);

/** Merchandising board report: YTD or one month, sales through yesterday (complete days). */
export default function MerchReportDialog({ gameDays, asOf, corpVerticals, onClose }: Props) {
  const { t } = useLanguage();
  const through = dayBefore(asOf);
  const months = useMemo(() => merchReportMonths(through), [through]);
  const [kind, setKind] = useState<'ytd' | 'month'>('ytd');
  const [month, setMonth] = useState(months[months.length - 1] ?? '');
  const [data, setData] = useState<MerchandisingData | null>(null);
  const [map, setMap] = useState<XShopProductMap | null | 'error'>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/merch/data').then(async response => {
      const result = await response.json().catch(() => null);
      if (!response.ok || !Array.isArray(result?.orders)) throw new Error(result?.message || 'XShop data is unavailable');
      if (!cancelled) setData(result);
    }).catch(e => { if (!cancelled) setError((e as Error).message); });
    fetch('/api/merch/product-map').then(async response => {
      const result = await response.json().catch(() => null);
      if (!response.ok || !result?.success || !Array.isArray(result.rules)) throw new Error('mapping');
      if (!cancelled) setMap(compileProductMap(result.rules));
    }).catch(() => { if (!cancelled) setMap('error'); });
    return () => { cancelled = true; };
  }, []);

  const loading = !data || map === null || corpVerticals.status === 'loading';

  const download = () => {
    if (!data) return;
    setError(null);
    // Open the print window inside the click, before building the report, so pop-up blockers allow it.
    const popup = window.open('', '_blank');
    if (!popup) { setError(t('Please allow pop-ups to save the report as a PDF.')); return; }
    try {
      const books = corpVerticals.status === 'ok' ? {
        merch: corpVerticals.data.verticals.Merchandising ?? null, rows: corpVerticals.data.rows,
        arena: corpVerticals.data.arenaMerchandise?.earned_to_date ?? null, closedThrough: corpVerticals.data.closedThrough,
      } : null;
      const report = buildMerchReport({
        orders: data.orders, products: data.products, productMap: map === 'error' ? null : map,
        gameDays, books, asOf: through, scope: kind === 'ytd' ? { kind } : { kind, month },
      });
      printMerchReport(report, popup);
      onClose();
    } catch (e) {
      popup.close();
      setError((e as Error).message);
    }
  };

  const tab = (value: 'ytd' | 'month', label: string) => (
    <button type="button" onClick={() => setKind(value)}
      className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${kind === value ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="merch-report-title" onClick={e => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
          <h2 id="merch-report-title" className="text-lg font-bold text-gray-900 dark:text-white">{t('Download report')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{t('Period')}</p>
            <div className="flex gap-2">{tab('ytd', 'YTD')}{tab('month', t('Monthly'))}</div>
            {kind === 'month' && (
              <select value={month} onChange={e => setMonth(e.target.value)}
                className="mt-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
                {months.map(m => <option key={m} value={m}>{monthLabelIt(m)}</option>)}
              </select>
            )}
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {t('Sales through yesterday, compared with the same dates last season. Report in Italian, two A4 pages; choose "Save as PDF" in the print window.')}
            </p>
          </div>
          {map === 'error' && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">{t('The product mapping could not be read: the report will include every XShop product and say so.')}</p>
          )}
          {corpVerticals.status === 'error' && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">{t('Goals could not be read from the books; the report will show them as unavailable.')}</p>
          )}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-gray-700">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
          <button type="button" onClick={download} disabled={loading || !months.length}
            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            <Download size={16} /> {loading && !error ? t('Loading XShop sales…') : t('Download')}
          </button>
        </div>
      </div>
    </div>
  );
}
