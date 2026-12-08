import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Loader2 } from 'lucide-react';
import { formatEuro } from '../../utils/currency';
import { financeFetch } from './financeApi';
import type { Bk } from '../bookkeeping/useBk';

/**
 * Loads one Finance report. The previous data stays on screen while reloading; a
 * failure clears it and shows one message with Retry (never fallback numbers).
 */
export interface FinanceReport<T> { data: T | null; loading: boolean; failed: boolean; retry: () => void; refresh: () => void; }

/** `enabled` = load only once the tab has been opened; after that the data stays in memory. */
export function useFinanceReport<T extends { updatedAt: string }>(path: string, enabled = true): FinanceReport<T> {
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [token, setToken] = useState(0);
  const refreshRef = useRef(false);
  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const refresh = refreshRef.current;
    refreshRef.current = false;
    setLoading(true);
    setFailed(false);
    financeFetch<T>(refresh ? `${path}?refresh=1` : path)
      .then(d => { if (!cancelled) setData(d); })
      .catch(() => { if (!cancelled) { setFailed(true); setData(null); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [path, token, enabled]);
  const retry = useCallback(() => setToken(x => x + 1), []);
  const refresh = useCallback(() => { refreshRef.current = true; setToken(x => x + 1); }, []);
  return { data, loading, failed, retry, refresh };
}

/** Whole euros, dot thousands separator, negatives in parentheses. */
export const money = (v: number | null | undefined) => (v === null || v === undefined ? '—' : formatEuro(Math.round(v), { accounting: true }));
export const pct = (v: number | null | undefined) => {
  if (v === null || v === undefined) return '—';
  const s = `${Math.abs(v * 100).toFixed(1).replace('.', ',')}%`;
  return v < 0 ? `(${s})` : s;
};
/** Green = good for the club, red = bad. Callers pass a value that is positive when good. */
export const goodBad = (v: number | null | undefined) => (v === null || v === undefined || Math.round(v) === 0 ? 'text-gray-500'
  : v > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-700 dark:text-red-400');

/** 31 Jul 2026 style date for a month-end column. */
export const dayLabel = (bk: Bk, date: string) => {
  const [y, m, d] = date.split('-');
  return `${Number(d)} ${bk.month(`${y}-${m}`).split(' ')[0]} ${y}`;
};

// ---- Board report (PDF) ----------------------------------------------------------------
/** Downloads the three-page board report (P&L, balance sheet, cash flow) built on the server. */
export const ReportButton: React.FC<{ bk: Bk }> = ({ bk }) => {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const download = async () => {
    setBusy(true); setFailed(false);
    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
      const res = await fetch(`/api/finance/report.pdf?tz=${encodeURIComponent(tz)}`, { credentials: 'include', cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? 'PV_Management_Accounts.pdf';
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url; a.download = name;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch { setFailed(true); } finally { setBusy(false); }
  };
  return (
    <div className="flex items-center gap-2">
      {failed && <span role="alert" className="text-xs text-red-700 dark:text-red-400">{bk.t('Could not create the report. Try again.')}</span>}
      <button onClick={download} disabled={busy}
        className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
        {busy ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />}{bk.t(busy ? 'Preparing report…' : 'Download report')}
      </button>
    </div>
  );
};

// ---- Table pieces -------------------------------------------------------------------
/** Scroll container: sticky header row(s) and first column, horizontal scroll on small screens. */
export const ReportFrame: React.FC<{ stale: boolean; busy: boolean; children: React.ReactNode }> = ({ stale, busy, children }) => (
  <div aria-busy={busy}
    className={`max-h-[calc(100vh-260px)] min-h-[240px] overflow-auto rounded-xl border border-gray-200 bg-white transition-opacity duration-150 dark:border-gray-800 dark:bg-gray-950 ${stale ? 'opacity-60' : ''}`}>
    {children}
  </div>
);
export const stickyHead = 'sticky top-0 z-20 bg-gray-50 dark:bg-gray-900';
export const stickyCol = 'sticky left-0 z-10 bg-white dark:bg-gray-950';
export const stickyCorner = 'sticky left-0 top-0 z-30 bg-gray-50 dark:bg-gray-900';

export const SkeletonTable: React.FC<{ rows?: number; cols: number }> = ({ rows = 12, cols }) => (
  <tbody>
    {Array.from({ length: rows }, (_, i) => (
      <tr key={i} className="border-b border-gray-100 dark:border-gray-800/70">
        {Array.from({ length: cols }, (_, j) => (
          <td key={j} className="px-3 py-3"><span className={`block h-4 animate-pulse rounded bg-gray-200 dark:bg-gray-800 ${j === 0 ? 'w-40' : 'ml-auto w-16'}`} /></td>
        ))}
      </tr>
    ))}
  </tbody>
);

export const MutedNote: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <p className="text-xs text-gray-400 dark:text-gray-500">{children}</p>
);
