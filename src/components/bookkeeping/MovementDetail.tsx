import React, { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Bot, CheckCircle2, ChevronDown, ExternalLink, HelpCircle, Link2, Loader2, Lock, PencilLine, Sparkles, ThumbsDown, ThumbsUp, Undo2, UserRound, X, type LucideIcon } from 'lucide-react';
import { bkFetch, postAiFeedback, postExplanation, type AiFeedback, type AiVerdict, type MovementDetail as Detail, type MovementRow, type TreatmentLine } from './api';
import { StatusChip } from './StatusChip';
import { displayAmount, formatAmount, formatDate, formatDateTime } from '../../utils/bookkeepingFormat';
import { caseHref, decisionHref, movementHref } from './hashState';
import { KindTag } from './CaseCard';
import { DecisionHistory } from './DecisionHistory';
import { LedgerChangeSummary } from './TreatmentForm';
import { caseTitle, caseWhat, reviewComment } from './caseText';
import { lineOf } from './MovementTable';
import { useBk, type Bk } from './useBk';

interface Props {
  movementKey: string;
  refreshToken: number;
  busy: boolean;
  variant: 'drawer' | 'page';
  onClose: () => void;
  onReview: (key: string, action: 'review' | 'unreview', comment: string) => void;
  onOpenKey: (key: string) => void;
  onToast: (message: string) => void;
  /** A decision was changed/withdrawn from the drawer: toast + refresh everything. */
  onChanged: (message: string) => void;
  reportLines: string[];
}

const has = (v: unknown) => v !== null && v !== undefined && !(typeof v === 'string' && v.trim() === '');

const Field: React.FC<{ label: string; value: React.ReactNode; mono?: boolean; wide?: boolean }> = ({ label, value, mono, wide }) => (
  <div className={`min-w-0 ${wide ? 'col-span-2 sm:col-span-3' : ''}`}>
    <dt className="text-[11px] font-medium uppercase tracking-wide text-gray-500">{label}</dt>
    <dd className={`mt-0.5 break-words text-sm text-gray-900 dark:text-gray-100 ${mono ? 'tabular-nums' : ''}`}>{value}</dd>
  </div>
);

/** Renders only the fields that have a value; returns null when none do. */
const Fields: React.FC<{ items: { label: string; value: unknown; render?: React.ReactNode; mono?: boolean; wide?: boolean }[] }> = ({ items }) => {
  const shown = items.filter(i => has(i.value));
  if (!shown.length) return null;
  return (
    <dl className="grid grid-cols-2 gap-x-6 gap-y-4 sm:grid-cols-3">
      {shown.map(i => <Field key={i.label} label={i.label} value={i.render ?? String(i.value)} mono={i.mono} wide={i.wide} />)}
    </dl>
  );
};

const Section: React.FC<{ title: string; aside?: React.ReactNode; children: React.ReactNode; collapsible?: boolean; defaultOpen?: boolean; subtitle?: React.ReactNode }> =
  ({ title, aside, children, collapsible, defaultOpen = true, subtitle }) => {
    const [open, setOpen] = useState(defaultOpen);
    const heading = <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500">{title}</h3>;
    return (
      <section className="border-t border-gray-200 px-6 py-5 dark:border-gray-800">
        <div className="flex items-center justify-between gap-3">
          {collapsible ? (
            <button onClick={() => setOpen(o => !o)} aria-expanded={open} className="flex items-center gap-1.5 text-left">
              <ChevronDown size={14} className={`text-gray-400 transition-transform duration-150 ${open ? '' : '-rotate-90'}`} />{heading}
            </button>
          ) : heading}
          {aside}
        </div>
        {subtitle && open && <p className="mt-1 text-xs text-gray-500">{subtitle}</p>}
        {open && <div className="mt-3">{children}</div>}
      </section>
    );
  };

const AuthorBadge: React.FC<{ kind: string | null | undefined; bk: Bk }> = ({ kind, bk }) => (
  <span className="inline-flex h-5 items-center gap-1 rounded-full bg-gray-100 px-2 text-[11px] font-medium text-gray-600 dark:bg-gray-800 dark:text-gray-300">
    {kind === 'assistant' ? <Bot size={11} /> : <UserRound size={11} />}{bk.t(kind === 'assistant' ? 'Assistant' : 'Person')}
  </span>
);

/** Month-by-month bars so the accrual shape is visible at a glance. */
const AccrualStrip: React.FC<{ lines: TreatmentLine[]; bk: Bk }> = ({ lines, bk }) => {
  const months = useMemo(() => {
    const map = new Map<string, number>();
    for (const l of lines) if (l.period) map.set(l.period.slice(0, 7), (map.get(l.period.slice(0, 7)) ?? 0) + (l.amount ?? 0));
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [lines]);
  if (months.length < 2) return null;
  const max = Math.max(...months.map(([, v]) => Math.abs(v)), 0.01);
  return (
    <div className="mb-4">
      <div className="mb-1.5 text-[11px] font-medium uppercase tracking-wide text-gray-500">{bk.t('Accrual by month')}</div>
      <div className="flex items-end gap-1 overflow-x-auto pb-1">
        {months.map(([m, v]) => (
          <div key={m} className="flex min-w-[2.25rem] flex-1 flex-col items-center gap-1" title={`${bk.month(m, false)}: ${formatAmount(v)}`}>
            <div className="flex h-12 w-full items-end justify-center rounded bg-gray-50 dark:bg-gray-900">
              <div className={`w-3/5 rounded-sm ${v < 0 ? 'bg-gray-400 dark:bg-gray-500' : 'bg-sky-500/80'}`} style={{ height: `${Math.max(4, (Math.abs(v) / max) * 100)}%` }} />
            </div>
            <span className="text-[10px] tabular-nums text-gray-500">{bk.month(m).split(' ')[0]}</span>
          </div>
        ))}
      </div>
    </div>
  );
};

const REG_PREVIEW = 12;

const CONFIDENCE_TONE: Record<string, { cls: string; Icon: LucideIcon }> = {
  high: { cls: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300', Icon: CheckCircle2 },
  medium: { cls: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300', Icon: AlertTriangle },
  low: { cls: 'bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-300', Icon: HelpCircle },
};

const ConfidenceChip: React.FC<{ level: string; bk: Bk }> = ({ level, bk }) => {
  const tone = CONFIDENCE_TONE[level] ?? CONFIDENCE_TONE.low;
  return (
    <span className={`inline-flex h-6 items-center gap-1 rounded-full px-2.5 text-xs font-medium ${tone.cls}`}>
      <tone.Icon size={13} />{bk.v('confidence', level)}
    </span>
  );
};

/**
 * What the AI thinks this movement is (columns ai_*). Shown as written by the
 * pipeline — never generated here. Agree/Disagree is an append-only verdict.
 */
const AiCard: React.FC<{ m: MovementRow; feedback: AiFeedback | null; bk: Bk; onSent: (message: string) => void }> = ({ m, feedback, bk, onSent }) => {
  const { t } = bk;
  const [disagreeing, setDisagreeing] = useState(false);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);
  useEffect(() => { setDisagreeing(false); setNote(''); }, [m.movement_key]);
  const opinion = m.ai_opinion?.trim();
  const send = async (verdict: AiVerdict) => {
    setSending(true);
    try {
      await postAiFeedback(m.movement_key, verdict, verdict === 'disagree' ? note.trim() : '');
      setDisagreeing(false); setNote('');
      onSent(t('Feedback saved'));
    } catch (e: any) {
      onSent(t(e?.message || 'Could not save the feedback'));
    } finally { setSending(false); }
  };
  const btn = 'inline-flex h-8 items-center gap-1.5 rounded-lg border px-3 text-xs font-medium transition-colors duration-150 disabled:opacity-50';
  return (
    <section className="px-6 pb-5">
      <div className="rounded-xl border border-violet-200 bg-violet-50/60 px-4 py-4 dark:border-violet-500/30 dark:bg-violet-500/10">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-violet-700 dark:text-violet-300"><Sparkles size={14} />{t('What the AI thinks')}</h3>
          {opinion && m.ai_confidence && <ConfidenceChip level={m.ai_confidence} bk={bk} />}
        </div>
        {!opinion ? (
          <p className="mt-2 text-sm text-gray-500">{t('No AI opinion yet')}</p>
        ) : (
          <>
            <p className="mt-2 whitespace-pre-line text-[15px] leading-6 text-gray-900 dark:text-gray-100">{opinion}</p>
            {m.ai_basis && <p className="mt-2 text-xs leading-5 text-gray-600 dark:text-gray-400"><span className="font-medium">{t('Relied on')}:</span> {m.ai_basis}</p>}
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs text-gray-500">{[m.ai_author || t('AI'), formatDate(m.ai_written_at)].filter(x => x && x !== '—').join(' · ')}</span>
              <div className="flex gap-2">
                <button disabled={sending} onClick={() => send('agree')} className={`${btn} ${feedback?.verdict === 'agree' ? 'border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'}`}>
                  <ThumbsUp size={13} />{t('Agree')}
                </button>
                <button disabled={sending} onClick={() => setDisagreeing(d => !d)} aria-expanded={disagreeing} className={`${btn} ${feedback?.verdict === 'disagree' ? 'border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300' : 'border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800'}`}>
                  <ThumbsDown size={13} />{t('Disagree')}
                </button>
              </div>
            </div>
            {disagreeing && (
              <div className="mt-3">
                <textarea
                  autoFocus value={note} onChange={e => setNote(e.target.value)} rows={2} maxLength={1000}
                  placeholder={t('Optional: what is wrong or what it should say')}
                  className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500"
                />
                <div className="mt-2 flex justify-end gap-2">
                  <button onClick={() => setDisagreeing(false)} className="h-8 rounded-lg px-3 text-xs text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
                  <button disabled={sending} onClick={() => send('disagree')} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-900 px-3 text-xs font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                    {sending && <Loader2 size={13} className="animate-spin" />}{t('Send')}
                  </button>
                </div>
              </div>
            )}
            {feedback && (
              <p className="mt-2 text-xs text-gray-600 dark:text-gray-400">
                <span className="font-medium">{t(feedback.verdict === 'agree' ? '{name} agreed' : '{name} disagreed', { name: feedback.user_name || feedback.user_email || '' })}</span>
                {' · '}{formatDateTime(feedback.created_at)}{feedback.comment && <> — “{feedback.comment}”</>}
              </p>
            )}
          </>
        )}
      </div>
    </section>
  );
};

export const MovementDetailView: React.FC<Props> = ({ movementKey, refreshToken, busy, variant, onClose, onReview, onOpenKey, onToast, onChanged, reportLines }) => {
  const bk = useBk();
  const { t, v, month } = bk;
  const [detail, setDetail] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [comment, setComment] = useState('');
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [localToken, setLocalToken] = useState(0);
  const [showAllReg, setShowAllReg] = useState(false);
  const [showHistory, setShowHistory] = useState(false);

  useEffect(() => { setComment(''); setEditing(false); setShowAllReg(false); setShowHistory(false); }, [movementKey]);
  useEffect(() => {
    let cancelled = false;
    setError(null);
    setDetail(d => (d?.movement.movement_key === movementKey ? d : null));
    bkFetch<Detail>(`/movements/${encodeURIComponent(movementKey)}`)
      .then(d => { if (!cancelled) setDetail(d); })
      .catch(e => { if (!cancelled) setError(e.message); });
    return () => { cancelled = true; };
  }, [movementKey, refreshToken, localToken]);

  const m = detail?.movement;
  const lines = detail?.lines ?? [];
  const linesTotal = lines.reduce((s, l) => s + (l.amount ?? 0), 0);
  const bookedTotal = lines.reduce((s, l) => s + (l.amount_booked ?? 0), 0);
  const reg = detail?.entry ?? [];
  const regShown = showAllReg ? reg : reg.slice(0, REG_PREVIEW);
  const regDebit = reg.reduce((s, r) => s + (r.debit ?? 0), 0);
  const regCredit = reg.reduce((s, r) => s + (r.credit ?? 0), 0);
  const versions = detail?.explanations ?? [];

  const saveExplanation = async () => {
    if (!m || !draft.trim()) return;
    setSaving(true);
    try {
      await postExplanation(m.movement_key, draft.trim(), bk.lang);
      setEditing(false);
      onToast(t('Note saved'));
      setLocalToken(x => x + 1);
    } catch (e: any) {
      onToast(t(e?.message || 'Could not save the explanation'));
    } finally { setSaving(false); }
  };

  const copyLink = () => {
    const url = `${window.location.origin}${window.location.pathname}${movementHref(movementKey)}`;
    navigator.clipboard?.writeText(url).then(() => onToast(t('Link copied'))).catch(() => undefined);
  };

  const iconBtn = 'rounded-lg p-1.5 text-gray-400 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800 dark:hover:text-gray-200';

  return (
    <div className="flex h-full min-h-0 flex-col">
      {/* a) Header */}
      <header className="flex items-start justify-between gap-4 px-6 pb-4 pt-5">
        <div className="min-w-0">
          {m ? (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <StatusChip status={m.review_status} reviewer={m.reviewer_name} appliedDecision={m.applied_decision_id} />
                {m.reviewed_at && <span className="text-xs tabular-nums text-gray-500">{formatDateTime(m.reviewed_at)}</span>}
              </div>
              <h2 className="text-lg font-semibold leading-snug text-gray-900 dark:text-white">{m.description || t('Movement')}</h2>
              <p className="mt-1 text-sm text-gray-500">{[formatDate(m.movement_date), m.company, m.document_ref].filter(x => x && x !== '—').join(' · ')}</p>
              {m.counterparty && <p className="mt-1 text-sm text-gray-700 dark:text-gray-300"><span className="text-gray-500">{t('Counterparty')}:</span> <span className="font-medium">{m.counterparty}</span></p>}
            </>
          ) : (
            <div className="space-y-2"><div className="h-6 w-28 animate-pulse rounded-full bg-gray-100 dark:bg-gray-800" /><div className="h-5 w-72 animate-pulse rounded bg-gray-100 dark:bg-gray-800" /></div>
          )}
        </div>
        <div className="flex items-start gap-2">
          {m && <div className="mr-1 text-right"><div className="text-xl font-semibold tabular-nums text-gray-900 dark:text-white">{formatAmount(displayAmount(m))}</div><div className="text-xs text-gray-500">{t('amount booked')}</div></div>}
          <button onClick={copyLink} aria-label={t('Copy link')} title={t('Copy link')} className={iconBtn}><Link2 size={17} /></button>
          {variant === 'drawer' && <a href={movementHref(movementKey)} aria-label={t('Open as page')} title={t('Open as page')} className={iconBtn}><ExternalLink size={17} /></a>}
          {variant === 'drawer' && <button onClick={onClose} aria-label={t('Close (Esc)')} title={t('Close (Esc)')} className={iconBtn}><X size={18} /></button>}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto">
        {error && <div className="mx-6 mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 dark:border-red-900/50 dark:bg-red-950/40 dark:text-red-300">{t(error)}</div>}
        {!m && !error && <div className="space-y-3 px-6 py-5">{Array.from({ length: 8 }).map((_, i) => <div key={i} className="h-4 animate-pulse rounded bg-gray-100 dark:bg-gray-800" />)}</div>}
        {m && detail && (
          <>
            {/* b) What the AI thinks — first, right under the header */}
            <AiCard m={m} feedback={detail.aiFeedback ?? null} bk={bk} onSent={msg => { onToast(msg); setLocalToken(x => x + 1); }} />

            {/* Case this movement belongs to, and decisions covering it */}
            {(detail.case || (detail.decisions?.length ?? 0) > 0) && (
              <Section title={t('Case')}>
                {detail.case && (
                  <a href={caseHref(detail.case.case_key, detail.case.booked_month)} onClick={onClose} className="block rounded-lg border border-gray-200 px-4 py-3 transition-colors duration-150 hover:border-gray-400 dark:border-gray-800 dark:hover:border-gray-600">
                    <div className="flex flex-wrap items-center gap-2">
                      <KindTag bk={bk} kind={detail.case.opinion_kind} />
                      <span className="font-medium text-gray-900 dark:text-gray-100">{caseTitle(detail.case)}</span>
                      <span className="text-xs text-gray-500">{bk.count(Number(detail.case.n_movements), '1 movement', '{n} movements')} · {formatAmount(detail.case.amount)}</span>
                    </div>
                    <p className="mt-1 text-xs text-gray-500">{caseWhat(bk.lang, detail.case)}</p>
                    {detail.case.question && <p className="mt-1.5 text-sm text-gray-700 dark:text-gray-300">{detail.case.question}</p>}
                  </a>
                )}
                {(detail.decisions?.length ?? 0) > 0 && (
                  <div className="mt-4">
                    <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">{t('Decisions, newest first')}</p>
                    <DecisionHistory bk={bk} target={{ movement: m.movement_key }} refreshToken={refreshToken + localToken} caseRow={detail.case ?? null}
                      reportLines={reportLines} onChanged={msg => { setLocalToken(x => x + 1); onChanged(msg); }} />
                  </div>
                )}
              </Section>
            )}

            {/* c) Reviewer's note — the person's explanation, versioned */}
            <Section
              title={t("Reviewer's note")}
              aside={!editing && (
                <button onClick={() => { setDraft(m.explanation ?? ''); setEditing(true); }} className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 hover:text-gray-900 dark:text-gray-300 dark:hover:bg-gray-800 dark:hover:text-white">
                  <PencilLine size={13} />{t(m.explanation ? 'Edit note' : 'Write a note')}
                </button>
              )}
            >
              {editing ? (
                <div>
                  <textarea
                    autoFocus value={draft} onChange={e => setDraft(e.target.value)} rows={4} maxLength={4000}
                    placeholder={t('Explain in plain words what this movement is: supplier, what was bought, why it is treated this way.')}
                    className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500"
                  />
                  <div className="mt-2 flex items-center justify-between gap-3">
                    <span className="text-xs text-gray-500">{t('Saved as a new version; earlier versions stay in the history.')}</span>
                    <div className="flex gap-2">
                      <button onClick={() => setEditing(false)} className="h-8 rounded-lg px-3 text-sm text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
                      <button disabled={saving || !draft.trim()} onClick={saveExplanation} className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gray-900 px-3 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                        {saving && <Loader2 size={14} className="animate-spin" />}{t('Save note')}
                      </button>
                    </div>
                  </div>
                </div>
              ) : m.explanation ? (
                <div className="rounded-lg bg-gray-50 px-4 py-3 dark:bg-gray-900">
                  <p className="whitespace-pre-line text-sm leading-6 text-gray-900 dark:text-gray-100">{m.explanation}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                    <AuthorBadge kind="person" bk={bk} />
                    <span>{[m.explanation_author_name || m.explanation_author, formatDateTime(m.explanation_written_at)].filter(x => x && x !== '—').join(' · ')}</span>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-gray-500">{t('No note yet.')}</p>
              )}
              {versions.length > 1 && (
                <div className="mt-3">
                  <button onClick={() => setShowHistory(s => !s)} aria-expanded={showHistory} className="inline-flex items-center gap-1 text-xs font-medium text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">
                    <ChevronDown size={13} className={`transition-transform duration-150 ${showHistory ? '' : '-rotate-90'}`} />{t('Previous versions ({n})', { n: versions.length - 1 })}
                  </button>
                  {showHistory && (
                    <ol className="mt-2 space-y-2 border-l border-gray-200 pl-4 dark:border-gray-800">
                      {versions.slice(1).map((ver, i) => (
                        <li key={i} className="text-sm">
                          <p className="whitespace-pre-line text-gray-600 dark:text-gray-400">{ver.explanation}</p>
                          <div className="mt-1 flex items-center gap-2 text-xs text-gray-500"><AuthorBadge kind={ver.author_kind} bk={bk} />{[ver.author_name || ver.author, formatDateTime(ver.written_at)].filter(Boolean).join(' · ')}</div>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
              )}
            </Section>

            {/* d) Automatic summary — generated from the ledger treatment, kept separate */}
            {m.auto_explanation && (
              <Section title={t('Automatic summary')}>
                <p className="text-sm leading-6 text-gray-700 dark:text-gray-300">{bk.summary(m.auto_explanation)}</p>
              </Section>
            )}

            {/* e) Accountant entry */}
            <Section title={t('Accountant entry')} collapsible>
              <Fields items={[
                { label: t('Date'), value: m.movement_date, render: formatDate(m.movement_date), mono: true },
                { label: t('Booked month'), value: m.booked_month, render: month(m.booked_month, false) },
                { label: t('Registration no.'), value: m.registration_no, render: <>{m.registration_no}{lineOf(bk, m) && <span className="text-gray-500"> · {lineOf(bk, m)}</span>}</>, mono: true },
                { label: t('Document ref'), value: m.document_ref },
                { label: t('Account'), value: m.account_code || m.account_name, render: [m.account_code, m.account_name].filter(Boolean).join(' · '), mono: true },
                { label: t('Subaccount'), value: m.subaccount_code || m.subaccount_name, render: [m.subaccount_code, m.subaccount_name].filter(Boolean).join(' · ') },
                { label: t('Accountant section'), value: m.accountant_section },
                { label: t('Journal entry type'), value: m.journal_entry_type },
                { label: t('Entry nature'), value: m.entry_nature },
                { label: t('Debit'), value: m.debit, render: formatAmount(m.debit), mono: true },
                { label: t('Credit'), value: m.credit, render: formatAmount(m.credit), mono: true },
                { label: t('Loaded on'), value: m.loaded_on, render: formatDate(m.loaded_on) },
                { label: t('Counterparty'), value: m.counterparty },
                { label: t('Source'), value: m.source, render: `${m.source === 'ledger_only' ? t('Ledger only') : t('Journal')}${m.journal_row_id ? ` · ${t('row {n}', { n: m.journal_row_id })}` : ''}` },
              ]} />
              {(has(m.flag) || has(m.to_review)) && (
                <div className="mt-4 space-y-1 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
                  {has(m.flag) && <p><span className="font-medium">{t('Flag')}:</span> {m.flag}</p>}
                  {has(m.to_review) && <p><span className="font-medium">{t('To review')}:</span> {m.to_review}</p>}
                </div>
              )}
            </Section>

            {/* f) Mapping */}
            {[m.xero_code, m.xero_account, m.xero_group, m.xero_pl_section, m.model_line, m.reclass_source, m.mapping_note, m.classifications, m.rule_sources].some(has) && (
              <Section title={t('Mapping')} collapsible>
                <Fields items={[
                  { label: t('Xero code'), value: m.xero_code, mono: true },
                  { label: t('Xero account'), value: m.xero_account },
                  { label: t('Xero group'), value: m.xero_group },
                  { label: t('P&L section'), value: m.xero_pl_section },
                  { label: t('Model line'), value: m.model_line },
                  { label: t('Reclass source'), value: m.reclass_source },
                  { label: t('Mapping note'), value: m.mapping_note, wide: true },
                  { label: t('Classifications'), value: m.classifications?.replace(/^\s*›\s*/, ''), wide: true },
                  { label: t('Rule sources'), value: m.rule_sources, wide: true },
                ]} />
              </Section>
            )}

            {/* g) Treatment */}
            <Section
              title={t('Treatment in the management ledger')}
            >
              {detail.changed && (
                <div className="mb-3 rounded-lg bg-emerald-50/70 px-3 py-2.5 dark:bg-emerald-500/5">
                  <p className="text-xs font-medium text-emerald-800 dark:text-emerald-300">
                    <a href={decisionHref(detail.changed.decisionId)} className="underline-offset-2 hover:underline">{t('Changed in Bookkeeping')}</a>
                    {' · '}{detail.changed.decidedByName || detail.changed.decidedBy} · {formatDateTime(detail.changed.decidedAt)}
                  </p>
                  <div className="mt-1"><LedgerChangeSummary bk={bk} change={{ before: { lines: detail.changed.before, months: [] }, after: { lines: detail.changed.after, months: [] } }} /></div>
                  {detail.changed.parts?.some(p => p.category || p.subcategory || p.detail) && (
                    <ul className="mt-1.5 space-y-0.5 text-xs text-gray-700 dark:text-gray-300">
                      {detail.changed.parts.map((p, i) => (
                        <li key={i}>
                          {detail.changed!.parts!.length > 1 && <span className="tabular-nums text-gray-500">{Math.round(p.share * 1000) / 10}% · </span>}
                          <span className="text-gray-500">{p.report_line === 'EXCLUDED' ? t('Not in the P&L') : p.report_line}</span>
                          {' › '}{[p.category, p.subcategory, p.detail].filter(Boolean).join(' › ') || '—'}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
              {lines.length === 0 ? (
                <div className="text-sm text-gray-600 dark:text-gray-400">
                  <p>{t('This movement does not reach the management P&L.')}</p>
                  {has(m.mapping_note) && <p className="mt-1"><span className="font-medium text-gray-800 dark:text-gray-200">{t('Reason')}:</span> {m.mapping_note}</p>}
                </div>
              ) : (
                <>
                  <AccrualStrip lines={lines} bk={bk} />
                  <div className="-mx-2 overflow-x-auto">
                    <table className="w-full min-w-[640px] text-sm">
                      <thead>
                        <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                          <th className="px-2 py-1.5 font-medium">{t('Period')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('Report line')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('Category')}</th>
                          <th className="px-2 py-1.5 font-medium">{t('Rule')}</th>
                          <th className="px-2 py-1.5 text-right font-medium">{t('Split')}</th>
                          <th className="px-2 py-1.5 text-right font-medium">{t('Amount booked')}</th>
                          <th className="px-2 py-1.5 text-right font-medium">{t('Amount')}</th>
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((l, i) => (
                          <tr key={i} className="border-t border-gray-100 align-top dark:border-gray-800">
                            <td className="whitespace-nowrap px-2 py-2 tabular-nums">{month(l.period?.slice(0, 7))}</td>
                            <td className="px-2 py-2"><div>{l.report_line}</div><div className="text-xs text-gray-500">{[v('section', l.statement_section), v('businessUnit', l.business_unit), v('entryType', l.entry_type)].filter(Boolean).join(' · ')}</div></td>
                            <td className="px-2 py-2 text-gray-700 dark:text-gray-300">{[l.category, l.subcategory, l.detail].filter(Boolean).join(' › ') || '—'}</td>
                            <td className="px-2 py-2 text-xs text-gray-600 dark:text-gray-400">{v('rule', l.accrual_rule)}{l.rule_source && <div className="text-gray-400">{l.rule_source}</div>}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-gray-600 dark:text-gray-400">{l.split_weight === null ? '—' : `${(l.split_weight * 100).toLocaleString('it-IT', { maximumFractionDigits: 2 })}%`}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-gray-600 dark:text-gray-400">{formatAmount(l.amount_booked)}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatAmount(l.amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr className="border-t border-gray-300 font-semibold dark:border-gray-700">
                          <td className="px-2 py-2" colSpan={5}>{t(lines.length === 1 ? 'Total · 1 line' : 'Total · {n} lines', { n: lines.length })}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums text-gray-600 dark:text-gray-400">{formatAmount(bookedTotal)}</td>
                          <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatAmount(linesTotal)}</td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </>
              )}
            </Section>

            {/* h) Same entry: company + registration no. + entry date (numbers are reused) */}
            {reg.length > 1 && (
              <Section
                title={`${t('Same entry')} · ${t('Reg.')} ${m.registration_no} · ${reg.length}`}
                subtitle={t('The full double entry: counter-accounts, VAT and supplier or payable rows of registration {reg} on {date}.', { reg: m.registration_no ?? '', date: formatDate(m.movement_date) })}
                collapsible defaultOpen={reg.length <= 40}
              >
                <div className="-mx-2 overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm">
                    <thead>
                      <tr className="text-left text-[11px] uppercase tracking-wide text-gray-500">
                        <th className="px-2 py-1.5 font-medium">#</th>
                        <th className="px-2 py-1.5 font-medium">{t('Account')}</th>
                        <th className="px-2 py-1.5 font-medium">{t('Description')}</th>
                        <th className="px-2 py-1.5 text-right font-medium">{t('Debit')}</th>
                        <th className="px-2 py-1.5 text-right font-medium">{t('Credit')}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {regShown.map((r: MovementRow) => {
                        const self = r.movement_key === m.movement_key;
                        return (
                          <tr
                            key={r.movement_key}
                            onClick={() => !self && onOpenKey(r.movement_key)}
                            className={`border-t border-gray-100 align-top transition-colors duration-150 dark:border-gray-800 ${self ? 'bg-sky-50/70 dark:bg-sky-500/10' : 'cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-900'}`}
                          >
                            <td className="whitespace-nowrap px-2 py-2 tabular-nums text-gray-500">{r.line_in_entry ?? ''}</td>
                            <td className="px-2 py-2">
                              <div className="text-gray-900 dark:text-gray-100">{r.subaccount_name || r.account_name}</div>
                              <div className="text-xs text-gray-500">{[r.account_code, r.subaccount_name ? r.account_name : null].filter(Boolean).join(' · ')}{self && <span className="ml-1 font-medium text-sky-700 dark:text-sky-300">· {t('This row')}</span>}</div>
                            </td>
                            <td className="max-w-[14rem] px-2 py-2 text-gray-600 dark:text-gray-400"><div className="truncate" title={r.description ?? undefined}>{r.description}</div></td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{r.debit ? formatAmount(r.debit) : ''}</td>
                            <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{r.credit ? formatAmount(r.credit) : ''}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                    <tfoot>
                      <tr className="border-t border-gray-300 font-semibold dark:border-gray-700">
                        <td className="px-2 py-2" colSpan={3}>{t('Balance')} · {formatAmount(regDebit - regCredit)}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatAmount(regDebit)}</td>
                        <td className="whitespace-nowrap px-2 py-2 text-right tabular-nums">{formatAmount(regCredit)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                {reg.length > REG_PREVIEW && (
                  <button onClick={() => setShowAllReg(s => !s)} className="mt-2 text-xs font-medium text-gray-500 transition-colors duration-150 hover:text-gray-900 dark:hover:text-white">
                    {showAllReg ? t('Show fewer') : t('Show all {n} rows', { n: reg.length })}
                  </button>
                )}
              </Section>
            )}

            {/* i) Review history */}
            <Section title={t('Review history')} collapsible defaultOpen={detail.reviews.length <= 5}>
              {detail.reviews.length === 0 ? (
                <p className="text-sm text-gray-500">{t('Not reviewed yet.')}</p>
              ) : (
                <ol className="space-y-3">
                  {detail.reviews.map((r, i) => (
                    <li key={i} className="flex gap-3 text-sm">
                      <span className={`mt-1.5 h-2 w-2 flex-none rounded-full ${r.status === 'reviewed' ? 'bg-emerald-500' : 'bg-gray-400'}`} aria-hidden />
                      <div>
                        <div className="text-gray-900 dark:text-gray-100"><span className="font-medium">{t(r.status === 'reviewed' ? 'Marked reviewed' : 'Reopened')}</span> {t('by {name}', { name: r.reviewer_name || r.reviewed_by || '' })}</div>
                        <div className="text-xs tabular-nums text-gray-500">{formatDateTime(r.reviewed_at)}</div>
                        {r.comment && <p className="mt-1 text-gray-600 dark:text-gray-400">{reviewComment(bk, r.comment)}</p>}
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
        <footer className="sticky bottom-0 border-t border-gray-200 bg-gray-50/95 px-6 py-4 backdrop-blur dark:border-gray-800 dark:bg-gray-900/95">
          <textarea
            value={comment} onChange={e => setComment(e.target.value)} rows={1} maxLength={1000}
            placeholder={t('Optional comment')}
            className="mb-3 w-full resize-none rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm outline-none focus:border-gray-400 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200 dark:focus:border-gray-600"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="hidden items-center gap-1.5 text-xs text-gray-500 sm:flex"><Lock size={12} /> {t('Amounts are read-only in this stage')}</span>
            <div className="flex gap-2">
              {(m.review_status === 'reviewed' || m.review_status === 'changed_since_review') && (
                <button disabled={busy} onClick={() => onReview(m.movement_key, 'unreview', comment)} title={t('Put it back to do. The comment is kept as the reason.')} className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-gray-200 bg-white px-3 text-sm font-medium text-gray-700 transition-colors duration-150 hover:bg-gray-100 disabled:opacity-50 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-200 dark:hover:bg-gray-800">
                  <Undo2 size={15} /> {t('Reopen')}
                </button>
              )}
              {m.review_status !== 'reviewed' && m.review_status !== 'decided' && (
                <button disabled={busy} onClick={() => onReview(m.movement_key, 'review', comment)} className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-gray-900 px-3.5 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-50 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
                  {busy ? <Loader2 size={15} className="animate-spin" /> : <CheckCircle2 size={15} />} {t('Mark reviewed')} <kbd className="ml-1 rounded border border-white/30 px-1 text-[10px] dark:border-gray-900/30">R</kbd>
                </button>
              )}
            </div>
          </div>
        </footer>
      )}
    </div>
  );
};
