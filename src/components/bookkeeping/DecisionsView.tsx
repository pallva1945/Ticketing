import React, { useEffect, useState } from 'react';
import { ArrowLeft, Inbox, Layers, Loader2, Undo2 } from 'lucide-react';
import { bkFetch, undoBatch, type DecisionLogRow, type DecisionStatus, type ReviewBatch } from './api';
import { DecisionChip } from './DecisionChip';
import { DecisionActions, DecisionHistory } from './DecisionHistory';
import { DECISION_STATUS_LABEL, SCOPE_LABEL, decisionAnswer } from './caseText';
import { caseHref, decisionHref } from './hashState';
import { PublishedCancelled } from './publishedConfirm';
import { formatDateTime } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

export { DecisionChip };

const FILTERS: (DecisionStatus | 'all')[] = ['all', 'pending_apply', 'needs_info', 'applied', 'withdrawn'];
const short = (id: string | null | undefined) => (id ? id.slice(0, 8) : '');

interface Props {
  bk: Bk; refreshToken: number; reportLines: string[];
  focusDecision: string | null; onFocusDecision: (id: string | null) => void;
  onChanged: (msg: string) => void;
}

/** Bulk approvals (routine/closing, or many rows at once), each undoable as a whole. */
const Batches: React.FC<{ bk: Bk; refreshToken: number; onChanged: (msg: string) => void }> = ({ bk, refreshToken, onChanged }) => {
  const { t } = bk;
  const [rows, setRows] = useState<ReviewBatch[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    bkFetch<{ batches: ReviewBatch[] }>('/reviews/batches')
      .then(r => { if (!cancelled) setRows(r.batches); })
      .catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [refreshToken]);

  const undo = async (id: string) => {
    setBusy(id);
    try {
      const r = await undoBatch(id);
      setConfirmId(null);
      onChanged(t(r.count === 1 ? 'Reopened' : '{n} movements reopened', { n: r.count }));
    } catch (e: any) {
      if (!(e instanceof PublishedCancelled)) onChanged(t(e?.message || 'Could not undo the batch'));
    } finally { setBusy(null); }
  };

  if (error) return <p className="text-sm text-red-700 dark:text-red-400">{t(error)}</p>;
  if (!rows) return <div className="h-12 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />;
  if (!rows.length) return <p className="text-sm text-gray-500">{t('No bulk approvals yet.')}</p>;
  return (
    <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-950">
      {rows.map(b => (
        <li key={b.batch_id} className="flex flex-wrap items-center gap-4 px-5 py-3 text-sm">
          <Layers size={15} className="text-gray-400" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="text-gray-900 dark:text-gray-100">
              {bk.count(Number(b.n), '1 movement', '{n} movements')}
              {(b.months ?? []).length > 0 && <span className="text-gray-500"> · {(b.months ?? []).map(m => bk.month(m)).join(', ')}</span>}
            </p>
            <p className="text-xs text-gray-500">
              {[b.reviewer_name || b.reviewed_by, formatDateTime(b.reviewed_at), `#${short(b.batch_id)}`].filter(Boolean).join(' · ')}
              {Number(b.n_active) < Number(b.n) && <> · {t('{n} still reviewed', { n: Number(b.n_active) })}</>}
            </p>
          </div>
          {Number(b.n_active) > 0 ? (
            confirmId === b.batch_id ? (
              <div className="flex items-center gap-2 text-xs">
                <span className="text-gray-600 dark:text-gray-400">{t('{n} movements go back to do.', { n: Number(b.n_active) })}</span>
                <button onClick={() => setConfirmId(null)} className="h-7 rounded-md px-2 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
                <button disabled={busy === b.batch_id} onClick={() => undo(b.batch_id)} className="inline-flex h-7 items-center gap-1 rounded-md bg-gray-900 px-2.5 font-medium text-white disabled:opacity-50 dark:bg-white dark:text-gray-900">
                  {busy === b.batch_id && <Loader2 size={12} className="animate-spin" />}{t('Undo this batch')}
                </button>
              </div>
            ) : (
              <button onClick={() => setConfirmId(b.batch_id)} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white">
                <Undo2 size={13} />{t('Undo this batch')}
              </button>
            )
          ) : <span className="text-xs text-gray-500">{t('Already reopened')}</span>}
        </li>
      ))}
    </ul>
  );
};

export const DecisionsView: React.FC<Props> = ({ bk, refreshToken, reportLines, focusDecision, onFocusDecision, onChanged }) => {
  const { t } = bk;
  const [filter, setFilter] = useState<DecisionStatus | 'all'>('all');
  const [rows, setRows] = useState<DecisionLogRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (focusDecision) return;
    let cancelled = false;
    setRows(null); setError(null);
    bkFetch<{ decisions: DecisionLogRow[] }>(`/decisions${filter === 'all' ? '' : `?status=${filter}`}`)
      .then(r => { if (!cancelled) setRows(r.decisions); })
      .catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [filter, refreshToken, focusDecision]);

  if (focusDecision) {
    return (
      <div className="space-y-4 pb-16 pt-6">
        <a href={decisionHref('')} onClick={e => { e.preventDefault(); onFocusDecision(null); }} className="inline-flex items-center gap-1.5 text-sm font-medium text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white">
          <ArrowLeft size={15} />{t('All decisions')}
        </a>
        <div className="rounded-2xl border border-gray-200 bg-white p-5 dark:border-gray-800 dark:bg-gray-950">
          <h2 className="mb-4 text-base font-semibold">{t('Decision #{id} and its history', { id: short(focusDecision) })}</h2>
          <DecisionHistory bk={bk} target={{ decision: focusDecision }} refreshToken={refreshToken} reportLines={reportLines} onChanged={onChanged} />
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-16 pt-6">
      <div className="flex flex-wrap gap-2">
        {FILTERS.map(f => (
          <button key={f} onClick={() => setFilter(f)} aria-pressed={filter === f}
            className={`h-8 rounded-full px-3 text-sm font-medium transition-colors duration-150 ${filter === f ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'bg-white text-gray-600 ring-1 ring-inset ring-gray-200 hover:text-gray-900 dark:bg-gray-900 dark:text-gray-400 dark:ring-gray-800'}`}>
            {f === 'all' ? t('All') : t(DECISION_STATUS_LABEL[f])}
          </button>
        ))}
      </div>
      {error && <div className="rounded-xl border border-red-200 bg-red-50 px-6 py-6 text-center text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/30 dark:text-red-300">{t(error)}</div>}
      {!rows && !error && <div className="space-y-2">{[0, 1, 2, 3].map(i => <div key={i} className="h-16 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />)}</div>}
      {rows && !rows.length && (
        <div className="mx-auto max-w-sm py-14 text-center">
          <div className="mx-auto mb-3 flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-gray-800"><Inbox size={22} /></div>
          <p className="font-medium">{t('No decisions yet')}</p>
          <p className="mt-1 text-sm text-gray-500">{t('Answers you give in Cases appear here, newest first.')}</p>
        </div>
      )}
      {rows && rows.length > 0 && (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-2xl border border-gray-200 bg-white dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-950">
          {rows.map(d => (
            <li key={d.decision_id} className="flex flex-wrap items-start gap-4 px-5 py-4">
              <div className="w-40 shrink-0"><DecisionChip bk={bk} status={d.status} /></div>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-gray-900 dark:text-gray-100">
                  {d.case_key ? <a href={caseHref(d.case_key, d.booked_month)} className="hover:underline">{d.counterparty || d.account_name || d.xero_account || t('Case')}</a> : t('Movement taken out of a case')}
                </p>
                {d.question && <p className="mt-0.5 text-sm text-gray-500">{d.question}</p>}
                <p className="mt-1 text-sm text-gray-800 dark:text-gray-200">{d.revert_of ? t('Put it back as it was before') : decisionAnswer(bk.lang, d)}</p>
                <p className="mt-1 text-xs text-gray-500">
                  {[t(SCOPE_LABEL[d.scope] ?? d.scope), d.n_movements ? bk.count(Number(d.n_movements), '1 movement', '{n} movements') : null, d.booked_month ? bk.month(d.booked_month) : null].filter(Boolean).join(' · ')}
                </p>
                {d.supersedes && <p className="mt-0.5 text-xs text-gray-500"><a href={decisionHref(d.supersedes)} className="hover:underline">{t('Replaces decision #{id}', { id: short(d.supersedes) })}</a></p>}
                {d.revert_of && <p className="mt-0.5 text-xs text-gray-500"><a href={decisionHref(d.revert_of)} className="hover:underline">{t('Undoes decision #{id}', { id: short(d.revert_of) })}</a></p>}
                {d.applied_note && d.status !== 'pending_apply' && <p className="mt-1 text-xs text-gray-600 dark:text-gray-400">{d.applied_note}</p>}
                <a href={decisionHref(d.decision_id)} className="mt-1 inline-block text-xs font-medium text-gray-500 hover:text-gray-900 hover:underline dark:hover:text-white">{t('Full history')}</a>
              </div>
              <div className="text-right text-xs text-gray-500">
                <div>{d.decided_by_name || d.decided_by}</div>
                <div className="tabular-nums">{formatDateTime(d.decided_at)}</div>
                <DecisionActions bk={bk} align="end" reportLines={reportLines} onChanged={onChanged}
                  d={{ decision_id: d.decision_id, case_key: d.case_key, from_case: d.from_case, scope: d.scope, status: d.status, chosen_option: d.chosen_option, free_text: d.free_text, split: d.split, proposed_treatment: d.proposed_treatment, movement_keys: d.movement_keys ?? null }} />
              </div>
            </li>
          ))}
        </ul>
      )}

      <div className="pt-6">
        <h2 className="text-base font-semibold text-gray-900 dark:text-white">{t('Bulk approvals')}</h2>
        <p className="mb-3 text-sm text-gray-500">{t('Each bulk approval can be undone as a whole: its movements go back to do.')}</p>
        <Batches bk={bk} refreshToken={refreshToken} onChanged={onChanged} />
      </div>
    </div>
  );
};
