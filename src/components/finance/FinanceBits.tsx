import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Download } from 'lucide-react';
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

// ---- CSV --------------------------------------------------------------------------
const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  let s = typeof v === 'number' ? String(Math.round(v)) : String(v);
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`; // never let a label run as a formula
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function downloadCsv(filename: string, rows: unknown[][]) {
  const text = `\uFEFF${rows.map(r => r.map(cell).join(',')).join('\r\n')}\r\n`;
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = document.createElement('a');
  a.href = url; a.download = filename;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
export const CsvButton: React.FC<{ bk: Bk; onClick: () => void; disabled?: boolean }> = ({ bk, onClick, disabled }) => (
  <button onClick={onClick} disabled={disabled}
    className="inline-flex items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 disabled:opacity-40 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
    <Download size={13} />{bk.t('Download CSV')}
  </button>
);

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
