import React, { useEffect, useState } from 'react';
import { CheckCircle2, Loader2, Lock, PencilLine, Undo2, X } from 'lucide-react';
import { bkFetch, type MovementRow, type ReviewEntry, type TreatmentLine } from './api';
import { StatusChip } from './StatusChip';
import { displayAmount, formatAmount, formatDate, formatDateTime, formatMonth } from '../../utils/bookkeepingFormat';

interface Props {
  movementKey: string | null;
  refreshToken: number;
  busy: boolean;
  onClose: () => void;
  onReview: (key: string, action: 'review' | 'unreview', comment: string) => void;
}

interface Detail { movement: MovementRow; lines: TreatmentLine[]; reviews: ReviewEntry[] }

const Field: React.FC<{ label: string; children: React.ReactNode; mono?: boolean }> = ({ label, children, mono }) => (
  <div className="min-w-0">
    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</dt>
    <dd className={`mt-0.5 break-words text-sm text-gray-900 dark:text-gray-100 ${mono ? 'tabular-nums' : ''}`}>{children ?? '—'}</dd>
  </div>
);
const Section: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode }> = ({ title, aside, children }) => (
  <section className="border-t border-gray-200 px-6 py-5 dark:border-gray-800">
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>
      {aside}
    </div>
    {children}
  </section>
);

export const MovementDrawer: React.FC<Props> = ({ movementKey, refreshToken, busy, onClose, onReview }) => {
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const open = !!movementKey;

  useEffect(() => { setComment(''); }, [movementKey]);
  useEffect(() => {
    if (!movementKey) return;
    let cancelled = false;
    setError(null);
    if (detail?.movement.movement_key !== movementKey) setDetail(null);
    bkFetch<Detail>(`/movements/${encodeURIComponent(movementKey)}`)
      .then(d => { if (!cancelled) setDetail(d); })
      .catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [movementKey, refreshToken]); // eslint-disable-line react-hooks/exhaustive-deps

  const m = detail?.movement;
  const linesTotal = detail?.lines.reduce((s, l) => s + (l.amount ?? 0), 0) ?? 0;
  const reviewed = m?.review_status === 'reviewed';

  return (
    <>
      <div
        onClick={onClose}
        className={`fixed inset-0 z-40 bg-gray-950/30 transition-opacity duration-150 ${open ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
        aria-hidden
      />
      <aside
        role="dialog" aria-modal="true" aria-label="Movement details"
        className={`fixed inset-y-0 right-0 z-50 flex w-full max-w-[680px] flex-col border-l border-gray-200 bg-white shadow-2xl transition-transform duration-150 ease-out dark:border-gray-800 dark:bg-gray-950 ${open ? 'translate-x-0' : 'translate-x-full'}`}
      >
        <header className="flex items-start justify-between gap-4 px-6 pb-4 pt-5">
          <div className="min-w-0">
            {m ? (
              <>
                <div className="mb-2"><StatusChip status={m.review_status} reviewer={m.reviewer_name} /></div>
                <h2 className="text-lg font-semibold leading-snug text-gray-900 dark:text-white">{m.description || 'Movement'}</h2>
                <p className="mt-1 text-sm text-gray-500">{[formatDate(m.movement_date), m.company, m.document_ref].filter(x => x && x !== '—').join(' · ')}</p>
              </>
            ) : (
              <div className="space-y-2"><div className="h-6 w-28 animate-pulse rounded-full bg-gray-100 dark:bg-gray-800" /><div className="h-5 w-72 animate-pulse rounded bg-gray-100 dark:bg-gray-800" /></div>
            )}
          </div>
          <div className="flex items-start gap-3">
            {m && <div className="text-right"><div className="text-xl font-semibold tabular-nums text-gray-900 dark:text-white">{formatAmount(displayAmount(m))}</div><div className="text-xs text-gray-500">amount booked</div></div>}
            <button onClick={onClose} aria-label="Close (Esc)" className="rounded-lg p-1.5 text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200"><X size={18} /></button>
          </div>
        </header>

        <div className="flex-1 overflow-y-auto">
          {error && <div className="mx-6 mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{error}</div>}
          {!m && !error && <div className="space-y-3 px-6 py-5">{Array.from({ length: 6 }).map((_, i) => <div key={i} className="h-4 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />)}</div>}
          {m && detail && (
            <>
              <Section title="Journal entry">
                <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
                  <Field label="Date" mono>{formatDate(m.movement_date)}</Field>
                  <Field label="Booked month">{formatMonth(m.booked_month, false)}</Field>
                  <Field label="Company">{m.company}</Field>
                  <Field label="Document ref">{m.document_ref}</Field>
                  <Field label="Registration no." mono>{m.registration_no}</Field>
                  <Field label="Source">{m.source === 'ledger_only' ? 'Ledger only' : 'Journal'}{m.journal_row_id ? ` · row ${m.journal_row_id}` : ''}</Field>
                  <Field label="Account" mono>{[m.account_code, m.account_name].filter(Boolean).join(' · ') || null}</Field>
                  <Field label="Subaccount">{m.subaccount_name}</Field>
                  <Field label="Xero account">{m.xero_account}</Field>
                  <Field label="P&L section">{m.xero_pl_section}</Field>
                  <Field label="Entry nature">{m.entry_nature}</Field>
                  <Field label="Entry types">{m.entry_types}</Field>
                  <Field label="Debit" mono>{formatAmount(m.debit)}</Field>
                  <Field label="Credit" mono>{formatAmount(m.credit)}</Field>
                  <Field label="In P&L ledger">{m.in_ledger ? 'Yes' : 'No'}</Field>
                </dl>
                {(m.flag || m.to_review) && (
                  <div className="mt-4 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                    {m.flag && <p><span className="font-medium">Flag:</span> {m.flag}</p>}
                    {m.to_review && <p><span className="font-medium">To review:</span> {m.to_review}</p>}
                  </div>
                )}
              </Section>

              <Section
                title="Treatment in the management ledger"
                aside={<button disabled title="Coming soon" className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-lg border border-dashed border-gray-300 px-2.5 py-1 text-xs text-gray-400 dark:border-gray-700 dark:text-gray-500"><PencilLine size={13} /> Edit treatment <span className="rounded bg-gray-100 px-1 text-[10px] uppercase tracking-wide dark:bg-gray-800">coming soon</span></button>}
              >
                {detail.lines.length === 0 ? (
                  <p className="text-sm text-gray-500">This movement does not reach the management P&L.</p>
                ) : (
                  <div className="-mx-2 overflow-x-auto">
                    <table className="w-full min-w-[560px] text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                          <th className="px-2 py-1.5 font-medium">Period</th>
                          <th className="px-2 py-1.5 font-medium">Report line</th>
                          <th className="px-2 py-1.5 font-medium">Category</th>
                          <th className="px-2 py-1.5 font-medium">Rule</th>
                          <th className="px-2 py-1.5 text-right font-medium">Split</th>
                          <th className="px-2 py-1.5 text-right font-medium">Amount</th>
                        </tr>
                      </thead>
                      <tbody>
                        {detail.lines.map((l, i) => (
                          <tr key={i} className="border-t border-gray-100 align-top dark:border-gray-800">
                            <td className="whitespace-nowrap px-2 py-2 tabular-nums">{formatMonth(l.period?.slice(0, 7))}</td>
                            <td className="px-2 py-2"><div>{l.report_line}</div><div className="text-xs text-gray-500">{[l.business_unit, l.statement_section].filter(Boolean).join(' · ')}</div></td>
                            <td className="px-2 py-2 text-gray-700 dark:text-gray-300">{[l.category, l.subcategory, l.detail].filter(Boolean).join(' › ') || '—'}</td>
                            <td className="px-2 py-2 text-xs text-gray-600 dark:text-gray-400">{l.accrual_rule}{l.rule_source && <div className="text-gray-400">{l.rule_source}</div>}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-gray-600 dark:text-gray-400">{l.split_weight === null ? '—' : `${(l.split_weight * 100).toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatAmount(l.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-gray-300 font-semibold dark:border-gray-700">
                          <td className="px-2 py-2" colSpan={5}>Total · {detail.lines.length} line{detail.lines.length === 1 ? '' : 's'}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatAmount(linesTotal)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </Section>

              <Section title="Review history">
                {detail.reviews.length === 0 ? (
                  <p className="text-sm text-gray-500">Not reviewed yet.</p>
                ) : (
                  <ol className="space-y-3">
                    {detail.reviews.map((r, i) => (
                      <li key={i} className="flex gap-3 text-sm">
                        <span className={`mt-1.5 h-2 w-2 flex-none rounded-full ${r.status === 'reviewed' ? 'bg-emerald-500' : 'bg-gray-400'}`} aria-hidden />
                        <div>
                          <div className="text-gray-900 dark:text-gray-100"><span className="font-medium">{r.status === 'reviewed' ? 'Marked reviewed' : 'Review undone'}</span> by {r.reviewer_name || r.reviewed_by}</div>
                          <div className="text-xs tabular-nums text-gray-500">{formatDateTime(r.reviewed_at)}</div>
                          {r.comment && <p className="mt-1 text-gray-600 dark:text-gray-400">“{r.comment}”</p>}
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </Section>
            </>
          )}
        </div>

        {m && (
          <footer className="border-t border-gray-200 bg-gray-50/80 px-6 py-4 dark:border-gray-800 dark:bg-gray-900/60">
            <textarea
              value={comment} onChange={e => setComment(e.target.value)} rows={2} maxLength={1000}
              placeholder="Optional comment"
              className="mb-3 w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:focus:border-gray-600"
            />
            <div className="flex items-center justify-between gap-3">
              <span className="hidden items-center gap-1.5 text-xs text-gray-500 sm:flex"><Lock size={12} /> Amounts are read-only in this stage</span>
              <div className="flex gap-2">
                {m.review_status !== 'unreviewed' && (
                  <button disabled={busy} onClick={() => onReview(m.movement_key, 'unreview', comment)} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800">
                    <Undo2 size={15} /> Undo review
                  </button>
                )}
                {!reviewed && (
                  <button disabled={busy} onClick={() => onReview(m.movement_key, 'review', comment)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                    {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />} Mark reviewed <kbd className="ml-1 rounded border border-white/30 px-1 text-[10px] dark:border-gray-900/30">R</kbd>
                  </button>
                )}
              </div>
            </div>
          </footer>
        )}
      </aside>
    </>
  );
};
