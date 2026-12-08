import React, { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { bkFetch } from './api';
import { useBk } from './useBk';

/**
 * Loading helpers for the read-only Invoices and Preview tabs: the previous data stays
 * on screen while a new request runs, first loads show skeletons, failures show one
 * short message with Retry (never fallback numbers).
 */
export function useReadOnly<T extends { updatedAt: string }>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [token, setToken] = useState(0);
  const refreshRef = useRef(false);
  useEffect(() => {
    if (!path) return;
    let cancelled = false;
    const refresh = refreshRef.current;
    refreshRef.current = false;
    setLoading(true);
    setFailed(false);
    bkFetch<T>(refresh ? `${path}${path.includes('?') ? '&' : '?'}refresh=1` : path)
      .then(d => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) { setFailed(true); setData(null); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [path, token]);
  const retry = useCallback(() => setToken(x => x + 1), []);
  const refresh = useCallback(() => { refreshRef.current = true; setToken(x => x + 1); }, []);
  return { data, loading, failed, retry, refresh };
}

export const Skeleton: React.FC<{ className?: string }> = ({ className = '' }) => (
  <span className={`block animate-pulse rounded bg-gray-200 dark:bg-gray-800 ${className}`} />
);

export const SkeletonRows: React.FC<{ rows?: number; cols: number }> = ({ rows = 8, cols }) => (
  <>
    {Array.from({ length: rows }, (_, i) => (
      <tr key={i} className="border-b border-gray-100 dark:border-gray-800/70">
        {Array.from({ length: cols }, (_, j) => (
          <td key={j} className="px-3 py-3"><Skeleton className={`h-4 ${j === 1 ? 'w-40' : 'w-16'} ${j >= cols - 1 ? 'ml-auto' : ''}`} /></td>
        ))}
      </tr>
    ))}
  </>
);

export const SkeletonCards: React.FC<{ n?: number }> = ({ n = 6 }) => (
  <>
    {Array.from({ length: n }, (_, i) => (
      <div key={i} className="min-w-[150px] flex-1 rounded-xl border border-gray-200 bg-white p-3 dark:border-gray-800 dark:bg-gray-900">
        <Skeleton className="h-3 w-16" /><Skeleton className="mt-2 h-5 w-24" /><Skeleton className="mt-2 h-3 w-28" />
      </div>
    ))}
  </>
);

export const UpdatedStamp: React.FC<{ updatedAt: string | null | undefined; loading: boolean; onRefresh: () => void }> = ({ updatedAt, loading, onRefresh }) => {
  const { t } = useBk();
  const time = updatedAt ? new Date(updatedAt).toLocaleTimeString('it-IT', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Rome' }) : null;
  return (
    <span className="inline-flex items-center gap-1.5 text-xs tabular-nums text-gray-500">
      {time ? t('Updated {time}', { time }) : <Skeleton className="h-3 w-20" />}
      <button onClick={onRefresh} disabled={loading} aria-label={t('Refresh')} title={t('Refresh')}
        className="rounded-md p-1 transition-colors duration-150 hover:bg-gray-200/70 hover:text-gray-900 disabled:opacity-50 dark:hover:bg-gray-800 dark:hover:text-white">
        <RefreshCw size={13} className={loading ? 'animate-spin' : ''} />
      </button>
    </span>
  );
};

export const LoadFailed: React.FC<{ message: string; onRetry: () => void }> = ({ message, onRetry }) => {
  const { t } = useBk();
  return (
    <div role="alert" className="rounded-xl border border-red-200 bg-red-50 px-6 py-8 text-center text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
      <p className="font-medium">{message}</p>
      <button onClick={onRetry} className="mt-3 rounded-lg border border-red-300 px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40">{t('Retry')}</button>
    </div>
  );
};
