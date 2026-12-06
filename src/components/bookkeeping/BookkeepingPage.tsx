import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, BookOpenCheck, CheckCircle2, ChevronLeft, ChevronRight, Download, Home, Inbox, Loader2, Lock, Search } from 'lucide-react';
import { useTheme } from '../../contexts/ThemeContext';
import {
  bkFetch, postReview, readHashState, toQuery, writeHashState,
  type Facets, type FilterState, type MovementRow, type MovementsResponse, type SummaryResponse, type Tab,
} from './api';
import { FilterBar } from './FilterBar';
import { MovementTable } from './MovementTable';
import { MovementDrawer } from './MovementDrawer';
import { ReviewProgress } from './ReviewProgress';
import { displayAmount, formatAmount, formatMonth } from '../../utils/bookkeepingFormat';

const BULK_LIMIT = 200;
const EXPORT_LIMIT = 5000;

/** Review tab defaults to movements that reach the P&L; "all" is an explicit UI choice. */
function apiFilters(tab: Tab, filters: FilterState): FilterState {
  if (tab !== 'review') return filters;
  const inLedger = filters.inLedger === 'all' ? undefined : 'yes';
  return { ...filters, inLedger };
}

export const BookkeepingPage: React.FC<{ onBack: () => void; onHome: () => void }> = ({ onBack, onHome }) => {
  const { theme, toggleTheme } = useTheme();
  const isDark = theme === 'dark';
  const initial = useMemo(readHashState, []);
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [tabFilters, setTabFilters] = useState<Record<Tab, FilterState>>({
    review: initial.tab === 'review' ? initial.filters : {},
    search: initial.tab === 'search' ? initial.filters : {},
  });
  const filters = tabFilters[tab];
  const effective = apiFilters(tab, filters);
  const query = toQuery(effective);

  const [facets, setFacets] = useState<Facets | null>(null);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  const [data, setData] = useState<MovementsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);

  const setFilters = useCallback((next: FilterState) => {
    setTabFilters(prev => ({ ...prev, [tab]: next }));
    setFocused(0);
  }, [tab]);

  useEffect(() => { writeHashState(tab, filters); }, [tab, filters]);
  useEffect(() => { setSelected(new Map()); setOpenKey(null); }, [tab]);
  useEffect(() => { bkFetch<Facets>('/facets').then(setFacets).catch(() => setFacets(null)); }, []);

  const summaryScope = effective.inLedger === 'yes' ? 'yes' : 'all';
  useEffect(() => {
    if (tab !== 'review') return;
    let cancelled = false;
    setSummaryLoading(true);
    bkFetch<SummaryResponse>(`/summary?scope=${summaryScope}`)
      .then(s => { if (!cancelled) setSummary(s); })
      .catch(() => { if (!cancelled) setSummary(null); })
      .finally(() => { if (!cancelled) setSummaryLoading(false); });
    return () => { cancelled = true; };
  }, [tab, summaryScope, refreshToken]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    bkFetch<MovementsResponse>(`/movements?${query}`)
      .then(d => { if (!cancelled) { setData(d); setFocused(f => Math.min(f, Math.max(0, d.rows.length - 1))); } })
      .catch(e => { if (!cancelled) { setError(e.message); setData(null); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, refreshToken]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const rows = data?.rows ?? [];
  const page = Number(filters.page ?? 1);
  const pages = data ? Math.max(1, Math.ceil(data.total / data.pageSize)) : 1;

  const review = useCallback(async (keys: string[], action: 'review' | 'unreview', comment = '') => {
    if (!keys.length || busy) return;
    setBusy(true);
    try {
      const result = await postReview(keys, action, comment);
      setToast(action === 'review' ? `${result.count} movement${result.count === 1 ? '' : 's'} marked reviewed` : 'Review undone');
      setRefreshToken(t => t + 1);
      return true;
    } catch (e: any) {
      setToast(e.message || 'Could not save the review');
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy]);

  // Keyboard: ↑/↓ move, Enter opens, R marks reviewed, Esc closes.
  const stateRef = useRef({ rows, focused, openKey, review, confirmBulk });
  stateRef.current = { rows, focused, openKey, review, confirmBulk };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) {
        if (e.key === 'Escape') target.blur();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = stateRef.current;
      if (e.key === 'Escape') { if (s.confirmBulk) setConfirmBulk(false); else setOpenKey(null); return; }
      if (s.confirmBulk) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = Math.max(0, Math.min(s.rows.length - 1, s.focused + (e.key === 'ArrowDown' ? 1 : -1)));
        setFocused(next);
        if (s.openKey && s.rows[next]) setOpenKey(s.rows[next].movement_key);
      } else if (e.key === 'Enter' && s.rows[s.focused]) {
        setOpenKey(s.rows[s.focused].movement_key);
      } else if ((e.key === 'r' || e.key === 'R') && !e.shiftKey) {
        const key = s.openKey ?? s.rows[s.focused]?.movement_key;
        const row = s.rows.find(r => r.movement_key === key);
        if (row && row.review_status !== 'reviewed') { e.preventDefault(); s.review([row.movement_key], 'review'); }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const toggleRow = (row: MovementRow) => setSelected(prev => {
    const next = new Map(prev);
    if (next.has(row.movement_key)) next.delete(row.movement_key);
    else if (next.size < BULK_LIMIT) next.set(row.movement_key, displayAmount(row) ?? 0);
    else setToast(`You can select at most ${BULK_LIMIT} movements at a time`);
    return next;
  });
  const togglePage = (checked: boolean) => setSelected(prev => {
    const next = new Map(prev);
    for (const row of rows) {
      if (!checked) next.delete(row.movement_key);
      else if (next.size < BULK_LIMIT) next.set(row.movement_key, displayAmount(row) ?? 0);
    }
    return next;
  });
  const selectedTotal = [...selected.values()].reduce((a, b) => a + b, 0);

  const emptyState = (() => {
    if (tab === 'review' && (filters.status === 'unreviewed' || !filters.status) && filters.bookedMonth && !filters.q) {
      return <EmptyState icon={<CheckCircle2 size={22} />} title={`Nothing left to review for ${formatMonth(filters.bookedMonth, true)}`} body="Every movement in this month and scope has been reviewed." />;
    }
    if (tab === 'search' && !Object.keys(filters).some(k => k !== 'sort' && k !== 'page')) {
      return <EmptyState icon={<Search size={22} />} title="Search the journal" body="Type a supplier, invoice number or account to start." />;
    }
    return <EmptyState icon={<Inbox size={22} />} title="No movements match these filters" body="Try removing a filter or widening the amount range." />;
  })();

  const exportHref = `/api/bookkeeping/export.csv?${query}`;
  const tabButton = (id: Tab, label: string, icon: React.ReactNode) => (
    <button
      role="tab" aria-selected={tab === id} onClick={() => setTab(id)}
      className={`relative inline-flex items-center gap-2 px-1 pb-3 pt-1 text-sm font-medium transition-colors duration-150 ${tab === id ? 'text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'}`}
    >
      {icon}{label}
      <span className={`absolute inset-x-0 -bottom-px h-0.5 rounded-full transition-opacity duration-150 ${tab === id ? 'bg-gray-900 opacity-100 dark:bg-white' : 'opacity-0'}`} />
    </button>
  );

  return (
    <div className={`${isDark ? 'dark' : ''}`}>
      <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          <header className="flex items-center justify-between gap-4 pb-4 pt-6">
            <div className="flex min-w-0 items-center gap-3">
              <button onClick={onBack} aria-label="Back to Financial Center" className="rounded-lg p-2 text-gray-500 transition-colors duration-150 hover:bg-gray-200/60 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white"><ArrowLeft size={18} /></button>
              <div className="min-w-0">
                <div className="flex items-center gap-2.5">
                  <h1 className="text-2xl font-semibold tracking-tight">Bookkeeping</h1>
                  <span className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:border-gray-700 dark:text-gray-400"><Lock size={11} />Restricted</span>
                </div>
                <p className="text-sm text-gray-500">Season 2026/27 · journal movements and how each one reaches the management P&L</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button onClick={toggleTheme} aria-label="Toggle theme" className="rounded-lg border border-gray-200 bg-white p-2 text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800">
                {isDark ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" /></svg>
                  : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>}
              </button>
              <button onClick={onHome} aria-label="Home" className="rounded-lg border border-gray-200 bg-white p-2 text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800"><Home size={16} /></button>
            </div>
          </header>

          <nav role="tablist" className="flex gap-6 border-b border-gray-200 dark:border-gray-800">
            {tabButton('review', 'Review', <BookOpenCheck size={16} />)}
            {tabButton('search', 'Search', <Search size={16} />)}
          </nav>

          {tab === 'review' && (
              <div className="space-y-4 pt-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group" aria-label="Scope">
                    {[{ id: undefined, label: 'P&L movements' }, { id: 'all', label: 'All journal rows' }].map(o => {
                      const active = (filters.inLedger === 'all') === (o.id === 'all');
                      return (
                        <button key={o.label} onClick={() => setFilters({ ...filters, inLedger: o.id, page: undefined })} aria-pressed={active}
                          className={`rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`}>
                          {o.label}
                        </button>
                      );
                    })}
                  </div>
                  <span className="hidden text-xs text-gray-500 md:inline">Keyboard: ↑ ↓ move · Enter open · R mark reviewed · Esc close</span>
                </div>
                <ReviewProgress
                  summary={summary} loading={summaryLoading}
                  activeMonth={filters.bookedMonth} activeStatus={filters.status}
                  onMonth={m => setFilters({ ...filters, bookedMonth: m, page: undefined })}
                  onStatus={s => setFilters({ ...filters, status: s, page: undefined })}
                />
              </div>
          )}
          <div className="md:sticky top-0 z-30 -mx-4 mt-4 border-b border-gray-200/80 bg-gray-50/95 px-4 pb-4 pt-3 backdrop-blur sm:-mx-6 sm:px-6 dark:border-gray-800/80 dark:bg-gray-950/95">
            <FilterBar tab={tab} filters={filters} facets={facets} onChange={setFilters} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 tabular-nums text-gray-600 dark:text-gray-400">
              {data ? <span><span className="font-semibold text-gray-900 dark:text-white">{data.total.toLocaleString('it-IT')}</span> movement{data.total === 1 ? '' : 's'}</span> : <span className="h-4 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-800" />}
              {tab === 'search' && data && (
                <>
                  <span>Debit <span className="text-gray-900 dark:text-gray-100">{formatAmount(data.totals.debit)}</span></span>
                  <span>Credit <span className="text-gray-900 dark:text-gray-100">{formatAmount(data.totals.credit)}</span></span>
                  <span>Net <span className="font-semibold text-gray-900 dark:text-white">{formatAmount(data.totals.net)}</span></span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              {tab === 'search' && data && data.total > 0 && (
                <a href={exportHref} download className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                  title={data.total > EXPORT_LIMIT ? `Only the first ${EXPORT_LIMIT.toLocaleString('it-IT')} rows will be exported` : 'Export the current results'}>
                  <Download size={15} /> Export CSV{data.total > EXPORT_LIMIT ? ` (first ${EXPORT_LIMIT.toLocaleString('it-IT')})` : ''}
                </a>
              )}
              <Pager page={page} pages={pages} onPage={p => setFilters({ ...filters, page: p === 1 ? undefined : String(p) })} />
            </div>
          </div>

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              <p className="font-medium">{error}</p>
              <button onClick={() => setRefreshToken(t => t + 1)} className="mt-3 rounded-lg border border-red-300 px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40">Retry</button>
            </div>
          ) : (
            <MovementTable
              rows={rows} loading={loading} focusedIndex={focused} openKey={openKey}
              selectable={tab === 'review'} selected={selected} onToggle={toggleRow} onTogglePage={togglePage}
              onOpen={i => { setFocused(i); setOpenKey(rows[i]?.movement_key ?? null); }}
              empty={emptyState}
            />
          )}
          <div className="flex justify-end py-4"><Pager page={page} pages={pages} onPage={p => setFilters({ ...filters, page: p === 1 ? undefined : String(p) })} /></div>
        </div>

        {tab === 'review' && selected.size > 0 && (
          <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
            <div className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-900">
              <span className="tabular-nums"><span className="font-semibold">{selected.size}</span> selected · {formatAmount(selectedTotal)}</span>
              <button onClick={() => setSelected(new Map())} className="text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">Clear</button>
              <button onClick={() => setConfirmBulk(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 font-medium text-white transition-colors duration-150 hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                <CheckCircle2 size={15} /> Mark selected as reviewed
              </button>
            </div>
          </div>
        )}

        {confirmBulk && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-950/40 px-4" onClick={() => setConfirmBulk(false)}>
            <div role="alertdialog" aria-modal="true" onClick={e => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
              <h2 className="text-lg font-semibold">Mark {selected.size} movement{selected.size === 1 ? '' : 's'} as reviewed?</h2>
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-4 text-sm dark:bg-gray-800/60">
                <div><dt className="text-xs text-gray-500">Movements</dt><dd className="text-xl font-semibold tabular-nums">{selected.size}</dd></div>
                <div><dt className="text-xs text-gray-500">Total amount booked</dt><dd className="text-xl font-semibold tabular-nums">{formatAmount(selectedTotal)}</dd></div>
              </dl>
              <p className="mt-3 text-sm text-gray-500">Each one is recorded under your name with its current treatment. If the treatment changes later it will show as “Changed since review”.</p>
              <div className="mt-6 flex justify-end gap-2">
                <button onClick={() => setConfirmBulk(false)} className="h-9 rounded-lg px-3 text-sm font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">Cancel</button>
                <button
                  disabled={busy}
                  onClick={async () => { if (await review([...selected.keys()], 'review')) { setSelected(new Map()); setConfirmBulk(false); } }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />} Confirm
                </button>
              </div>
            </div>
          </div>
        )}

        <MovementDrawer
          movementKey={openKey} refreshToken={refreshToken} busy={busy}
          onClose={() => setOpenKey(null)}
          onReview={(key, action, comment) => { review([key], action, comment); }}
        />

        <div aria-live="polite" className={`pointer-events-none fixed left-1/2 top-5 z-[70] -translate-x-1/2 transition-all duration-150 ${toast ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'}`}>
          {toast && <div className="flex items-center gap-2 rounded-lg bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-white dark:text-gray-900"><span>{toast}</span></div>}
        </div>
      </div>
    </div>
  );
};

const EmptyState: React.FC<{ icon: React.ReactNode; title: string; body: string }> = ({ icon, title, body }) => (
  <div className="mx-auto max-w-sm">
    <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400">{icon}</div>
    <p className="font-medium text-gray-900 dark:text-gray-100">{title}</p>
    <p className="mt-1 text-sm text-gray-500">{body}</p>
  </div>
);

const Pager: React.FC<{ page: number; pages: number; onPage: (p: number) => void }> = ({ page, pages, onPage }) => (
  <div className="inline-flex items-center gap-1 text-sm tabular-nums text-gray-600 dark:text-gray-400">
    <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label="Previous page" className="rounded-lg p-1.5 transition-colors duration-150 hover:bg-gray-200/70 disabled:opacity-30 dark:hover:bg-gray-800"><ChevronLeft size={16} /></button>
    <span className="px-1">Page {page.toLocaleString('it-IT')} of {pages.toLocaleString('it-IT')}</span>
    <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label="Next page" className="rounded-lg p-1.5 transition-colors duration-150 hover:bg-gray-200/70 disabled:opacity-30 dark:hover:bg-gray-800"><ChevronRight size={16} /></button>
  </div>
);
