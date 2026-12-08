import React, { useCallback, useEffect, useState } from 'react';
import { Calendar, Clock, Database, RefreshCw } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { useBk } from './bookkeeping/useBk';

export interface SectionDataStatus { source: string; updatedAt: string; publishedThrough: string | null; dataAsOf: string | null }

/** Older than this, "Data as of" turns amber. */
const STALE_MS = 30 * 60_000;

/**
 * Data status of a restricted section (`/api/bookkeeping` or `/api/finance`).
 * `refresh()` asks the server to drop that section's caches, then bumps `reloadKey`
 * so the caller can remount the page and every widget reloads from BigQuery.
 */
export function useSectionDataStatus(base: '/api/bookkeeping' | '/api/finance') {
  const [data, setData] = useState<SectionDataStatus | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [failed, setFailed] = useState<false | 'status' | 'rebuild'>(false);
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async (refresh: boolean) => {
    setFailed(false);
    if (refresh) setRefreshing(true);
    try {
      const res = await fetch(`${base}/data-status${refresh ? '?refresh=1' : ''}`, { credentials: 'include', cache: 'no-store' });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || body.success === false) throw new Error(body.code || 'status_unavailable');
      setData({ source: body.source, updatedAt: body.updatedAt, publishedThrough: body.publishedThrough ?? null, dataAsOf: body.dataAsOf ?? null });
      if (refresh) setReloadKey(k => k + 1);
    } catch (e: any) {
      setFailed(e?.message === 'rebuild_failed' ? 'rebuild' : 'status');
    } finally {
      if (refresh) setRefreshing(false);
    }
  }, [base]);

  useEffect(() => { void load(false); }, [load]);
  const refresh = useCallback(() => load(true), [load]);
  return { data, refreshing, failed, refresh, reloadKey };
}

/**
 * Same "Data Management" block as the Revenue Center sidebar (Ticketing, GameDay,
 * Sponsorship…): current source, cache status, data info and the blue sync button,
 * laid out in one row for pages without a sidebar.
 */
export const DataStatusPanel: React.FC<{ status: ReturnType<typeof useSectionDataStatus>; variant?: 'row' | 'card' }> = ({ status, variant = 'row' }) => {
  const { t: tl } = useLanguage();
  const { t, month } = useBk();
  const { data, refreshing, failed, refresh } = status;
  // "Data as of" = when the stored copies were last rebuilt (local time); amber when older than 30 min.
  const asOf = data?.dataAsOf ?? data?.updatedAt ?? null;
  const time = asOf ? new Date(asOf).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
  const stale = !!data?.dataAsOf && Date.now() - Date.parse(data.dataAsOf) > STALE_MS;
  const chip = stale
    ? 'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-800 dark:bg-amber-900/30 dark:text-amber-400'
    : 'border-emerald-200 bg-emerald-50 text-emerald-600 dark:border-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-400';
  const chipTitle = stale ? t('The stored copy is more than 30 minutes old; Refresh rebuilds it.') : undefined;
  const failText = failed === 'rebuild' ? t('Could not rebuild the ledger. Try again.') : t('Data status not available.');
  const published = data?.publishedThrough ? `${month(data.publishedThrough, true)} ${data.publishedThrough.slice(0, 4)}` : '—';

  // Compact card for the Bookkeeping status row (same strings, colours and button as the row layout).
  if (variant === 'card') {
    return (
      <div className="flex h-full flex-col rounded-xl border border-gray-200 bg-white px-4 py-3 dark:border-gray-800 dark:bg-gray-900">
        <div className="flex items-center justify-between gap-2">
          <span className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-gray-500"><Database size={13} />{tl('Data Management')}</span>
          <span className="flex items-center gap-1 text-[10px] text-gray-500 dark:text-gray-400">
            {tl('Current Source')}: <strong className="flex items-center gap-1 text-blue-600 dark:text-blue-400"><Database size={10} />BIGQUERY</strong>
          </span>
        </div>
        {failed ? (
          <div role="alert" className="mt-2 rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[11px] text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300">{failText}</div>
        ) : !data || refreshing ? (
          <div className="mt-2 h-9 w-full animate-pulse rounded-lg bg-gray-100 dark:bg-gray-800" aria-busy="true" />
        ) : (
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span title={chipTitle} className={`rounded-lg border px-2 py-1 text-[11px] ${chip}`}>
              <Clock size={10} className="mr-1 inline" />{t('Data as of {time}', { time: time ?? '—' })}
            </span>
            <span className="text-[11px] text-gray-500">
              <Calendar size={10} className="mr-1 inline" />{t('Published through')} <strong className="text-gray-800 dark:text-gray-200">{published}</strong>
            </span>
          </div>
        )}
        <div className="mt-auto pt-2" />
        <button
          onClick={() => { void refresh(); }} disabled={refreshing}
          className="flex w-full items-center justify-center gap-2 rounded-lg border border-blue-300 bg-white px-4 py-1.5 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-gray-800 dark:text-blue-400 dark:hover:bg-gray-700"
        >
          <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
          <span aria-live="polite">{refreshing ? t('Rebuilding the ledger…') : failed ? t('Retry') : t('Refresh')}</span>
        </button>
      </div>
    );
  }

  return (
    <div className="mb-4 flex flex-wrap items-center gap-x-4 gap-y-2 rounded-lg border border-gray-100 bg-gray-50/50 p-3 dark:border-gray-800 dark:bg-gray-900/50">
      <div className="flex items-center gap-2 text-xs font-semibold uppercase text-gray-400 dark:text-gray-500">
        <Database size={14} />
        <span>{tl('Data Management')}</span>
      </div>
      <div className="flex items-center gap-1 px-1 text-[10px] text-gray-500 dark:text-gray-400">
        {tl('Current Source')}:
        <strong className="flex items-center gap-1 text-blue-600 dark:text-blue-400"><Database size={10} />BIGQUERY</strong>
      </div>

      {failed ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-1.5 text-[10px] text-red-700 dark:border-red-800 dark:bg-red-900/30 dark:text-red-300">
          {failText}
        </div>
      ) : !data || refreshing ? (
        <div className="h-7 w-40 animate-pulse rounded-lg bg-gray-200 dark:bg-gray-800" aria-busy="true" />
      ) : (
        <>
          <div title={chipTitle} className={`rounded-lg border px-3 py-1.5 text-center text-[10px] ${chip}`}>
            <Clock size={10} className="mr-1 inline" />
            {t('Data as of {time}', { time: time ?? '—' })}
          </div>
          <div className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 dark:border-gray-700 dark:bg-gray-800">
            <span className="mr-1.5 inline-flex items-center gap-1 text-[10px] font-semibold uppercase text-gray-400 dark:text-gray-500"><Calendar size={10} />{t('Published through')}</span>
            <span className="text-xs font-bold text-gray-800 dark:text-gray-200">{published}</span>
          </div>
        </>
      )}

      <button
        onClick={() => { void refresh(); }}
        disabled={refreshing}
        className="ml-auto flex items-center justify-center gap-2 rounded-lg border border-blue-300 bg-white px-4 py-2 text-xs font-medium text-blue-700 transition-colors hover:bg-blue-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-700 dark:bg-gray-800 dark:text-blue-400 dark:hover:bg-gray-700"
      >
        <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
        <span aria-live="polite">{refreshing ? t('Rebuilding the ledger…') : failed ? t('Retry') : t('Refresh')}</span>
      </button>
    </div>
  );
};
