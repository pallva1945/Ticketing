import React, { useEffect, useMemo, useState } from 'react';
import { History, Loader2, PencilLine, RotateCcw, Undo2 } from 'lucide-react';
import { bkFetch, decisionHistory, withdrawDecision, type CaseRow, type DecisionHistoryRow, type DecisionStatus, type MovementRow } from './api';
import { DecisionChip } from './DecisionChip';
import { QuestionBlock } from './QuestionBlock';
import { LedgerChangeSummary, isLedgerDecision, parseChange } from './TreatmentForm';
import { SCOPE_LABEL, decisionAnswer } from './caseText';
import { PublishedCancelled } from './publishedConfirm';
import { displayAmount, formatDateTime } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

/** The latest row of a decision, as far as the actions need it. */
export interface DecisionLike {
  decision_id: string; case_key: string | null; from_case?: string | null; scope: string; status: DecisionStatus;
  chosen_option: string | null; free_text: string | null; split: string | null; proposed_treatment?: string | null;
  movement_keys?: string[] | null;
}

const short = (id: string | null | undefined) => (id ? id.slice(0, 8) : '');
const link = 'inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white';

/**
 * "Change this decision" (new decision that supersedes it, pre-filled) and
 * "Withdraw" (pending) / "Put it back as before" (applied: a new revert decision).
 * Old rows are never edited.
 */
export const DecisionActions: React.FC<{
  bk: Bk; d: DecisionLike; caseRow?: CaseRow | null; reportLines: string[]; onChanged: (msg: string) => void; align?: 'start' | 'end';
}> = ({ bk, d, caseRow, reportLines, onChanged, align = 'start' }) => {
  const { t } = bk;
  const [mode, setMode] = useState<null | 'withdraw' | 'change'>(null);
  const [busy, setBusy] = useState(false);
  const [theCase, setTheCase] = useState<CaseRow | null>(caseRow ?? null);
  const [subset, setSubset] = useState<{ keys: string[]; total: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [full, setFull] = useState<DecisionLike | null>(null);
  const caseKey = d.case_key ?? d.from_case ?? null;
  const isSubset = d.scope === 'this_movement' || d.scope === 'selected_movements';

  if (d.status === 'withdrawn') return null;

  const openChange = async () => {
    setError(null); setBusy(true);
    try {
      if (!caseKey) throw new Error('This decision has no case to answer again');
      const c = theCase && theCase.case_key === caseKey ? theCase : (await bkFetch<{ case: CaseRow }>(`/cases/${encodeURIComponent(caseKey)}`)).case;
      // The first row of the decision carries the full answer (split, timing, movements).
      const rows = (await decisionHistory({ decision: d.decision_id })).history.filter(r => r.decision_id === d.decision_id);
      const first = rows.sort((a, b) => String(a.decided_at).localeCompare(String(b.decided_at)))[0];
      if (first) setFull({ ...d, chosen_option: first.chosen_option, free_text: first.free_text, split: first.split, proposed_treatment: first.proposed_treatment, movement_keys: first.movement_keys, scope: first.scope });
      setTheCase(c);
      if (isSubset) {
        const keys = first?.movement_keys ?? d.movement_keys ?? [];
        const rows = (await bkFetch<{ rows: MovementRow[] }>(`/cases/${encodeURIComponent(caseKey)}/movements`)).rows;
        const total = rows.filter(r => keys.includes(r.movement_key)).reduce((a, r) => a + (displayAmount(r) ?? 0), 0);
        setSubset({ keys, total });
      } else setSubset(null);
      setMode('change');
    } catch (e: any) { setError(e?.message || 'Could not open the decision'); }
    finally { setBusy(false); }
  };

  const withdraw = async () => {
    setBusy(true); setError(null);
    try {
      const r = await withdrawDecision(d.decision_id);
      setMode(null);
      onChanged(t(r.applied ? 'Put back as it was in the ledger' : r.reverted ? 'Asked to put it back as it was before' : 'Decision withdrawn'));
    } catch (e: any) {
      if (!(e instanceof PublishedCancelled)) setError(e?.message || 'Could not undo the decision');
    } finally { setBusy(false); }
  };

  const applied = d.status === 'applied';
  const ledger = applied && isLedgerDecision(d.proposed_treatment);
  return (
    <div className={`mt-2 ${align === 'end' ? 'text-right' : ''}`}>
      {mode === null && (
        <div className={`flex flex-wrap gap-1 ${align === 'end' ? 'justify-end' : ''}`}>
          <button disabled={busy || !caseKey} onClick={openChange} className={link}>{busy ? <Loader2 size={13} className="animate-spin" /> : <PencilLine size={13} />}{t('Change this decision')}</button>
          <button disabled={busy} onClick={() => setMode('withdraw')} className={link}>{applied ? <RotateCcw size={13} /> : <Undo2 size={13} />}{t(applied ? 'Put it back as before' : 'Withdraw')}</button>
        </div>
      )}
      {mode === 'withdraw' && (
        <div className={`flex flex-wrap items-center gap-2 text-xs ${align === 'end' ? 'justify-end' : ''}`}>
          <span className="text-gray-600 dark:text-gray-400">{t(ledger ? 'The ledger goes back to how it was before this decision; both stay in the history.' : applied ? 'A new decision will ask the bookkeeping to undo this one.' : 'The decision will be withdrawn; it stays in the history.')}</span>
          <button onClick={() => setMode(null)} className="h-7 rounded-md px-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
          <button disabled={busy} onClick={withdraw} className="inline-flex h-7 items-center gap-1 rounded-md bg-gray-900 px-2.5 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-gray-900">
            {busy && <Loader2 size={12} className="animate-spin" />}{t(applied ? 'Put it back as before' : 'Withdraw')}
          </button>
        </div>
      )}
      {mode === 'change' && theCase && (
        <div className="mt-2 rounded-xl border border-gray-300 p-4 text-left dark:border-gray-700">
          <QuestionBlock bk={bk} c={theCase} subset={subset} reportLines={reportLines} previous={{ ...(full ?? d), proposed_treatment: (full ?? d).proposed_treatment ?? null }}
            onCancel={() => setMode(null)} onDone={msg => { setMode(null); onChanged(msg); }} />
        </div>
      )}
      {error && <p className="mt-1 text-xs text-red-700 dark:text-red-400">{t(error)}</p>}
    </div>
  );
};

/** One line per appended row: who did what and when. */
function eventLine(bk: Bk, r: DecisionHistoryRow, first: boolean): string {
  const who = r.decided_by_name || r.decided_by || '';
  const when = formatDateTime(r.decided_at);
  if (first) return bk.t('Decided by {name} · {when}', { name: who, when });
  if (r.status === 'applied') return bk.t('Applied · {when}', { when: formatDateTime(r.applied_at ?? r.decided_at) });
  if (r.status === 'needs_info') return bk.t('The bookkeeping asked for more information · {when}', { when });
  if (r.status === 'withdrawn') return bk.t('Withdrawn by {name} · {when}', { name: who, when });
  return `${bk.t('Waiting to be applied by Claude')} · ${when}`;
}

/** Full history, newest first: case card, movement drawer and Decisions view. */
export const DecisionHistory: React.FC<{
  bk: Bk; target: { case?: string; movement?: string; decision?: string }; refreshToken: number;
  caseRow?: CaseRow | null; reportLines: string[]; onChanged: (msg: string) => void; actions?: boolean;
}> = ({ bk, target, refreshToken, caseRow, reportLines, onChanged, actions = true }) => {
  const { t } = bk;
  const [rows, setRows] = useState<DecisionHistoryRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const targetKey = JSON.stringify(target);
  useEffect(() => {
    let cancelled = false;
    setError(null);
    decisionHistory(target).then(r => { if (!cancelled) setRows(r.history); }).catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetKey, refreshToken]);

  // Decisions newest first (by their latest row); each with its rows oldest → newest.
  const decisions = useMemo(() => {
    const by = new Map<string, DecisionHistoryRow[]>();
    for (const r of rows ?? []) by.set(r.decision_id, [...(by.get(r.decision_id) ?? []), r]);
    return [...by.values()].map(list => {
      const asc = [...list].sort((a, b) => String(a.decided_at).localeCompare(String(b.decided_at)));
      return { first: asc[0], latest: asc[asc.length - 1], asc };
    }).sort((a, b) => String(b.latest.decided_at).localeCompare(String(a.latest.decided_at)));
  }, [rows]);
  const replacedBy = useMemo(() => {
    const m = new Map<string, string>();
    for (const d of decisions) { if (d.first.supersedes) m.set(d.first.supersedes, d.first.decision_id); if (d.first.revert_of) m.set(d.first.revert_of, d.first.decision_id); }
    return m;
  }, [decisions]);

  if (error) return <p className="text-sm text-red-700 dark:text-red-400">{t(error)}</p>;
  if (!rows) return <div className="h-10 animate-pulse rounded-lg bg-gray-100 dark:bg-gray-900" />;
  if (!decisions.length) return <p className="text-sm text-gray-500">{t('No decisions yet.')}</p>;

  return (
    <ol className="space-y-4">
      {decisions.map(({ first, latest, asc }) => (
        <li key={first.decision_id} id={`decision-${first.decision_id}`} className="flex gap-3 text-sm">
          <History size={14} className="mt-1 flex-none text-gray-400" aria-hidden />
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DecisionChip bk={bk} status={latest.status} />
              <span className="text-gray-900 dark:text-gray-100">{first.revert_of ? t('Put it back as it was before') : decisionAnswer(bk.lang, first)}</span>
            </div>
            <p className="mt-0.5 text-xs text-gray-500">
              {[t(SCOPE_LABEL[first.scope] ?? first.scope), first.n_movements ? bk.count(Number(first.n_movements), '1 movement', '{n} movements') : null, `#${short(first.decision_id)}`].filter(Boolean).join(' · ')}
            </p>
            {isLedgerDecision(first.proposed_treatment) && (
              <div className="mt-1.5 rounded-lg bg-emerald-50/60 px-2.5 py-2 dark:bg-emerald-500/5">
                <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                  {t('Changed in Bookkeeping')} · {first.decided_by_name || first.decided_by} · {formatDateTime(first.applied_at ?? first.decided_at)}
                </p>
                <div className="mt-1"><LedgerChangeSummary bk={bk} change={parseChange(first.proposed_treatment)} /></div>
              </div>
            )}
            {first.supersedes && <p className="mt-0.5 text-xs text-gray-500">{t('Replaces decision #{id}', { id: short(first.supersedes) })}</p>}
            {first.revert_of && <p className="mt-0.5 text-xs text-gray-500">{t('Undoes decision #{id}', { id: short(first.revert_of) })}</p>}
            {replacedBy.has(first.decision_id) && <p className="mt-0.5 text-xs text-gray-500">{t('Replaced by decision #{id}', { id: short(replacedBy.get(first.decision_id)) })}</p>}
            <ul className="mt-1.5 space-y-0.5 border-l border-gray-200 pl-3 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-400">
              {[...asc].reverse().map((r, i) => (
                <li key={i}>
                  <span className="tabular-nums">{eventLine(bk, r, r === asc[0])}</span>
                  {r !== asc[0] && r.applied_note && <span className="text-gray-500"> — {r.applied_note}</span>}
                </li>
              ))}
            </ul>
            {actions && !replacedBy.has(first.decision_id) && (
              <DecisionActions bk={bk} caseRow={caseRow} reportLines={reportLines} onChanged={onChanged}
                d={{ ...latest, split: first.split, chosen_option: first.chosen_option, free_text: first.free_text, proposed_treatment: first.proposed_treatment, movement_keys: first.movement_keys ?? null }} />
            )}
          </div>
        </li>
      ))}
    </ol>
  );
};
