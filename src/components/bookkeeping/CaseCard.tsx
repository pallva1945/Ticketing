import React, { useEffect, useState } from 'react';
import { AlertOctagon, CheckCircle2, ChevronDown, Clock3, HelpCircle, History, Loader2, RotateCcw, Rows3, SplitSquareHorizontal } from 'lucide-react';
import { bkFetch, reopenCase, type CaseRow, type MovementRow } from './api';
import { DecisionActions, DecisionHistory } from './DecisionHistory';
import { PublishedCancelled } from './publishedConfirm';
import { decisionHref } from './hashState';
import { MovementTable, periodSpan } from './MovementTable';
import { QuestionBlock, type KeyCommand } from './QuestionBlock';
import { LedgerChangeSummary, parseChange } from './TreatmentForm';
import { caseState, caseTitle, caseWhat, decisionAnswer, neutralSummary } from './caseText';
import { displayAmount, formatAmount, formatDate } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

export const KindTag: React.FC<{ bk: Bk; kind: CaseRow['opinion_kind'] }> = ({ bk, kind }) => {
  if (kind === 'finding') return <span className="inline-flex h-6 items-center gap-1 rounded-full bg-red-50 px-2.5 text-xs font-medium text-red-700 ring-1 ring-inset ring-red-600/25 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-400/30"><AlertOctagon size={13} />{bk.t('Finding')}</span>;
  if (kind === 'doubt') return <span className="inline-flex h-6 items-center gap-1 rounded-full bg-amber-50 px-2.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-600/25 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-400/25"><HelpCircle size={13} />{bk.t('Doubt')}</span>;
  return null;
};

export const CaseStateLine: React.FC<{ bk: Bk; c: CaseRow; compact?: boolean }> = ({ bk, c, compact }) => {
  const { t } = bk;
  const state = caseState(c);
  if (state === 'done' && c.last_ledger === 'bk_treatments' && c.last_decision_status === 'applied' && c.last_decision_id) {
    const change = parseChange(c.last_change);
    return (
      <div className="space-y-1.5">
        <span className="inline-flex flex-wrap items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
          <CheckCircle2 size={15} />{t('Applied')} · <a href={decisionHref(c.last_decision_id)} className="underline-offset-2 hover:underline">{t('Changed in Bookkeeping')}</a>
          <span className="font-normal text-gray-500">{t('by {name} · {when}', { name: (c.last_decided_by_name || c.last_decided_by || '').split(/[\s@]/)[0], when: formatDate(c.last_applied_at ?? c.last_decided_at) })}</span>
        </span>
        {!compact && <LedgerChangeSummary bk={bk} change={change} />}
      </div>
    );
  }
  if (state === 'done') {
    const applied = c.last_decision_status === 'applied' && c.last_decision_id;
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-sm font-medium text-emerald-700 dark:text-emerald-400">
        <CheckCircle2 size={15} />
        {applied && !compact
          ? <>{t('Reviewed by {name}', { name: (c.last_decided_by_name || c.last_decided_by || '').split(/[\s@]/)[0] })} · <a href={decisionHref(c.last_decision_id!)} className="underline-offset-2 hover:underline">{t('decision applied')}</a></>
          : t('Reviewed')}
      </span>
    );
  }
  if (state === 'decided') {
    return (
      <span className="inline-flex flex-wrap items-center gap-1.5 text-sm text-sky-800 dark:text-sky-300">
        <Clock3 size={15} /><span className="font-medium">{t('Waiting to be applied by Claude')}</span>
        {!compact && <span className="text-gray-500">— {decisionAnswer(bk.lang, { chosen_option: c.last_chosen_option, free_text: c.last_free_text })}</span>}
      </span>
    );
  }
  if (c.n_reviewed > 0) return <span className="text-sm text-gray-500">{t('{a} of {b} reviewed', { a: c.n_reviewed, b: c.n_movements })}</span>;
  return null;
};

const isOpenRow = (r: MovementRow) => r.review_status === 'unreviewed' || r.review_status === 'changed_since_review';

/**
 * Movements of a case: the ones still to decide (selectable, "Take out of this
 * case") and, collapsed below, the ones already decided with their decision.
 * Reloads after every decision so taken-out movements leave the open list.
 */
const CaseMovements: React.FC<{ bk: Bk; c: CaseRow; reportLines: string[]; refreshToken: number; onOpenMovement: (key: string) => void; onDone: (msg: string) => void }> = ({ bk, c, reportLines, refreshToken, onOpenMovement, onDone }) => {
  const { t } = bk;
  const [rows, setRows] = useState<MovementRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Map<string, number>>(new Map());
  const [takingOut, setTakingOut] = useState(false);
  const [showDecided, setShowDecided] = useState(false);
  const [reload, setReload] = useState(0);
  useEffect(() => {
    let cancelled = false;
    bkFetch<{ rows: MovementRow[] }>(`/cases/${encodeURIComponent(c.case_key)}/movements`)
      .then(r => { if (!cancelled) { setRows(r.rows); setError(null); } })
      .catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [c.case_key, refreshToken, reload]);
  const open = (rows ?? []).filter(isOpenRow);
  const decided = (rows ?? []).filter(r => !isOpenRow(r));
  const toggle = (row: MovementRow) => setSelected(prev => {
    const next = new Map(prev);
    if (next.has(row.movement_key)) next.delete(row.movement_key); else next.set(row.movement_key, displayAmount(row) ?? 0);
    return next;
  });
  const total = [...selected.values()].reduce((a, b) => a + b, 0);
  const all = rows && open.length > 0 && selected.size === open.length;
  if (error) return <p className="text-sm text-red-700 dark:text-red-400">{t(error)}</p>;
  return (
    <div className="space-y-3">
      {rows && open.length === 0
        ? <p className="text-sm text-gray-600 dark:text-gray-400">{t('Every movement of this case is decided.')}</p>
        : <p className="text-sm text-gray-600 dark:text-gray-400">{t('Select the movements that are different and take them out. The rest of the case stays together.')}</p>}
      {(!rows || open.length > 0) && (
        <div className="max-h-[420px] overflow-auto rounded-lg border border-gray-200 dark:border-gray-800">
          <MovementTable
            rows={open} loading={!rows} focusedIndex={-1} openKey={null} selectable selected={selected}
            onToggle={toggle}
            onTogglePage={checked => setSelected(checked ? new Map(open.map(r => [r.movement_key, displayAmount(r) ?? 0])) : new Map())}
            onOpen={i => open[i] && onOpenMovement(open[i].movement_key)} empty={<span className="text-sm text-gray-500">—</span>} nested
          />
        </div>
      )}
      {selected.size > 0 && !takingOut && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-50 px-3 py-2 text-sm dark:bg-gray-900">
          <span className="tabular-nums">{t('{n} selected', { n: selected.size })} · {formatAmount(total)}</span>
          <button disabled={!!all} title={all ? t('Answer the case question to decide for all of them') : undefined} onClick={() => setTakingOut(true)}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-40 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
            <SplitSquareHorizontal size={15} />{t('Take out of this case')}
          </button>
        </div>
      )}
      {takingOut && (
        <div className="rounded-xl border border-gray-300 p-4 dark:border-gray-700">
          <p className="mb-3 text-xs font-medium uppercase tracking-wide text-gray-500">{t(selected.size === 1 ? 'Own decision for 1 movement' : 'Own decision for {n} movements', { n: selected.size })}</p>
          <QuestionBlock bk={bk} c={c} subset={{ keys: [...selected.keys()], total }} reportLines={reportLines}
            onCancel={() => setTakingOut(false)} onDone={msg => { setTakingOut(false); setSelected(new Map()); setShowDecided(true); setReload(x => x + 1); onDone(msg); }} />
        </div>
      )}
      {decided.length > 0 && (
        <div className="rounded-lg border border-gray-200 dark:border-gray-800">
          <button type="button" onClick={() => setShowDecided(x => !x)} aria-expanded={showDecided}
            className="flex w-full items-center justify-between px-3 py-2 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:text-gray-300 dark:hover:bg-gray-900">
            <span className="inline-flex items-center gap-1.5"><CheckCircle2 size={14} className="text-emerald-600 dark:text-emerald-400" />{t('Decided')} · {decided.length}</span>
            <ChevronDown size={14} className={`transition-transform duration-150 ${showDecided ? 'rotate-180' : ''}`} />
          </button>
          {showDecided && (
            <ul className="divide-y divide-gray-100 border-t border-gray-200 text-sm dark:divide-gray-800 dark:border-gray-800">
              {decided.map(r => {
                const id = r.review_status === 'decided' ? r.pending_decision_id : r.applied_decision_id ?? r.pending_decision_id;
                const waiting = r.review_status === 'decided';
                return (
                  <li key={r.movement_key} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2">
                    <span className="w-20 shrink-0 tabular-nums text-xs text-gray-500">{formatDate(r.movement_date)}</span>
                    <button type="button" onClick={() => onOpenMovement(r.movement_key)} className="min-w-0 flex-1 truncate text-left text-gray-800 hover:underline dark:text-gray-200">{r.description || r.movement_key}</button>
                    <span className="tabular-nums text-gray-900 dark:text-gray-100">{formatAmount(displayAmount(r) ?? 0)}</span>
                    <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${waiting ? 'bg-sky-50 text-sky-800 dark:bg-sky-500/10 dark:text-sky-300' : 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300'}`}>
                      {waiting ? <Clock3 size={11} /> : <CheckCircle2 size={11} />}
                      {id ? <a href={decisionHref(id)} className="hover:underline">{bk.v('status', r.review_status)}</a> : bk.v('status', r.review_status)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};

interface CardProps {
  bk: Bk; c: CaseRow; focused: boolean; reportLines: string[]; command: KeyCommand | null;
  onFocus: () => void; onOpenMovement: (key: string) => void;
  /** `decided` = the whole case was just answered (lets the list update it at once). */
  onDone: (msg: string, outcome?: 'decided') => void;
  /** Routine/closing: body only (header is the list row). */
  bare?: boolean;
}

/** Full case card: who, what, amount, opinion, question, and "These are not all the same". */
export const CaseCard = React.forwardRef<HTMLDivElement, CardProps>(({ bk, c, focused, reportLines, command, onFocus, onOpenMovement, onDone, bare }, ref) => {
  const { t } = bk;
  const [expanded, setExpanded] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [historyToken, setHistoryToken] = useState(0);
  const changed = (msg: string) => { setHistoryToken(x => x + 1); onDone(msg); };
  const reopen = async () => {
    setBusy(true);
    try {
      const r = await reopenCase(c.case_key, reason.trim());
      setReopening(false); setReason('');
      changed(t(r.count === 1 ? 'Reopened' : '{n} movements reopened', { n: r.count }));
    } catch (e: any) {
      if (!(e instanceof PublishedCancelled)) onDone(t(e?.message || 'Could not reopen the case'));
    } finally { setBusy(false); }
  };
  const state = caseState(c);
  const decide = c.opinion_kind === 'finding' || c.opinion_kind === 'doubt';
  const showQuestion = state === 'open' && (decide || answering);
  const outline = c.opinion_kind === 'finding' ? 'border-red-300 dark:border-red-500/50' : c.opinion_kind === 'doubt' ? 'border-amber-300 dark:border-amber-500/40' : 'border-gray-200 dark:border-gray-800';
  const opinion = c.opinion?.trim();

  const body = (
    <>
      {opinion ? (
        <div className="mt-4">
          <p className="whitespace-pre-line text-[15px] leading-6 text-gray-800 dark:text-gray-200">{opinion}</p>
          <p className="mt-1.5 text-xs text-gray-500">
            {[c.opinion_author || t('AI'), formatDate(c.opinion_written_at), c.confidence ? `${t('Confidence')}: ${bk.v('confidence', c.confidence)}` : null].filter(x => x && x !== '—').join(' · ')}
          </p>
        </div>
      ) : (
        <p className="mt-3 text-sm text-gray-600 dark:text-gray-400">{neutralSummary(bk.lang, c)}</p>
      )}
      {c.sample_descriptions && <p className="mt-2 line-clamp-2 text-xs text-gray-500"><span className="font-medium">{t('Examples')}:</span> {c.sample_descriptions}</p>}
      {c.mapping_notes && <p className="mt-1 line-clamp-2 text-xs text-gray-500"><span className="font-medium">{t('Mapping note')}:</span> {c.mapping_notes}</p>}

      {state !== 'open' && <div className="mt-4"><CaseStateLine bk={bk} c={c} /></div>}
      {state === 'open' && Number(c.n_decided ?? 0) > 0 && (
        <p className="mt-3 inline-flex items-center gap-1.5 text-sm text-sky-800 dark:text-sky-300"><Clock3 size={15} />{t('Waiting to be applied by Claude · {n}', { n: Number(c.n_decided) })}</p>
      )}
      {state === 'decided' && c.last_decision_id && (
        <DecisionActions bk={bk} caseRow={c} reportLines={reportLines} onChanged={changed}
          d={{ decision_id: c.last_decision_id, case_key: c.case_key, scope: c.last_scope ?? 'whole_case', status: 'pending_apply', chosen_option: c.last_chosen_option, free_text: c.last_free_text, split: null }} />
      )}

      {showQuestion && (
        <div className={`mt-5 rounded-xl ${decide ? 'bg-gray-50 p-4 dark:bg-gray-900/60' : 'border border-gray-200 p-4 dark:border-gray-800'}`}>
          <QuestionBlock bk={bk} c={c} reportLines={reportLines} command={focused ? command : null} onDone={msg => onDone(msg, 'decided')} onCancel={decide ? undefined : () => setAnswering(false)} />
        </div>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-4">
        <button onClick={() => setExpanded(x => !x)} aria-expanded={expanded} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors duration-150 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
          <Rows3 size={15} />{t('These are not all the same')}<ChevronDown size={14} className={`transition-transform duration-150 ${expanded ? 'rotate-180' : ''}`} />
        </button>
        {!decide && state === 'open' && !answering && (
          <button onClick={() => setAnswering(true)} className="text-sm font-medium text-gray-600 transition-colors duration-150 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">{t('Record a decision…')}</button>
        )}
        {c.n_reviewed > 0 && !reopening && (
          <button onClick={() => setReopening(true)} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors duration-150 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
            <RotateCcw size={14} />{t('Reopen case')}
          </button>
        )}
        {c.last_decision_id && (
          <button onClick={() => setShowHistory(x => !x)} aria-expanded={showHistory} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 transition-colors duration-150 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
            <History size={14} />{t('History')}<ChevronDown size={14} className={`transition-transform duration-150 ${showHistory ? 'rotate-180' : ''}`} />
          </button>
        )}
      </div>
      {reopening && (
        <div className="mt-3 flex flex-wrap items-center gap-2 rounded-lg bg-gray-50 p-3 dark:bg-gray-900">
          <input value={reason} onChange={e => setReason(e.target.value)} maxLength={1000} placeholder={t('Reason (optional)')} autoFocus
            className="h-9 min-w-[14rem] flex-1 rounded-lg border border-gray-200 bg-white px-3 text-sm outline-none focus:border-gray-400 dark:border-gray-700 dark:bg-gray-950" />
          <button onClick={() => { setReopening(false); setReason(''); }} className="h-9 rounded-lg px-3 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
          <button disabled={busy} onClick={reopen} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white disabled:opacity-50 dark:bg-white dark:text-gray-900">
            {busy ? <Loader2 size={14} className="animate-spin" /> : <RotateCcw size={14} />}{t('Reopen {n} reviewed movements', { n: c.n_reviewed })}
          </button>
        </div>
      )}
      {showHistory && (
        <div className="mt-3 rounded-lg border border-gray-200 p-4 dark:border-gray-800">
          <DecisionHistory bk={bk} target={{ case: c.case_key }} refreshToken={historyToken} caseRow={c} reportLines={reportLines} onChanged={changed} />
        </div>
      )}
      {expanded && <div className="mt-3"><CaseMovements bk={bk} c={c} reportLines={reportLines} refreshToken={historyToken} onOpenMovement={onOpenMovement} onDone={changed} /></div>}
    </>
  );

  if (bare) return <div ref={ref} className="px-4 pb-5 pl-12">{body}</div>;

  return (
    <article ref={ref} onClick={onFocus} data-case={c.case_key}
      className={`rounded-2xl border bg-white px-6 py-5 transition-shadow duration-150 dark:bg-gray-950 ${outline} ${focused ? 'shadow-[0_0_0_3px_rgba(17,24,39,0.12)] dark:shadow-[0_0_0_3px_rgba(255,255,255,0.15)]' : ''}`}>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="mb-1.5 flex flex-wrap items-center gap-2"><KindTag bk={bk} kind={c.opinion_kind} />{c.company && <span className="text-xs text-gray-500">{c.company}</span>}</div>
          <h3 className="text-lg font-semibold leading-snug text-gray-900 dark:text-white">{caseTitle(c)}</h3>
          <p className="mt-0.5 text-sm text-gray-600 dark:text-gray-400">{caseWhat(bk.lang, c)}</p>
        </div>
        <div className="text-right">
          <div className="text-xl font-semibold tabular-nums text-gray-900 dark:text-white">{formatAmount(c.amount)}</div>
          <div className="text-xs text-gray-500">
            {c.n_left != null && Number(c.n_left) > 0 && Number(c.n_left) < Number(c.n_movements)
              ? t('{a} of {b} movements still to decide', { a: Number(c.n_left), b: Number(c.n_movements) })
              : bk.count(Number(c.n_movements), '1 movement', '{n} movements')} · {periodSpan(bk, c.first_period, c.last_period)}
          </div>
        </div>
      </header>
      {body}
    </article>
  );
});
CaseCard.displayName = 'CaseCard';

export const Spinner = () => <Loader2 size={16} className="animate-spin" />;
