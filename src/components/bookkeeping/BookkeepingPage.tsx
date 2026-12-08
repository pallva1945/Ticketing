import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, BookOpenCheck, CheckCircle2, ChevronLeft, ChevronRight, Download, FileText, Home, Inbox, Layers, LineChart, Loader2, Lock, Search } from 'lucide-react';
import { CasesView, casesLeft } from './CasesView';
import { DecisionsView } from './DecisionsView';
import { InvoicesView } from './InvoicesView';
import { PreviewView } from './PreviewView';
import { useTheme } from '../../contexts/ThemeContext';
import { useLanguage } from '../../contexts/LanguageContext';
import {
  bkFetch, postReview, toQuery,
  type CaseMonth, type Facets, type FilterState, type GroupsResponse, type MovementRow, type MovementsResponse, type ReviewStatus, type SummaryResponse, type Tab,
} from './api';
import { buildHash, isBookkeepingHash, parseHash, type HashState, type ReviewView } from './hashState';
import { FilterBar } from './FilterBar';
import { MovementTable } from './MovementTable';
import { EntryGroups } from './EntryGroups';
import { MovementDrawer } from './MovementDrawer';
import { MovementDetailView } from './MovementDetail';
import { ReviewProgress, workingMonth } from './ReviewProgress';
import { WorkloadCard, WorkloadDetail, useWorkload } from './WorkloadStrip';
import { RuleBookScore } from './RuleBookScore';
import { displayAmount, formatAmount } from '../../utils/bookkeepingFormat';
import { useBk } from './useBk';
import { PublishedCancelled } from './publishedConfirm';
import { PublishedConfirmDialog } from './PublishedConfirmDialog';

const BULK_LIMIT = 200;
const EXPORT_LIMIT = 5000;

/** Review tab defaults to movements that reach the P&L; "all" is an explicit UI choice. */
function apiFilters(tab: Tab, filters: FilterState): FilterState {
  if (tab !== 'review') return filters;
  const inLedger = filters.inLedger === 'all' ? undefined : 'yes';
  return { ...filters, inLedger };
}

/** Summary counters after an optimistic review change ('decided' and 'reviewed' both count as done per month). */
export function patchSummary(sm: SummaryResponse, moved: { month: string | null; from: ReviewStatus }[], to: ReviewStatus): SummaryResponse {
  const counters = { ...sm.counters };
  const months = sm.months.map(m => ({ ...m }));
  const done = (st: ReviewStatus) => st === 'reviewed' || st === 'decided';
  for (const { month, from } of moved) {
    if (from === to) continue;
    counters[from] -= 1; counters[to] += 1;
    const m = months.find(x => x.month === month);
    if (!m) continue;
    m.reviewed += (done(to) ? 1 : 0) - (done(from) ? 1 : 0);
    if (from === 'decided') m.decided -= 1;
    if (from === 'changed_since_review') m.changed -= 1;
  }
  return { ...sm, counters, months };
}

export const BookkeepingPage: React.FC<{ onBack: () => void; onHome: () => void; dataStatus?: React.ReactNode }> = ({ onBack, onHome, dataStatus }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage } = useLanguage();
  const bk = useBk();
  const { t } = bk;
  const isDark = theme === 'dark';

  const [initial] = useState<HashState>(() => parseHash(window.location.hash));
  const [tab, setTab] = useState<Tab>(initial.tab);
  const [tabFilters, setTabFilters] = useState<Record<Tab, FilterState>>({
    review: initial.tab === 'review' ? initial.filters : {},
    search: initial.tab === 'search' ? initial.filters : {},
    invoices: initial.tab === 'invoices' ? initial.filters : {},
    preview: {},
  });
  const [group, setGroup] = useState(initial.group);
  const [view, setView] = useState<ReviewView>(initial.view);
  const [focusCase, setFocusCase] = useState<string | null>(initial.caseKey);
  const [focusDecision, setFocusDecision] = useState<string | null>(initial.decision);
  const [caseMonths, setCaseMonths] = useState<CaseMonth[] | null>(null);
  const [pageMovement, setPageMovement] = useState<string | null>(initial.movement);
  // Review opens on what is left to do unless the link carried its own filters.
  const [pendingDefault, setPendingDefault] = useState(initial.tab === 'review' && !initial.explicit && !initial.movement);
  const [showAll, setShowAll] = useState(initial.tab === 'review' && initial.explicit && !initial.filters.status && !initial.filters.bookedMonth);

  const filters = tabFilters[tab];
  const effective = apiFilters(tab, filters);
  const grouped = tab === 'search' && group;
  const query = toQuery(effective) + (grouped ? '&group=entry' : '');

  const [facets, setFacets] = useState<Facets | null>(null);
  const [summary, setSummary] = useState<SummaryResponse | null>(null);
  const [summaryLoading, setSummaryLoading] = useState(false);
  // Scope whose summary request has settled (success or failure); the default waits for it.
  const [summarySettled, setSummarySettled] = useState<string | null>(null);
  const [data, setData] = useState<MovementsResponse | GroupsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [confirmBulk, setConfirmBulk] = useState(false);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [refreshToken, setRefreshToken] = useState(0);
  const [opened, setOpened] = useState<Set<string>>(() => new Set([initial.tab]));
  useEffect(() => { setOpened(prev => (prev.has(tab) ? prev : new Set(prev).add(tab))); }, [tab]);

  const setFilters = useCallback((next: FilterState) => {
    setTabFilters(prev => ({ ...prev, [tab]: next }));
    setFocused(0);
  }, [tab]);

  // Deep links: react to hash edits while the page is open (tab, filters, movement).
  useEffect(() => {
    const onHash = () => {
      if (!isBookkeepingHash(window.location.hash)) return;
      const next = parseHash(window.location.hash);
      setPageMovement(next.movement);
      if (next.movement) return;
      setTab(next.tab);
      setGroup(next.group);
      setView(next.view);
      setFocusCase(next.caseKey);
      setFocusDecision(next.decision);
      setTabFilters(prev => ({ ...prev, [next.tab]: next.filters }));
      setPendingDefault(next.tab === 'review' && !next.explicit);
      setShowAll(next.tab === 'review' && next.explicit && !next.filters.status && !next.filters.bookedMonth);
      setOpenKey(null);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  useEffect(() => {
    if (pageMovement || pendingDefault) return;
    const hash = buildHash({ tab, filters, group, all: tab === 'review' && showAll, view, caseKey: view === 'cases' ? focusCase : null, decision: view === 'decisions' ? focusDecision : null });
    if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
  }, [tab, filters, group, showAll, pageMovement, pendingDefault, view, focusCase, focusDecision]);

  useEffect(() => { setSelected(new Map()); setOpenKey(null); }, [tab]);
  useEffect(() => { bkFetch<Facets>('/facets').then(setFacets).catch(() => setFacets(null)); }, []);
  useEffect(() => {
    if (tab !== 'review') return;
    bkFetch<{ months: CaseMonth[] }>('/cases/months').then(r => setCaseMonths(r.months)).catch(() => setCaseMonths(null));
  }, [tab, refreshToken]);
  const rowsVisible = tab === 'search' || (tab === 'review' && view === 'rows');

  const summaryScope = effective.inLedger === 'yes' ? 'yes' : 'all';
  useEffect(() => {
    if (tab !== 'review') return;
    let cancelled = false;
    setSummaryLoading(true);
    bkFetch<SummaryResponse>(`/summary?scope=${summaryScope}`)
      .then(s => { if (!cancelled) setSummary(s); })
      .catch(() => { if (!cancelled) setSummary(null); })
      .finally(() => { if (!cancelled) { setSummaryLoading(false); setSummarySettled(summaryScope); } });
    return () => { cancelled = true; };
  }, [tab, summaryScope, refreshToken]);

  const applyLeftToDo = useCallback((s: SummaryResponse | null) => {
    const wm = workingMonth(s);
    setTabFilters(prev => ({ ...prev, review: { ...prev.review, status: 'unreviewed', bookedMonth: wm, page: undefined } }));
    setShowAll(false);
    setFocused(0);
  }, []);

  useEffect(() => {
    if (!pendingDefault || tab !== 'review') return;
    if (summaryLoading || summarySettled !== summaryScope) return;
    applyLeftToDo(summary);
    setPendingDefault(false);
  }, [pendingDefault, summary, summaryLoading, summarySettled, summaryScope, tab, applyLeftToDo]);

  useEffect(() => {
    if (pendingDefault || pageMovement || !rowsVisible) return;
    let cancelled = false;
    setLoading(true);
    setError(null);
    bkFetch<MovementsResponse | GroupsResponse>(`/movements?${query}`)
      .then(d => { if (!cancelled) { setData(d); if (!d.grouped) setFocused(f => Math.min(f, Math.max(0, d.rows.length - 1))); } })
      .catch(e => { if (!cancelled) { setError(e.message); setData(null); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [query, refreshToken, pendingDefault, pageMovement, rowsVisible]);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(timer);
  }, [toast]);

  const rows: MovementRow[] = data && !data.grouped ? data.rows : [];
  const page = Number(filters.page ?? 1);
  const pages = data ? Math.max(1, Math.ceil((data.grouped ? data.groupTotal : data.total) / data.pageSize)) : 1;

  const review = useCallback(async (keys: string[], action: 'review' | 'unreview', comment = '') => {
    if (!keys.length || busy) return false;
    setBusy(true);
    // Optimistic: rows and counters change at once; the server answer (or a failure) reloads them.
    const known = new Map(rows.filter(r => keys.includes(r.movement_key)).map(r => [r.movement_key, r]));
    const next: ReviewStatus = action === 'review' ? 'reviewed' : 'unreviewed';
    const nowIso = new Date().toISOString();
    setData(d => (d && !d.grouped ? { ...d, rows: d.rows.map(r => known.has(r.movement_key) ? { ...r, review_status: next, reviewed_at: action === 'review' ? nowIso : r.reviewed_at } : r) } : d));
    setSummary(sm => sm ? patchSummary(sm, [...known.values()].map(r => ({ month: r.booked_month, from: r.review_status })), next) : sm);
    try {
      const result = await postReview(keys, action, comment);
      setToast(action === 'review'
        ? t(result.count === 1 ? '1 movement marked reviewed' : '{n} movements marked reviewed', { n: result.count })
        : t(result.count === 1 ? 'Reopened' : '{n} movements reopened', { n: result.count }));
      setRefreshToken(x => x + 1);
      return true;
    } catch (e: any) {
      setRefreshToken(x => x + 1); // undo the optimistic change
      if (e instanceof PublishedCancelled) return false;
      setToast(t(e.message || 'Could not save the review'));
      return false;
    } finally {
      setBusy(false);
    }
  }, [busy, t, rows]);

  // Keyboard: ↑/↓ move, Enter opens, R marks reviewed, Esc closes.
  const stateRef = useRef({ rows, focused, openKey, review, confirmBulk, pageMovement, rowsVisible });
  stateRef.current = { rows, focused, openKey, review, confirmBulk, pageMovement, rowsVisible };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) {
        if (e.key === 'Escape') target.blur();
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const s = stateRef.current;
      if (s.pageMovement) return;
      if (e.key === 'Escape') { if (s.confirmBulk) setConfirmBulk(false); else setOpenKey(null); return; }
      if (s.confirmBulk || !s.rowsVisible) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        if (!s.rows.length) return;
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
    else setToast(t('You can select at most {n} movements at a time', { n: BULK_LIMIT }));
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

  const wm = workingMonth(summary);
  const workload = useWorkload(wm);
  const casesMonth = filters.bookedMonth && /^\d{4}-\d{2}$/.test(filters.bookedMonth) ? filters.bookedMonth : wm;
  const casesInfo = casesLeft(caseMonths, casesMonth);
  const leftToDo = tab === 'review' && filters.status === 'unreviewed' && (filters.bookedMonth ?? undefined) === wm && !showAll;
  const emptyState = (() => {
    if (tab === 'review' && filters.status === 'unreviewed' && !filters.q) {
      return filters.bookedMonth
        ? <EmptyState tone="done" icon={<CheckCircle2 size={22} />} title={t('{month} is fully reviewed', { month: bk.month(filters.bookedMonth, true) })} body={t('Every movement in this month and scope has been reviewed.')} />
        : <EmptyState tone="done" icon={<CheckCircle2 size={22} />} title={t('Everything is reviewed')} body={t('There is nothing left to review in this scope.')} />;
    }
    if (tab === 'search' && !Object.keys(filters).some(k => k !== 'sort' && k !== 'page')) {
      return <EmptyState icon={<Search size={22} />} title={t('Search the journal')} body={t('Type a supplier, invoice number, account or any word from an explanation.')} />;
    }
    return <EmptyState icon={<Inbox size={22} />} title={t('No movements match these filters')} body={t('Try removing a filter or widening the amount range.')} />;
  })();

  const exportHref = `/api/bookkeeping/export.csv?${toQuery(effective)}`;
  const tabButton = (id: Tab, label: string, icon: React.ReactNode) => (
    <button
      role="tab" aria-selected={tab === id} onClick={() => { setTab(id); if (id === 'review' && !tabFilters.review.status && !tabFilters.review.bookedMonth && !showAll) setPendingDefault(true); }}
      className={`relative inline-flex items-center gap-2 px-1 pb-3 pt-1 text-sm font-medium transition-colors duration-150 ${tab === id ? 'text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-800 dark:hover:text-gray-300'}`}
    >
      {icon}{label}
      <span className={`absolute inset-x-0 -bottom-px h-0.5 rounded-full transition-opacity duration-150 ${tab === id ? 'bg-gray-900 opacity-100 dark:bg-white' : 'opacity-0'}`} />
    </button>
  );
  const segBtn = (active: boolean) => `rounded-md px-3 py-1.5 font-medium transition-colors duration-150 ${active ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`;
  const headerBtn = 'rounded-lg border border-gray-200 bg-white p-2 text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300 dark:hover:bg-gray-800';

  const backToList = () => { window.location.hash = buildHash({ tab, filters, group, all: tab === 'review' && showAll }); };

  const header = (
    <header className="flex items-center justify-between gap-4 pb-4 pt-6">
      <div className="flex min-w-0 items-center gap-3">
        <button onClick={pageMovement ? backToList : onBack} aria-label={t(pageMovement ? 'Back to the list' : 'Back to Financial Center')} title={t(pageMovement ? 'Back to the list' : 'Back to Financial Center')} className="rounded-lg p-2 text-gray-500 transition-colors duration-150 hover:bg-gray-200/60 hover:text-gray-900 dark:hover:bg-gray-800 dark:hover:text-white"><ArrowLeft size={18} /></button>
        <div className="min-w-0">
          <div className="flex items-center gap-2.5">
            <h1 className="text-2xl font-semibold tracking-tight">{t('Bookkeeping')}</h1>
            <span className="inline-flex items-center gap-1 rounded-full border border-gray-300 px-2 py-0.5 text-[11px] font-medium text-gray-600 dark:border-gray-700 dark:text-gray-400"><Lock size={11} />{t('Restricted')}</span>
          </div>
          <p className="text-sm text-gray-500">{t('Season 2026/27 · journal movements and how each one reaches the management P&L')}</p>
        </div>
      </div>
      <div className="flex items-center gap-2">
        <button onClick={toggleLanguage} className={`${headerBtn} px-2.5 text-xs font-medium`}>{language === 'en' ? 'IT' : 'EN'}</button>
        <button onClick={toggleTheme} aria-label={t('Toggle theme')} className={headerBtn}>
          {isDark ? <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5" /><path d="M12 1v2M12 21v2M4.22 4.22l1.42 1.42M18.36 18.36l1.42 1.42M1 12h2M21 12h2M4.22 19.78l1.42-1.42M18.36 5.64l1.42-1.42" /></svg>
            : <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" /></svg>}
        </button>
        <button onClick={onHome} aria-label={t('Home')} className={headerBtn}><Home size={16} /></button>
      </div>
    </header>
  );

  const toastEl = (
    <div aria-live="polite" className={`pointer-events-none fixed left-1/2 top-5 z-[70] -translate-x-1/2 transition-all duration-150 ${toast ? 'translate-y-0 opacity-100' : '-translate-y-2 opacity-0'}`}>
      {toast && <div className="rounded-lg bg-gray-900 px-4 py-2.5 text-sm text-white shadow-lg dark:bg-white dark:text-gray-900">{toast}</div>}
    </div>
  );

  if (pageMovement) {
    return (
      <div className={isDark ? 'dark' : ''}>
        <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
          <div className="mx-auto max-w-[960px] px-4 sm:px-6">
            {header}
            <div className="mb-8 overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950">
              <MovementDetailView
                movementKey={pageMovement} variant="page" refreshToken={refreshToken} busy={busy}
                onClose={backToList} onReview={(key, action, comment) => { review([key], action, comment); }}
                onOpenKey={key => { window.location.hash = buildHash({ tab, filters: {}, movement: key }); }}
                onToast={setToast}
                onChanged={msg => { setToast(msg); setRefreshToken(x => x + 1); }} reportLines={facets?.reportLines ?? []}
              />
            </div>
          </div>
          {toastEl}
          <PublishedConfirmDialog bk={bk} />
        </div>
      </div>
    );
  }

  return (
    <div className={isDark ? 'dark' : ''}>
      <div className="min-h-screen bg-gray-50 text-gray-900 dark:bg-gray-950 dark:text-gray-100">
        <div className="mx-auto max-w-[1440px] px-4 sm:px-6">
          {header}
          {/* Status row: data status, workload, automatic classification — 3 equal cards, stacked below 900 px. */}
          <div className="mb-4">
            <div className="grid grid-cols-1 items-stretch gap-3 min-[900px]:grid-cols-3">
              {dataStatus}
              <WorkloadCard w={workload} />
              <RuleBookScore />
            </div>
            <WorkloadDetail w={workload} />
          </div>

          <nav role="tablist" className="flex gap-6 border-b border-gray-200 dark:border-gray-800">
            {tabButton('review', t('Review'), <BookOpenCheck size={16} />)}
            {tabButton('search', t('Search'), <Search size={16} />)}
            {tabButton('invoices', t('Invoices'), <FileText size={16} />)}
            {tabButton('preview', t('Preview'), <LineChart size={16} />)}
          </nav>

          {tab === 'review' && (
            <div className="space-y-4 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-3">
                  <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group" aria-label={t('View')}>
                    {(['cases', 'rows', 'decisions'] as const).map(id => (
                      <button key={id} onClick={() => { setView(id); setOpenKey(null); }} aria-pressed={view === id} className={segBtn(view === id)}>
                        {t(id === 'cases' ? 'Cases' : id === 'rows' ? 'Rows' : 'Decisions')}
                      </button>
                    ))}
                  </div>
                  {view === 'rows' && <>
                  <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group">
                    {[{ id: undefined, label: t('P&L movements') }, { id: 'all', label: t('All journal rows') }].map(o => (
                      <button key={o.label} onClick={() => setFilters({ ...filters, inLedger: o.id, page: undefined })} aria-pressed={(filters.inLedger === 'all') === (o.id === 'all')} className={segBtn((filters.inLedger === 'all') === (o.id === 'all'))}>{o.label}</button>
                    ))}
                  </div>
                  <div className="inline-flex rounded-lg border border-gray-200 bg-white p-0.5 text-sm dark:border-gray-800 dark:bg-gray-900" role="group">
                    <button onClick={() => applyLeftToDo(summary)} aria-pressed={leftToDo} className={segBtn(leftToDo)}>{t('Left to do')}</button>
                    <button onClick={() => { setFilters({ ...filters, status: undefined, bookedMonth: undefined, page: undefined }); setShowAll(true); }} aria-pressed={showAll} className={segBtn(showAll)}>{t('Show all')}</button>
                  </div>
                  </>}
                </div>
                {view === 'rows' && <span className="hidden text-xs text-gray-500 md:inline">{t('Keyboard: ↑ ↓ move · Enter open · R mark reviewed · Esc close')}</span>}
              </div>
              {view !== 'decisions' && (
                <ReviewProgress
                  summary={summary} loading={summaryLoading}
                  activeMonth={view === 'cases' ? casesMonth : filters.bookedMonth} activeStatus={view === 'cases' ? undefined : filters.status}
                  onMonth={m => { setShowAll(false); setFocusCase(null); setFilters({ ...filters, bookedMonth: m ?? (view === 'cases' ? casesMonth : undefined), page: undefined }); }}
                  onStatus={s => { setShowAll(false); setView('rows'); setFilters({ ...filters, status: s, page: undefined }); }}
                />
              )}
              {view === 'cases' && casesMonth && (
                <p className="text-sm tabular-nums text-gray-600 dark:text-gray-400">
                  <span className="font-medium text-gray-900 dark:text-white">{bk.month(casesMonth, true)}</span>
                  {' · '}{t('{a} of {b} cases left', { a: casesInfo.open, b: casesInfo.cases })}
                  {casesInfo.pending > 0 && <> · {t('{n} waiting to be applied by Claude', { n: casesInfo.pending })}</>}
                </p>
              )}
            </div>
          )}
          {tab === 'review' && view === 'cases' && (
            <CasesView
              bk={bk} month={casesMonth} focusCase={focusCase} reportLines={facets?.reportLines ?? []} refreshToken={refreshToken}
              onChanged={msg => { setToast(msg); setRefreshToken(x => x + 1); }}
              onOpenMovement={setOpenKey} onFocusCase={setFocusCase} keyboardPaused={!!openKey}
            />
          )}
          {tab === 'review' && view === 'decisions' && (
            <DecisionsView bk={bk} refreshToken={refreshToken} focusDecision={focusDecision} onFocusDecision={setFocusDecision}
              reportLines={facets?.reportLines ?? []} onChanged={msg => { setToast(msg); setRefreshToken(x => x + 1); }} />
          )}
          {/* Loaded the first time the tab is opened, then kept mounted (hidden) while the page is open. */}
          {(opened.has('invoices') || tab === 'invoices') && <div hidden={tab !== 'invoices'}><InvoicesView bk={bk} filters={tabFilters.invoices} onFilters={setFilters} /></div>}
          {(opened.has('preview') || tab === 'preview') && <div hidden={tab !== 'preview'}><PreviewView bk={bk} /></div>}
          {rowsVisible && <>
          <div className="top-0 z-30 -mx-4 mt-4 border-b border-gray-200/80 bg-gray-50/95 px-4 pb-4 pt-3 backdrop-blur sm:-mx-6 sm:px-6 md:sticky dark:border-gray-800/80 dark:bg-gray-950/95">
            <FilterBar
              tab={tab} filters={filters} facets={facets}
              onChange={next => { if (tab === 'review') setShowAll(false); setFilters(next); }}
              extra={tab === 'search' ? (
                <button onClick={() => { setGroup(g => !g); setFilters({ ...filters, page: undefined }); }} aria-pressed={group}
                  className={`inline-flex h-9 items-center gap-2 rounded-lg border px-3 text-sm font-medium transition-colors duration-150 ${group ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900' : 'border-gray-200 bg-white text-gray-700 hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300'}`}>
                  <Layers size={15} /> {t('Group by entry')}
                </button>
              ) : undefined}
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <div className="flex flex-wrap items-baseline gap-x-5 gap-y-1 tabular-nums text-gray-600 dark:text-gray-400">
              {data && !loading ? (
                <span>
                  <span className="font-semibold text-gray-900 dark:text-white">{bk.count(data.total, '1 movement', '{n} movements')}</span>
                  {data.grouped && <span> · {t('{n} entries', { n: data.groupTotal.toLocaleString('it-IT') })}</span>}
                </span>
              ) : <span className="h-4 w-24 animate-pulse rounded bg-gray-200 dark:bg-gray-800" />}
              {tab === 'search' && data && !loading && (
                <>
                  <span>{t('Debit')} <span className="text-gray-900 dark:text-gray-100">{formatAmount(data.totals.debit)}</span></span>
                  <span>{t('Credit')} <span className="text-gray-900 dark:text-gray-100">{formatAmount(data.totals.credit)}</span></span>
                  <span>{t('Net')} <span className="font-semibold text-gray-900 dark:text-white">{formatAmount(data.totals.net)}</span></span>
                </>
              )}
            </div>
            <div className="flex items-center gap-2">
              {tab === 'search' && data && data.total > 0 && (
                <a href={exportHref} download className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800"
                  title={data.total > EXPORT_LIMIT ? t('Only the first {n} rows will be exported', { n: EXPORT_LIMIT.toLocaleString('it-IT') }) : t('Export the current results')}>
                  <Download size={15} /> {t('Export CSV')}{data.total > EXPORT_LIMIT ? ` ${t('(first {n})', { n: EXPORT_LIMIT.toLocaleString('it-IT') })}` : ''}
                </a>
              )}
              <Pager page={page} pages={pages} onPage={p => setFilters({ ...filters, page: p === 1 ? undefined : String(p) })} />
            </div>
          </div>

          {error ? (
            <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">
              <p className="font-medium">{t(error)}</p>
              <button onClick={() => setRefreshToken(x => x + 1)} className="mt-3 rounded-lg border border-red-300 px-3 py-1.5 text-sm transition-colors duration-150 hover:bg-red-100 dark:border-red-800 dark:hover:bg-red-900/40">{t('Retry')}</button>
            </div>
          ) : grouped ? (
            <EntryGroups
              groups={data?.grouped ? data.groups : []} loading={loading || pendingDefault || !data?.grouped}
              filters={effective} openKey={openKey} onOpenKey={setOpenKey} empty={emptyState}
            />
          ) : (
            <MovementTable
              rows={rows} loading={loading || pendingDefault} focusedIndex={focused} openKey={openKey}
              selectable={tab === 'review'} selected={selected} onToggle={toggleRow} onTogglePage={togglePage}
              onOpen={i => { setFocused(i); setOpenKey(rows[i]?.movement_key ?? null); }}
              empty={emptyState}
            />
          )}
          <div className="flex justify-end py-4"><Pager page={page} pages={pages} onPage={p => setFilters({ ...filters, page: p === 1 ? undefined : String(p) })} /></div>
          </>}
        </div>

        {tab === 'review' && rowsVisible && selected.size > 0 && (
          <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
            <div className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-900">
              <span className="tabular-nums">{t('{n} selected', { n: selected.size })} · {formatAmount(selectedTotal)}</span>
              <button onClick={() => setSelected(new Map())} className="text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">{t('Clear')}</button>
              <button onClick={() => setConfirmBulk(true)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 font-medium text-white transition-colors duration-150 hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                <CheckCircle2 size={15} /> {t('Mark selected as reviewed')}
              </button>
            </div>
          </div>
        )}

        {confirmBulk && (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-950/40 px-4" onClick={() => setConfirmBulk(false)}>
            <div role="alertdialog" aria-modal="true" onClick={e => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
              <h2 className="text-lg font-semibold">{t(selected.size === 1 ? 'Mark 1 movement as reviewed?' : 'Mark {n} movements as reviewed?', { n: selected.size })}</h2>
              <dl className="mt-4 grid grid-cols-2 gap-3 rounded-xl bg-gray-50 p-4 text-sm dark:bg-gray-800/60">
                <div><dt className="text-xs text-gray-500">{t('Movements')}</dt><dd className="text-xl font-semibold tabular-nums">{selected.size}</dd></div>
                <div><dt className="text-xs text-gray-500">{t('Total amount booked')}</dt><dd className="text-xl font-semibold tabular-nums">{formatAmount(selectedTotal)}</dd></div>
              </dl>
              <p className="mt-3 text-sm text-gray-500">{t('Each one is recorded under your name with its current treatment. If the treatment changes later it will show as “Changed since review”.')}</p>
              <div className="mt-6 flex justify-end gap-2">
                <button onClick={() => setConfirmBulk(false)} className="h-9 rounded-lg px-3 text-sm font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
                <button
                  disabled={busy}
                  onClick={async () => { if (await review([...selected.keys()], 'review')) { setSelected(new Map()); setConfirmBulk(false); } }}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200"
                >
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />} {t('Confirm')}
                </button>
              </div>
            </div>
          </div>
        )}

        <MovementDrawer
          movementKey={openKey} refreshToken={refreshToken} busy={busy}
          onClose={() => setOpenKey(null)}
          onReview={(key, action, comment) => { review([key], action, comment); }}
          onOpenKey={setOpenKey} onToast={setToast}
          onChanged={msg => { setToast(msg); setRefreshToken(x => x + 1); }} reportLines={facets?.reportLines ?? []}
        />
        <PublishedConfirmDialog bk={bk} />
        {toastEl}
      </div>
    </div>
  );
};

const EmptyState: React.FC<{ icon: React.ReactNode; title: string; body: string; tone?: 'done' }> = ({ icon, title, body, tone }) => (
  <div className="mx-auto max-w-sm">
    <div className={`mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full ${tone === 'done' ? 'bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-400' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}>{icon}</div>
    <p className="font-medium text-gray-900 dark:text-gray-100">{title}</p>
    <p className="mt-1 text-sm text-gray-500">{body}</p>
  </div>
);

const Pager: React.FC<{ page: number; pages: number; onPage: (p: number) => void }> = ({ page, pages, onPage }) => {
  const { t } = useBk();
  return (
    <div className="inline-flex items-center gap-1 text-sm tabular-nums text-gray-600 dark:text-gray-400">
      <button disabled={page <= 1} onClick={() => onPage(page - 1)} aria-label={t('Previous page')} className="rounded-lg p-1.5 transition-colors duration-150 hover:bg-gray-200/70 disabled:opacity-30 dark:hover:bg-gray-800"><ChevronLeft size={16} /></button>
      <span className="px-1">{t('Page {a} of {b}', { a: page.toLocaleString('it-IT'), b: pages.toLocaleString('it-IT') })}</span>
      <button disabled={page >= pages} onClick={() => onPage(page + 1)} aria-label={t('Next page')} className="rounded-lg p-1.5 transition-colors duration-150 hover:bg-gray-200/70 disabled:opacity-30 dark:hover:bg-gray-800"><ChevronRight size={16} /></button>
    </div>
  );
};
