import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, PenLine, Scissors, Sparkles } from 'lucide-react';
import { bkFetch, postDecision, type CaseRow, type DecisionLogRow, type DecisionPayload } from './api';
import { FREE_TEXT_MAX, keepsTreatment, prefillFromDecision, validateAnswer, type SplitInput, type Timing } from './decisionRules';
import { PublishedCancelled } from './publishedConfirm';
import { PreviewBar, SplitEditor, TimingPicker, emptyPart, timingPreview } from './DecisionInputs';
import { formatAmount } from '../../utils/bookkeepingFormat';
import type { Bk } from './useBk';

type Choice = { type: 'option'; value: string } | { type: 'other' } | { type: 'split' } | null;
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

/**
 * The question of a case: presets (suggested one pre-selected), always "Other…"
 * and "Split…", optional timing with a month preview, and the scope.
 */
export const QuestionBlock: React.FC<Props> = ({ bk, c, subset, reportLines, command, onDone, onCancel, previous }) => {
  const { t } = bk;
  const options = c.options;
  const prefill = useMemo(() => (previous ? prefillFromDecision(previous, options) : null), [previous, options]);
  const initial: Choice = prefill ? prefill.choice : c.suggested_option && options.includes(c.suggested_option) ? { type: 'option', value: c.suggested_option } : null;
  const [choice, setChoice] = useState<Choice>(initial);
  const [freeText, setFreeText] = useState(prefill?.freeText ?? '');
  const [split, setSplit] = useState<SplitInput>(prefill?.split ?? { mode: 'percent', parts: [emptyPart(c.report_lines?.split(' | ')[0] ?? ''), emptyPart()] });
  const [timing, setTiming] = useState<Timing | null>(prefill?.timing ?? null);
  const [showTiming, setShowTiming] = useState(!!prefill?.timing);
  const [scope, setScope] = useState<Scope>(prefill?.scope ?? 'whole_case');
  const [similar, setSimilar] = useState<{ count: number; movements: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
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

  const total = subset ? subset.total : c.amount;
  const refMonth = (c.first_period ?? c.booked_month ?? '').slice(0, 7) || (c.booked_month ?? '');

  const body = useMemo<Record<string, unknown>>(() => ({
    chosenOption: choice?.type === 'option' ? choice.value : null,
    freeText: choice?.type === 'other' ? freeText : choice?.type === 'split' && freeText.trim() ? freeText : null,
    split: choice?.type === 'split' ? split : null,
    timing: choice?.type !== 'split' && showTiming ? timing : null,
  }), [choice, freeText, split, timing, showTiming]);
  const check = validateAnswer(body, options, total);
  const keeps = check.ok && !check.value!.split && !check.value!.timing && keepsTreatment(check.value!.chosenOption, c);

  const confirm = async () => {
    if (!check.ok || saving) { if (!check.ok) setError(check.error!); return; }
    setSaving(true); setError(null);
    const payload: DecisionPayload = {
      caseKey: c.case_key,
      scope: subset ? (subset.keys.length === 1 ? 'this_movement' : 'selected_movements') : scope === 'rule_from_now_on' ? 'rule_from_now_on' : 'whole_case',
      alsoSimilar: !subset && scope === 'similar',
      movementKeys: subset?.keys,
      chosenOption: body.chosenOption as string | null, freeText: body.freeText as string | null, split: body.split, timing: body.timing,
      supersedes: previous?.decision_id ?? null,
    };
    try {
      const r = await postDecision(payload);
      onDone(r.keepsTreatment
        ? t('Reviewed · {n} movements', { n: r.reviewed.toLocaleString('it-IT') })
        : t('Decided · being applied'));
    } catch (e: any) {
      if (e instanceof PublishedCancelled) setError(null);
      else setError(e?.message || 'Could not save the decision');
    } finally { setSaving(false); }
  };
  confirmRef.current = confirm;

  // Keyboard: 1–9 option, O other, S split, Enter confirm (dispatched by the queue).
  useEffect(() => {
    if (!command) return;
    const k = command.key;
    if (/^[1-9]$/.test(k)) { const o = options[Number(k) - 1]; if (o) setChoice({ type: 'option', value: o }); }
    else if (k === 'o') { setChoice({ type: 'other' }); setTimeout(() => textRef.current?.focus(), 0); }
    else if (k === 's') setChoice({ type: 'split' });
    else if (k === 'enter') confirmRef.current();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [command?.n]);

  const answerBtn = (active: boolean) => `group relative flex min-h-[3rem] items-center gap-3 rounded-xl border px-4 py-2.5 text-left text-[15px] transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-400 ${active
    ? 'border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900'
    : 'border-gray-200 bg-white text-gray-900 hover:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:hover:border-gray-500'}`;
  const kbd = (s: string, active: boolean) => <kbd className={`inline-flex h-5 min-w-[1.25rem] items-center justify-center rounded border px-1 text-[11px] font-medium ${active ? 'border-white/40 text-white/80 dark:border-gray-900/30 dark:text-gray-700' : 'border-gray-300 text-gray-500 dark:border-gray-600 dark:text-gray-400'}`}>{s}</kbd>;
  const preview = choice?.type !== 'split' && showTiming && timing ? timingPreview(total, timing, refMonth) : undefined;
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
            <button key={o} type="button" aria-pressed={active} onClick={() => setChoice({ type: 'option', value: o })} className={answerBtn(active)}>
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
        <button type="button" aria-pressed={choice?.type === 'other'} onClick={() => { setChoice({ type: 'other' }); setTimeout(() => textRef.current?.focus(), 0); }} className={answerBtn(choice?.type === 'other')}>
          {kbd('O', choice?.type === 'other')}<PenLine size={16} className="opacity-70" /><span className="flex-1">{t('Other…')}</span>
        </button>
        <button type="button" aria-pressed={choice?.type === 'split'} onClick={() => setChoice({ type: 'split' })} className={answerBtn(choice?.type === 'split')}>
          {kbd('S', choice?.type === 'split')}<Scissors size={16} className="opacity-70" /><span className="flex-1">{t('Split…')}</span>
        </button>
      </div>

      {(choice?.type === 'other' || choice?.type === 'split') && (
        <div>
          <textarea ref={textRef} value={freeText} onChange={e => setFreeText(e.target.value)} rows={2} maxLength={FREE_TEXT_MAX}
            placeholder={t(choice.type === 'other' ? 'Write the answer in your own words (required)' : 'Optional note for the split')}
            className="w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-sm leading-6 outline-none focus:border-gray-400 dark:border-gray-700 dark:bg-gray-900 dark:text-gray-100 dark:focus:border-gray-500" />
        </div>
      )}

      {choice?.type === 'split' && (
        <SplitEditor bk={bk} value={split} onChange={setSplit} total={total} refMonth={refMonth} reportLines={reportLines} />
      )}

      {choice?.type !== 'split' && (
        <div>
          {!showTiming ? (
            <button type="button" onClick={() => setShowTiming(true)} className="text-sm font-medium text-gray-600 underline-offset-4 transition-colors duration-150 hover:text-gray-900 hover:underline dark:text-gray-400 dark:hover:text-white">{t('Change the timing…')}</button>
          ) : (
            <div className="space-y-3 rounded-lg border border-gray-200 p-3 dark:border-gray-700">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium uppercase tracking-wide text-gray-500">{t('Timing')}</span>
                <button type="button" onClick={() => { setShowTiming(false); setTiming(null); }} className="text-xs text-gray-500 hover:text-gray-900 dark:hover:text-white">{t('Keep the current timing')}</button>
              </div>
              <TimingPicker bk={bk} value={timing} onChange={setTiming} />
              {preview !== undefined && <PreviewBar bk={bk} months={preview} />}
            </div>
          )}
        </div>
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
            ? t('Keeps the current treatment: {n} movements will be marked reviewed.', { n: (subset?.keys.length ?? c.n_movements).toLocaleString('it-IT') })
            : t('Changes the treatment: your decision is the approval; the bookkeeping applies it.')}
          {subset && <> · {formatAmount(total)}</>}
        </p>
        <div className="flex items-center gap-2">
          {onCancel && <button type="button" onClick={onCancel} className="h-10 rounded-lg px-3 text-sm font-medium text-gray-600 transition-colors duration-150 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>}
          <button type="button" disabled={saving || !check.ok} onClick={confirm}
            className="inline-flex h-10 items-center gap-2 rounded-lg bg-gray-900 px-4 text-sm font-medium text-white transition-colors duration-150 hover:bg-gray-700 disabled:opacity-40 dark:bg-white dark:text-gray-900 dark:hover:bg-gray-200">
            {saving ? <Loader2 size={15} className="animate-spin" /> : <Check size={15} />}{t('Confirm')}
            <kbd className="ml-1 rounded border border-white/30 px-1 text-[10px] dark:border-gray-900/30">↵</kbd>
          </button>
        </div>
      </div>
      {error && <p className="text-sm text-red-700 dark:text-red-400">{t(error)}</p>}
    </div>
  );
};
