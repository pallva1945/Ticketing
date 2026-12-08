import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, ChevronDown, ChevronRight, Inbox, Loader2 } from 'lucide-react';
import { approveCases, bkFetch, type CaseMonth, type CaseRow } from './api';
import { CaseCard, CaseStateLine } from './CaseCard';
import type { KeyCommand } from './QuestionBlock';
import { caseState, caseTitle, neutralSummary, sectionOf, type CaseSection } from './caseText';
import { formatAmount } from '../../utils/bookkeepingFormat';
import { PublishedCancelled } from './publishedConfirm';
import type { Bk } from './useBk';

const APPROVE_LIMIT = 100;

interface Props {
  bk: Bk;
  month: string | undefined;
  focusCase: string | null;
  reportLines: string[];
  refreshToken: number;
  onChanged: (message: string) => void;
  onOpenMovement: (key: string) => void;
  onFocusCase: (key: string | null) => void;
  /** Disable the queue's keyboard handling while a drawer or dialog is open. */
  keyboardPaused: boolean;
}

/** Order inside a section: open first; decided (the decision is the approval) counts as done. */
const STATE_ORDER = { open: 0, decided: 1, done: 2 } as const;
const left = (c: CaseRow) => Number(c.n_left ?? c.n_open);
const isDone = (c: CaseRow) => caseState(c) !== 'open';

export const CasesView: React.FC<Props> = ({ bk, month, focusCase, reportLines, refreshToken, onChanged, onOpenMovement, onFocusCase, keyboardPaused }) => {
  const { t } = bk;
  const [cases, setCases] = useState<CaseRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [focused, setFocused] = useState(0);
  const [command, setCommand] = useState<KeyCommand | null>(null);
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [openRows, setOpenRows] = useState<Set<string>>(new Set());
  const [confirm, setConfirm] = useState<null | { kind: 'selected' } | { kind: 'closing' }>(null);
  const [busy, setBusy] = useState(false);
  const [showDone, setShowDone] = useState<Record<CaseSection, boolean>>({ decide: false, routine: false, closing: false });
  const cardRefs = useRef(new Map<string, HTMLDivElement | null>());

  useEffect(() => {
    if (!month) { setCases([]); return; }
    let cancelled = false;
    setError(null);
    bkFetch<{ cases: CaseRow[] }>(`/cases?month=${encodeURIComponent(month)}`)
      .then(r => { if (!cancelled) setCases(r.cases); })
      .catch(e => { if (!cancelled) { setError(e.message); setCases(null); } });
    return () => { cancelled = true; };
  }, [month, refreshToken]);
  useEffect(() => { setChecked(new Set()); setOpenRows(new Set()); }, [month]);

  const sections = useMemo(() => {
    const out: Record<CaseSection, CaseRow[]> = { decide: [], routine: [], closing: [] };
    for (const c of cases ?? []) out[sectionOf(c.opinion_kind)].push(c);
    // Server order is priority then amount; keep it, but put open work first.
    for (const k of Object.keys(out) as CaseSection[]) out[k] = out[k].map((c, i) => ({ c, i })).sort((a, b) => STATE_ORDER[caseState(a.c)] - STATE_ORDER[caseState(b.c)] || a.i - b.i).map(x => x.c);
    return out;
  }, [cases]);

  // J/K walk the doubtful cases that are still open, in queue order.
  const queue = useMemo(() => sections.decide.filter(c => caseState(c) === 'open'), [sections]);
  useEffect(() => {
    if (!focusCase || !cases) return;
    const i = queue.findIndex(c => c.case_key === focusCase);
    if (i >= 0) setFocused(i);
    const el = cardRefs.current.get(focusCase);
    if (el) el.scrollIntoView({ block: 'center' });
    else if (cases.some(c => c.case_key === focusCase)) setOpenRows(prev => new Set(prev).add(focusCase));
  }, [focusCase, cases, queue]);

  const stateRef = useRef({ queue, focused, keyboardPaused, confirm });
  stateRef.current = { queue, focused, keyboardPaused, confirm };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const s = stateRef.current;
      if (s.keyboardPaused || s.confirm || e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable)) return;
      const k = e.key.toLowerCase();
      if (k === 'j' || k === 'k') {
        if (!s.queue.length) return;
        e.preventDefault();
        const next = Math.max(0, Math.min(s.queue.length - 1, s.focused + (k === 'j' ? 1 : -1)));
        setFocused(next);
        cardRefs.current.get(s.queue[next].case_key)?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        return;
      }
      if (!s.queue.length) return;
      if (/^[1-9]$/.test(k) || k === 'o' || k === 's' || k === 'enter') {
        if (target?.tagName === 'BUTTON' && k === 'enter') return;
        e.preventDefault();
        setCommand(prev => ({ n: (prev?.n ?? 0) + 1, key: k }));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  /** Optimistic case status: approved → done, answered → decided; the reload from the server then confirms it. */
  const patchCases = useCallback((keys: Set<string>, to: 'done' | 'decided') => setCases(prev => prev && prev.map(c => {
    if (!keys.has(c.case_key)) return c;
    const n = left(c);
    return to === 'done'
      ? { ...c, n_left: 0, n_open: 0, n_reviewed: Number(c.n_reviewed ?? 0) + n }
      : { ...c, n_left: 0, n_open: 0, n_decided: Number(c.n_decided ?? 0) + n, last_decision_status: 'pending_apply' };
  })), []);
  const done = useCallback((msg: string, outcome?: 'decided', caseKey?: string) => {
    setCommand(null);
    if (outcome && caseKey) patchCases(new Set([caseKey]), 'decided');
    onChanged(msg);
  }, [onChanged, patchCases]);

  const selectedCases = (cases ?? []).filter(c => checked.has(c.case_key));
  const closingOpen = sections.closing.filter(c => caseState(c) === 'open' && left(c) > 0);
  const confirmList = confirm?.kind === 'closing' ? closingOpen : selectedCases;
  const confirmMovements = confirmList.reduce((a, c) => a + left(c), 0);
  const confirmTotal = confirmList.reduce((a, c) => a + c.amount, 0);

  const runApprove = async () => {
    if (!confirm || busy) return;
    setBusy(true);
    try {
      const keys = new Set(confirm.kind === 'closing' ? closingOpen.map(c => c.case_key) : [...checked]);
      const before = cases;
      patchCases(keys, 'done');
      const r = await approveCases(confirm.kind === 'closing' ? { closingMonth: month! } : { caseKeys: [...keys] })
        .catch(e => { setCases(before); throw e; });
      setConfirm(null); setChecked(new Set());
      onChanged(t('{c} cases approved · {n} movements reviewed', { c: r.cases, n: r.count.toLocaleString('it-IT') }));
    } catch (e: any) {
      if (e instanceof PublishedCancelled) return;
      onChanged(t(e?.message || 'Could not approve the cases'));
    } finally { setBusy(false); }
  };

  const toggleCheck = (key: string) => setChecked(prev => {
    const next = new Set(prev);
    if (next.has(key)) next.delete(key);
    else if (next.size < APPROVE_LIMIT) next.add(key);
    else onChanged(t('You can approve at most {n} cases at a time', { n: APPROVE_LIMIT }));
    return next;
  });

  if (error) return <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">{t(error)}</div>;
  if (!cases) return <div className="space-y-3 py-4">{[0, 1, 2].map(i => <div key={i} className="h-40 animate-pulse rounded-2xl bg-gray-100 dark:bg-gray-900" />)}</div>;
  if (!month || !cases.length) {
    return (
      <div className="mx-auto max-w-sm py-16 text-center">
        <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800"><Inbox size={22} /></div>
        <p className="font-medium">{t('No cases in this month')}</p>
        <p className="mt-1 text-sm text-gray-500">{t('Choose a month in the progress strip above.')}</p>
      </div>
    );
  }

  const open = (list: CaseRow[]) => list.filter(c => !isDone(c));
  const head = (id: CaseSection, title: string, list: CaseRow[], aside?: React.ReactNode) => {
    const nOpen = open(list).length;
    return (
      <div className="flex flex-wrap items-end justify-between gap-3 pb-3 pt-8">
        <div>
          <h2 className="text-base font-semibold text-gray-900 dark:text-white">{title}</h2>
          <p className="text-sm tabular-nums text-gray-500">
            {nOpen === 0 ? <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={14} />{t('All done')}</span>
              : t('{a} of {b} cases left', { a: nOpen, b: list.length })}
            {' · '}{bk.count(list.reduce((a, c) => a + left(c), 0), '1 movement left', '{n} movements left')}
          </p>
        </div>
        {aside}
      </div>
    );
  };
  const doneToggle = (id: CaseSection, list: CaseRow[]) => {
    const n = list.filter(isDone).length;
    if (!n) return null;
    return (
      <button onClick={() => setShowDone(s => ({ ...s, [id]: !s[id] }))} className="mt-2 inline-flex items-center gap-1 text-sm text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">
        {showDone[id] ? <ChevronDown size={14} /> : <ChevronRight size={14} />}{t('{n} done cases', { n })}
      </button>
    );
  };

  const listSection = (id: 'routine' | 'closing', list: CaseRow[]) => {
    const visible = list.filter(c => showDone[id] || !isDone(c));
    const selectable = visible.filter(c => caseState(c) === 'open');
    const allChecked = selectable.length > 0 && selectable.every(c => checked.has(c.case_key));
    return (
      <>
        <div className="overflow-hidden rounded-2xl border border-gray-200 bg-white dark:border-gray-800 dark:bg-gray-950">
          {selectable.length > 0 && (
            <label className="flex items-center gap-3 border-b border-gray-100 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-gray-500 dark:border-gray-800">
              <input type="checkbox" checked={allChecked} onChange={e => setChecked(prev => {
                const next = new Set(prev);
                for (const c of selectable) { if (!e.target.checked) next.delete(c.case_key); else if (next.size < APPROVE_LIMIT) next.add(c.case_key); }
                return next;
              })} className="h-4 w-4 rounded border-gray-300" />
              {t('Select all open cases in this section')}
            </label>
          )}
          {visible.map(c => {
            const state = caseState(c);
            const isOpen = openRows.has(c.case_key);
            return (
              <div key={c.case_key} ref={el => { if (isOpen) cardRefs.current.set(c.case_key, el); }} className={`border-b border-gray-100 last:border-0 dark:border-gray-800/70 ${focusCase === c.case_key ? 'bg-gray-50 dark:bg-gray-900/50' : ''}`}>
                <div className="flex items-center gap-3 px-4 py-3">
                  <input type="checkbox" aria-label={t('Select case')} disabled={state !== 'open'} checked={checked.has(c.case_key)} onChange={() => toggleCheck(c.case_key)} className="h-4 w-4 rounded border-gray-300 disabled:opacity-30" />
                  <button onClick={() => { setOpenRows(prev => { const n = new Set(prev); if (n.has(c.case_key)) n.delete(c.case_key); else n.add(c.case_key); return n; }); onFocusCase(c.case_key); }} aria-expanded={isOpen} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                    <ChevronRight size={15} className={`shrink-0 text-gray-400 transition-transform duration-150 ${isOpen ? 'rotate-90' : ''}`} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium text-gray-900 dark:text-gray-100">{caseTitle(c)}</span>
                      <span className="block truncate text-xs text-gray-500">{c.opinion?.trim() || neutralSummary(bk.lang, c)}</span>
                    </span>
                  </button>
                  <span className="hidden w-44 shrink-0 text-right md:block">{state !== 'open' ? <CaseStateLine bk={bk} c={c} compact /> : <span className="text-xs text-gray-500">{bk.count(Number(c.n_movements), '1 movement', '{n} movements')}</span>}</span>
                  <span className="w-32 shrink-0 text-right font-medium tabular-nums text-gray-900 dark:text-gray-100">{formatAmount(c.amount)}</span>
                </div>
                {isOpen && (
                  <CaseCard bare bk={bk} c={c} focused={false} reportLines={reportLines} command={null}
                    onFocus={() => undefined} onOpenMovement={onOpenMovement} onDone={(msg, o) => done(msg, o, c.case_key)} />
                )}
              </div>
            );
          })}
          {!visible.length && <p className="px-4 py-6 text-center text-sm text-gray-500">{t('Nothing left here.')}</p>}
        </div>
        {doneToggle(id, list)}
      </>
    );
  };

  return (
    <div className="pb-28">
      {head('decide', t('Needs your decision'), sections.decide,
        <span className="hidden text-xs text-gray-500 md:inline">{t('Keyboard: J/K next/previous case · 1–9 answer · O other · S split · Enter confirm')}</span>)}
      <div className="space-y-4">
        {sections.decide.filter(c => showDone.decide || !isDone(c)).map(c => {
          const qi = queue.findIndex(q => q.case_key === c.case_key);
          return (
            <CaseCard key={c.case_key} ref={el => { cardRefs.current.set(c.case_key, el); }} bk={bk} c={c}
              focused={qi >= 0 && qi === focused} reportLines={reportLines} command={qi === focused ? command : null}
              onFocus={() => { if (qi >= 0) setFocused(qi); }} onOpenMovement={onOpenMovement} onDone={(msg, o) => done(msg, o, c.case_key)} />
          );
        })}
        {!open(sections.decide).length && (
          <div className="rounded-2xl border border-dashed border-gray-200 px-6 py-8 text-center text-sm text-gray-500 dark:border-gray-800">
            <CheckCircle2 size={18} className="mx-auto mb-2 text-emerald-600" />{t('No open questions this month.')}
          </div>
        )}
      </div>
      {doneToggle('decide', sections.decide)}

      {head('routine', t('Routine — approve in bulk'), sections.routine)}
      {listSection('routine', sections.routine)}

      {head('closing', t('Accountant closing entries'), sections.closing, closingOpen.length > 0 ? (
        <button onClick={() => setConfirm({ kind: 'closing' })} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800">
          <CheckCircle2 size={15} />{t('Approve all closing entries for this month')}
        </button>
      ) : undefined)}
      {listSection('closing', sections.closing)}

      {checked.size > 0 && (
        <div className="fixed inset-x-0 bottom-5 z-30 flex justify-center px-4">
          <div className="flex items-center gap-4 rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm shadow-xl dark:border-gray-700 dark:bg-gray-900">
            <span className="tabular-nums">{t('{n} cases selected', { n: checked.size })} · {formatAmount(selectedCases.reduce((a, c) => a + c.amount, 0))}</span>
            <button onClick={() => setChecked(new Set())} className="text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">{t('Clear')}</button>
            <button onClick={() => setConfirm({ kind: 'selected' })} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 font-medium text-white transition-colors duration-150 hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
              <CheckCircle2 size={15} />{t('Approve selected')}
            </button>
          </div>
        </div>
      )}

      {confirm && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-gray-950/40 px-4" onClick={() => setConfirm(null)}>
          <div role="alertdialog" aria-modal="true" onClick={e => e.stopPropagation()} className="w-full max-w-md rounded-2xl border border-gray-200 bg-white p-6 shadow-2xl dark:border-gray-800 dark:bg-gray-900">
            <h2 className="text-lg font-semibold">{t(confirm.kind === 'closing' ? 'Approve all closing entries for {month}?' : 'Approve {n} cases?', { n: confirmList.length, month: bk.month(month, true) })}</h2>
            <dl className="mt-4 grid grid-cols-3 gap-3 rounded-xl bg-gray-50 p-4 text-sm dark:bg-gray-800/60">
              <div><dt className="text-xs text-gray-500">{t('Cases')}</dt><dd className="text-xl font-semibold tabular-nums">{confirmList.length}</dd></div>
              <div><dt className="text-xs text-gray-500">{t('Movements')}</dt><dd className="text-xl font-semibold tabular-nums">{confirmMovements.toLocaleString('it-IT')}</dd></div>
              <div><dt className="text-xs text-gray-500">{t('Total')}</dt><dd className="text-base font-semibold tabular-nums">{formatAmount(confirmTotal)}</dd></div>
            </dl>
            <p className="mt-3 text-sm text-gray-500">{t('Each open movement is recorded as reviewed under your name with its current treatment.')}</p>
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={() => setConfirm(null)} className="h-9 rounded-lg px-3 text-sm font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
              <button disabled={busy} onClick={runApprove} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />}{t('Confirm')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** Cases left this month, for the progress strip. */
export function casesLeft(months: CaseMonth[] | null, month: string | undefined) {
  const rows = (months ?? []).filter(m => m.booked_month === month);
  return { cases: rows.reduce((a, m) => a + Number(m.cases), 0), open: rows.reduce((a, m) => a + Number(m.open_cases), 0), pending: rows.reduce((a, m) => a + Number(m.pending_decisions), 0) };
}
