import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, CheckCircle2, Clock3, Loader2, PenLine, RefreshCw, Scissors, Sparkles } from 'lucide-react';
import { BookkeepingError, bkFetch, currentTreatment, postDecision, type CaseRow, type CurrentTreatment, type DecisionLogRow, type DecisionPayload, type DecisionResult } from './api';
import {
  FREE_TEXT_MAX, keepsTreatment, prefillFromDecision, sameTreatment, treatmentFromLines, treatmentFromPreset, validateAnswer, validateTreatment,
  type TreatmentPart,
} from './decisionRules';
import { PublishedCancelled } from './publishedConfirm';
import { LedgerChangeSummary, TreatmentForm, useReportLines } from './TreatmentForm';
import { formatAmount } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

type Choice = { type: 'option'; value: string } | { type: 'other' } | { type: 'split' } | { type: 'timing' } | null;
type Scope = 'whole_case' | 'similar' | 'rule_from_now_on';

export interface KeyCommand { n: number; key: string }

interface Props {
  bk: Bk;
  c: CaseRow;
  /** When set, the decision covers only these movements (taken out of the case). */
  subset?: { keys: string[]; total: number } | null;
  reportLines: string[];
  command?: KeyCommand | null;
  onDone: (message: string) => void;
  onCancel?: () => void;
  /** "Change this decision": pre-filled with this answer; the new decision supersedes it. */
  previous?: Pick<DecisionLogRow, 'decision_id' | 'chosen_option' | 'free_text' | 'split' | 'proposed_treatment' | 'scope'> | null;
}

const parse = (v: unknown): any => { if (typeof v !== 'string') return v ?? null; try { return JSON.parse(v); } catch { return null; } };

/**
 * The question of a case: presets (suggested one pre-selected), "Other…",
 * "Split…" and "Change timing…", all through one "How should it be booked?"
 * form. A changed booking is written to the ledger on Confirm; text alone is
 * saved for Claude to apply.
 */
export const QuestionBlock: React.FC<Props> = ({ bk, c, subset, command, onDone, onCancel, previous }) => {
  const { t } = bk;
  const options = c.options;
  const bookedMonth = (c.booked_month ?? c.first_period ?? '').slice(0, 7);
  const lines = useReportLines();
  const lineNames = useMemo(() => lines.map(l => l.report_line), [lines]);
  const prefill = useMemo(() => (previous ? prefillFromDecision(previous, options) : null), [previous, options]);
  const previousParts: TreatmentPart[] | null = useMemo(() => {
    const p = parse(previous?.proposed_treatment);
    return p && Array.isArray(p.parts) && p.parts.length ? p.parts : null;
  }, [previous]);
  const initial: Choice = previousParts ? { type: 'timing' } : prefill?.choice?.type === 'split' ? { type: 'split' } : prefill ? (prefill.choice as Choice)
    : c.suggested_option && options.includes(c.suggested_option) ? { type: 'option', value: c.suggested_option } : null;
  const [choice, setChoice] = useState<Choice>(initial);
  const [freeText, setFreeText] = useState(prefill?.freeText ?? '');
  const [scope, setScope] = useState<Scope>(prefill?.scope ?? 'whole_case');
  const [similar, setSimilar] = useState<{ count: number; movements: number } | null>(null);
  const [current, setCurrent] = useState<CurrentTreatment | null>(null);
  const [base, setBase] = useState<TreatmentPart[] | null>(null);
  const [parts, setParts] = useState<TreatmentPart[] | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retry, setRetry] = useState<{ ids: string[]; payload: DecisionPayload } | null>(null);
  const [result, setResult] = useState<DecisionResult | null>(null);
  const textRef = useRef<HTMLTextAreaElement | null>(null);
  const confirmRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    if (subset) return;
    let cancelled = false;
    bkFetch<{ count: number; movements: number }>(`/cases/${encodeURIComponent(c.case_key)}/similar`)
      .then(r => { if (!cancelled) setSimilar(r); })
      .catch(() => { if (!cancelled) setSimilar(null); });
    return () => { cancelled = true; };
  }, [c.case_key, subset]);

  // Current treatment of the covered movements: the form starts from it.
  const subsetKey = subset?.keys.join(',') ?? '';
  useEffect(() => {
    let cancelled = false;
    currentTreatment({ case: c.case_key, keys: subset?.keys })
      .then(r => {
        if (cancelled) return;
        setCurrent(r);
        const start = r.activeParts?.length ? r.activeParts : treatmentFromLines(r.lines.map(l => ({ period: `${l.month}-01`, report_line: l.report_line, amount: l.amount, category: l.category, subcategory: l.subcategory, detail: l.detail })), { bookedMonth, reportLine: c.report_lines?.split(' | ')[0] ?? null });
        setBase(start);
      })
      .catch(e => { if (!cancelled) setError(e?.message || 'Could not read the current treatment'); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [c.case_key, subsetKey]);

  // Pre-fill the form from the chosen answer (once the current treatment is known).
  const pick = (next: Choice) => {
    setChoice(next);
    setResult(null); setRetry(null);
    if (!base) return;
    if (next?.type === 'option') setParts(keepsTreatment(next.value, c) ? base : treatmentFromPreset(next.value, base, { bookedMonth, reportLines: lineNames }));
    else if (next?.type === 'split') setParts(base.length > 1 ? base : [{ ...base[0], share: 0.5 }, { ...base[0], share: 0.5, note: null }]);
    else setParts(base);
  };
  useEffect(() => {
    if (!base || parts) return;
    if (previousParts) { setParts(previousParts); return; }
    pick(choice);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [base, lineNames.length]);

  // The whole-case answer covers only the movements still to decide.
  const partlyDecided = !subset && !previous && c.n_left != null && Number(c.n_left) > 0 && Number(c.n_left) < Number(c.n_movements);
  const total = subset ? subset.total : partlyDecided ? Number(c.open_amount ?? c.amount) : c.amount;
  const dirty = !!(parts && base && !sameTreatment(parts, base)) || (!!previousParts && !!parts);
  const treatmentCheck = parts ? validateTreatment({ parts }, lineNames.length ? lineNames : null) : null;

  const body = useMemo<Record<string, unknown>>(() => ({
    chosenOption: choice?.type === 'option' ? choice.value : null,
    freeText: choice && choice.type !== 'option' && freeText.trim() ? freeText : null,
    treatment: dirty && parts ? { parts } : null,
  }), [choice, freeText, dirty, parts]);
  const check = (() => {
    if (!choice) return { ok: false as const, error: 'Choose an answer, write one, or split' };
    if (dirty && treatmentCheck && !treatmentCheck.ok) return { ok: false as const, error: treatmentCheck.error! };
    if (!dirty && choice.type !== 'option' && !freeText.trim()) return { ok: false as const, error: choice.type === 'other' ? 'Write the answer, or change how it is booked' : 'Change how it is booked, or write a note' };
    return validateAnswer(body, options, total);
  })();
  const keeps = check.ok && !dirty && choice?.type === 'option' && keepsTreatment(choice.value, c);
  const textOnly = check.ok && !dirty && !keeps;
  const nMovements = subset?.keys.length ?? (partlyDecided ? Number(c.n_left) : c.n_movements);

  const send = async (payload: DecisionPayload) => {
    setSaving(true); setError(null);
    try {
      const r = await postDecision(payload);
      setRetry(null);
      if (r.applied) { setResult(r); return; }
      onDone(r.keepsTreatment
        ? t('Reviewed · {n} movements', { n: r.reviewed.toLocaleString('it-IT') })
        : t('Saved · waiting to be applied by Claude'));
    } catch (e: any) {
      if (e instanceof PublishedCancelled) setError(null);
      else {
        setError(e?.message || 'Could not save the decision');
        if (e instanceof BookkeepingError && (e.code === 'apply_incomplete' || e.code === 'apply_failed') && Array.isArray(e.data?.decisionIds)) setRetry({ ids: e.data!.decisionIds, payload });
      }
    } finally { setSaving(false); }
  };

  const confirm = async () => {
    if (result) { onDone(t('Applied to the ledger')); return; }
    if (!check.ok || saving) { if (!check.ok) setError(check.error!); return; }
    await send({
      caseKey: c.case_key,
      scope: subset ? (subset.keys.length === 1 ? 'this_movement' : 'selected_movements') : scope === 'rule_from_now_on' ? 'rule_from_now_on' : 'whole_case',
      alsoSimilar: !subset && scope === 'similar',
      movementKeys: subset?.keys,
      chosenOption: body.chosenOption as string | null, freeText: body.freeText as string | null,
      treatment: body.treatment as DecisionPayload['treatment'],
      supersedes: previous?.decision_id ?? null,
    });
  };
  confirmRef.current = confirm;

  // Keyboard: 1–9 option, O other, S split, Enter confirm (dispatched by the queue).
  useEffect(() => {
    if (!command) return;
    const k = command.key;
    if (/^[1-9]$/.test(k)) { const o = options[Number(k) - 1]; if (o) pick({ type: 'option', value: o }); }
    else if (k === 'o') { pick({ type: 'other' }); setTimeout(() => textRef.current?.focus(), 0); }
    else if (k === 's') pick({ type: 'split' });
    else if (k === 'enter') confirmRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n]);

  if (result) {
    return (
      <div className="space-y-3">
        <p className="inline-flex items-center gap-2 text-base font-semibold text-emerald-700 dark:text-emerald-400"><CheckCircle2 size={18} />{t('Applied to the ledger')}</p>
        <p className="text-sm text-gray-600 dark:text-gray-400">
          {t('{n} movements changed and marked reviewed.', { n: (result.appliedMovements ?? 0).toLocaleString('it-IT') })}
          {(result.pendingMovements ?? 0) > 0 && <> {t('{n} movements can’t be changed here and are waiting to be applied by Claude.', { n: result.pendingMovements!.toLocaleString('it-IT') })}</>}
        </p>
        <LedgerChangeSummary bk={bk} change={result.change ?? null} months />
        <div className="flex justify-end">
          <button type="button" onClick={() => onDone(t('Applied to the ledger'))} className="inline-flex h-10 items-center gap-2 rounded-lg bg-gray-900 px-4 text-sm font-medium text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
            <Check size={15} />{t('Continue')}
          </button>
        </div>
      </div>
    );
  }

  const answerBtn = (active: boolean) => `group relative flex min-h-[3rem] items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${active
    ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
    : 'border-gray-200 bg-white text-gray-900 hover:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:border-gray-500'}`;
  const kbd = (s: string, active: boolean) => <kbd className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded border px-1 text-[11px] font-medium ${active ? 'border-white/40 text-white/80 dark:border-gray-900/30 dark:text-gray-700' : 'border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400'}`}>{s}</kbd>;
  const scopeBtn = (id: Scope, label: string, disabled = false) => (
    <button type="button" disabled={disabled} aria-pressed={scope === id} onClick={() => setScope(id)}
      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition-colors duration-150 disabled:opacity-40 ${scope === id ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900' : 'text-gray-600 hover:text-gray-900 dark:text-gray-400 dark:hover:text-white'}`}>{label}</button>
  );

  return (
    <div className="space-y-4">
      {c.last_decision_status === 'needs_info' && c.last_applied_note && !previous && (
        <div className="rounded-lg border border-gray-200 bg-white px-3 py-2.5 text-sm dark:border-gray-700 dark:bg-gray-900">
          <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('The bookkeeping needs more information')}</p>
          <p className="mt-1 whitespace-pre-line text-gray-900 dark:text-gray-100">{c.last_applied_note}</p>
        </div>
      )}
      {previous && <p className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('Changing your earlier decision · the old one stays in the history')}</p>}
      {c.question && <p className="text-lg font-semibold leading-snug text-gray-900 dark:text-white">{c.question}</p>}
      {!c.question && <p className="text-sm text-gray-600 dark:text-gray-400">{t('No preset question for this case. Write what it should be, or split it.')}</p>}

      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o, i) => {
          const active = choice?.type === 'option' && choice.value === o;
          return (
            <button key={o} type="button" aria-pressed={active} onClick={() => pick({ type: 'option', value: o })} className={answerBtn(active)}>
              {i < 9 && kbd(String(i + 1), active)}
              <span className="flex-1">{o}</span>
              {o === c.suggested_option && (
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ${active ? 'bg-white/15 text-white dark:bg-gray-900/10 dark:text-gray-800' : 'bg-violet-50 text-violet-700 dark:bg-violet-500/10 dark:text-violet-300'}`}>
                  <Sparkles size={11} />{t('Suggested')}
                </span>
              )}
            </button>
          );
        })}
        <button type="button" aria-pressed={choice?.type === 'other'} onClick={() => { pick({ type: 'other' }); setTimeout(() => textRef.current?.focus(), 0); }} className={answerBtn(choice?.type === 'other')}>
          {kbd('O', choice?.type === 'other')}<PenLine size={16} className="opacity-70" /><span className="flex-1">{t('Other…')}</span>
        </button>
        <button type="button" aria-pressed={choice?.type === 'split'} onClick={() => pick({ type: 'split' })} className={answerBtn(choice?.type === 'split')}>
          {kbd('S', choice?.type === 'split')}<Scissors size={16} className="opacity-70" /><span className="flex-1">{t('Split…')}</span>
        </button>
        <button type="button" aria-pressed={choice?.type === 'timing'} onClick={() => pick({ type: 'timing' })} className={answerBtn(choice?.type === 'timing')}>
          <Clock3 size={16} className="opacity-70" /><span className="flex-1">{t('Change timing…')}</span>
        </button>
      </div>

      {choice && choice.type !== 'option' && (
        <textarea ref={textRef} value={freeText} onChange={e => setFreeText(e.target.value)} rows={2} maxLength={FREE_TEXT_MAX}
          placeholder={t(choice.type === 'other' ? 'Write the answer in your own words' : 'Optional note')}
          className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500" />
      )}

      {choice && (parts ? (
        <TreatmentForm bk={bk} value={parts} onChange={setParts} total={total} bookedMonth={bookedMonth} before={current?.months ?? null} company={c.company} />
      ) : !error && <div className="h-24 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-900" />)}
      {current && current.notTreatable > 0 && dirty && (
        <p className="text-xs text-gray-500">{t('{n} movements come from the ledger only and can’t be changed here; they will wait to be applied by Claude.', { n: current.notTreatable })}</p>
      )}

      {!subset && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('Apply to')}</span>
          <div className="inline-flex flex-wrap rounded-lg border border-gray-200 bg-white p-0.5 dark:border-gray-700 dark:bg-gray-900" role="group">
            {scopeBtn('whole_case', t('Only this case'))}
            {scopeBtn('similar', similar ? t('Also similar cases this season ({n})', { n: similar.count }) : t('Also similar cases this season'), !similar?.count)}
            {scopeBtn('rule_from_now_on', t('Make it the rule from now on'))}
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-gray-100 pt-4 dark:border-gray-800">
        <p className="text-xs text-gray-500">
          {!check.ok ? t(check.error!) : keeps
            ? t('Keeps the current treatment: {n} movements will be marked reviewed.', { n: nMovements.toLocaleString('it-IT') })
            : textOnly
              ? t('Only text: saved for Claude to apply. The ledger does not change yet.')
              : t('Changes the ledger now: {n} movements, marked reviewed.', { n: nMovements.toLocaleString('it-IT') })}
          {subset && <> · {formatAmount(total)}</>}
        </p>
        <div className="flex items-center gap-2">
          {onCancel && <button type="button" onClick={onCancel} className="h-10 rounded-lg px-3 text-sm font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>}
          {retry ? (
            <button type="button" disabled={saving} onClick={() => send({ ...retry.payload, retryIds: retry.ids })}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-gray-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-40 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
              {saving ? <Loader2 size={15} className="animate-spin" /> : <RefreshCw size={15} />}{t('Retry')}
            </button>
          ) : (
            <button type="button" disabled={saving || !check.ok} onClick={confirm}
              className="inline-flex h-10 items-center gap-2 rounded-lg bg-gray-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-40 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
              {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}{t('Confirm')}
              <kbd className="ml-1 rounded border border-white/30 px-1 text-[10px] dark:border-gray-900/30">↵</kbd>
            </button>
          )}
        </div>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-400">{t(error)}</p>}
    </div>
  );
};
