import React, { useEffect, useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { GameDayData } from '../types';
import type { MerchandisingData } from '../types/merchandising';
import { useLanguage } from '../contexts/LanguageContext';
import { useCorpVerticals } from '../hooks/useCorpVerticals';
import { useRomeDay } from '../hooks/useRomeDay';
import { processGameDayData } from '../utils/dataProcessor';
import { compileProductMap, type XShopProductMap } from '../utils/xshopTreatments';
import { buildMerchReport } from '../utils/merchBoardReport';
import { buildGameDayReport } from '../utils/gameDayBoardReport';
import { booksMonthSummary } from '../utils/monthlyBoardReport';
import { monthLabelIt } from '../utils/ticketingBoardReport';
import { gameDayReportPages } from './gameDayReportHtml';
import { merchReportPages } from './merchReportHtml';
import { printMonthlyBoardReport, type FinanceSection, type Section } from './monthlyBoardReportHtml';
import { financeFetch, type BsResponse, type CfResponse, type PlResponse } from './finance/financeApi';
import { useFinanceAccess } from './finance/useFinanceAccess';

const dayBefore = (day: string) => new Date(Date.parse(`${day}T12:00:00Z`) - 86400000).toISOString().slice(0, 10);
type Loaded<T> = T | null | { error: string };
const isErr = (v: unknown): v is { error: string } => !!v && typeof v === 'object' && 'error' in (v as object);

/**
 * Monthly board report (Revenue and Cost Executive Overview): one closed month of the books,
 * GameDay + Merchandising + BOps + financial statements in one print window.
 * Loads its own data so both overviews open the same report. Finance is fetched only with explicit access.
 */
export default function MonthlyBoardReportDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLanguage();
  const asOf = useRomeDay();
  const corp = useCorpVerticals();
  const finance = useFinanceAccess();
  const months = useMemo(() => (corp.status === 'ok' ? corp.data.closedPeriods.map(p => p.slice(0, 7)) : []), [corp]);
  const [month, setMonth] = useState('');
  const [games, setGames] = useState<Loaded<GameDayData[]>>(null);
  const [merch, setMerch] = useState<Loaded<MerchandisingData>>(null);
  const [map, setMap] = useState<XShopProductMap | null | 'error'>(null);
  const [fin, setFin] = useState<Loaded<{ pl: PlResponse; bs: BsResponse; cf: CfResponse }>>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => { if (!month && months.length) setMonth(months[months.length - 1]); }, [months, month]);

  useEffect(() => {
    let cancelled = false;
    fetch('/api/gameday/bigquery').then(async r => {
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.success || !body.csvContent) throw new Error(body?.message || 'Dati GameDay non disponibili.');
      if (!cancelled) setGames(processGameDayData(body.csvContent));
    }).catch(e => { if (!cancelled) setGames({ error: (e as Error).message }); });
    fetch('/api/merch/data').then(async r => {
      const body = await r.json().catch(() => null);
      if (!r.ok || !Array.isArray(body?.orders)) throw new Error(body?.message || 'Dati XShop non disponibili.');
      if (!cancelled) setMerch(body);
    }).catch(e => { if (!cancelled) setMerch({ error: (e as Error).message }); });
    fetch('/api/merch/product-map').then(async r => {
      const body = await r.json().catch(() => null);
      if (!r.ok || !body?.success || !Array.isArray(body.rules)) throw new Error('mapping');
      if (!cancelled) setMap(compileProductMap(body.rules));
    }).catch(() => { if (!cancelled) setMap('error'); });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (finance !== 'allowed') return;
    let cancelled = false;
    Promise.all([financeFetch<PlResponse>('/pl'), financeFetch<BsResponse>('/bs'), financeFetch<CfResponse>('/cf')])
      .then(([pl, bs, cf]) => { if (!cancelled) setFin({ pl, bs, cf }); })
      .catch(() => { if (!cancelled) setFin({ error: 'I dati di bilancio non sono leggibili in questo momento.' }); });
    return () => { cancelled = true; };
  }, [finance]);

  const loading = corp.status === 'loading' || games === null || merch === null || map === null
    || finance === 'loading' || (finance === 'allowed' && fin === null);

  const download = () => {
    setError(null);
    const popup = window.open('', '_blank');
    if (!popup) { setError(t('Please allow pop-ups to save the report as a PDF.')); return; }
    try {
      const books = corp.status === 'ok' ? corp.data : null;
      const section = (build: () => string): Section => {
        try { return { pages: build(), count: 2 }; } catch (e) { return { error: (e as Error).message }; }
      };
      const gameDay: Section = isErr(games) ? games : section(() => gameDayReportPages(buildGameDayReport({
        games: games ?? [], asOf, scope: { kind: 'month', month }, excluded: [], phases: books?.phases ?? null,
      })));
      const merchSection: Section = isErr(merch) || !merch ? (merch as { error: string }) ?? { error: 'Dati XShop non disponibili.' }
        : section(() => merchReportPages(buildMerchReport({
          orders: merch.orders, products: merch.products, productMap: map === 'error' ? null : map,
          gameDays: isErr(games) ? [] : games ?? [],
          books: books ? { merch: books.verticals.Merchandising ?? null, rows: books.rows, arena: books.arenaMerchandise?.earned_to_date ?? null, closedThrough: books.closedThrough } : null,
          asOf: dayBefore(asOf), scope: { kind: 'month', month },
        })));
      const financeSection: FinanceSection = finance !== 'allowed' ? { restricted: true } : isErr(fin) || !fin ? (fin as { error: string }) ?? { error: 'Dati di bilancio non disponibili.' } : fin;
      printMonthlyBoardReport({
        month, generatedOn: asOf, books: books ? booksMonthSummary(books.rows, month) : null,
        gameDay, merch: merchSection, finance: financeSection,
      }, popup);
      onClose();
    } catch (e) {
      popup.close();
      setError((e as Error).message);
    }
  };

  const warn = (text: string) => <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">{text}</p>;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="monthly-report-title" onClick={e => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-gray-200 bg-white text-left shadow-xl dark:border-gray-700 dark:bg-gray-900">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
          <h2 id="monthly-report-title" className="text-lg font-bold text-gray-900 dark:text-white">{t('Monthly board report')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-5 py-4">
          <div>
            <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{t('Month')}</p>
            <select value={month} onChange={e => setMonth(e.target.value)} disabled={!months.length}
              className="w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
              {months.map(m => <option key={m} value={m}>{monthLabelIt(m)}</option>)}
            </select>
            <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
              {t('Months closed in the books. GameDay, Merchandising, BOps and financial statements in one report in Italian; choose "Save as PDF" in the print window.')}
            </p>
          </div>
          {corp.status === 'error' && warn(t('The books could not be read: no closed months to report on.'))}
          {finance === 'denied' && warn(t('Financial statements are included only for users with Finance access; your report will show the section as restricted.'))}
          {isErr(fin) && warn(t('The financial statements could not be read; the report will show the section as unavailable.'))}
          {(isErr(games) || isErr(merch)) && warn(t('Some data could not be read; those sections will show as unavailable.'))}
          {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}
        </div>
        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-gray-700">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
          <button type="button" onClick={download} disabled={loading || !month}
            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            <Download size={16} /> {loading ? t('Loading data…') : t('Download')}
          </button>
        </div>
      </div>
    </div>
  );
}
