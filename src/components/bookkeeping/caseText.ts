import type { CaseRow, DecisionStatus, OpinionKind } from './api';
import { translate, vocab, type BkLang } from './i18n';

export type CaseSection = 'decide' | 'routine' | 'closing';
export const sectionOf = (kind: OpinionKind | null | undefined): CaseSection =>
  kind === 'finding' || kind === 'doubt' ? 'decide' : kind === 'closing' ? 'closing' : 'routine';

/**
 * open = still has movements to do (or the engine asked for more info);
 * decided = the reviewer decided, the engine is applying it (counts as done);
 * done = every movement reviewed.
 */
export type CaseState = 'open' | 'decided' | 'done';
export function caseState(c: Pick<CaseRow, 'n_open' | 'last_decision_status'> & { n_left?: number | null; n_decided?: number | null }): CaseState {
  if (c.last_decision_status === 'needs_info') return 'open';
  const left = c.n_left ?? c.n_open;
  if (Number(left) > 0) return 'open';
  if (Number(c.n_decided ?? 0) > 0 || c.last_decision_status === 'pending_apply') return 'decided';
  return 'done';
}

export const caseTitle = (c: Pick<CaseRow, 'counterparty' | 'account_name' | 'xero_account'>) =>
  c.counterparty?.trim() || c.account_name?.trim() || c.xero_account?.trim() || '—';

/** "Xero account → report lines · unit". Never translates accountant or report-line names. */
export function caseWhat(lang: BkLang, c: Pick<CaseRow, 'xero_account' | 'account_name' | 'report_lines' | 'business_units'>): string {
  const account = c.xero_account || c.account_name || '—';
  const lines = c.report_lines || translate(lang, 'no report line');
  const units = c.business_units ? c.business_units.split(/\s*\|\s*/).map(u => vocab(lang, 'businessUnit', u)).join(' + ') : '';
  return `${account} → ${lines}${units ? ` · ${units}` : ''}`;
}

/**
 * Neutral one-line summary for cases without an opinion, built only from the
 * case fields (no invented AI text).
 */
export function neutralSummary(lang: BkLang, c: Pick<CaseRow, 'n_movements' | 'xero_account' | 'account_name' | 'report_lines' | 'business_units' | 'accrual_rules'>): string {
  const n = Number(c.n_movements);
  const head = translate(lang, n === 1 ? '1 movement' : '{n} movements', { n: n.toLocaleString('it-IT') });
  const rule = c.accrual_rules ? c.accrual_rules.split(/\s*\|\s*/).map(r => vocab(lang, 'rule', r)).join(', ') : '';
  return `${head} · ${caseWhat(lang, c)}${rule ? ` · ${rule}` : ''}`;
}

export const DECISION_STATUS_LABEL: Record<DecisionStatus, string> = {
  pending_apply: 'Waiting to be applied by Claude', applied: 'Applied', needs_info: 'Needs info', withdrawn: 'Withdrawn',
};
export const SCOPE_LABEL: Record<string, string> = {
  this_movement: 'One movement', selected_movements: 'Selected movements', whole_case: 'Whole case', rule_from_now_on: 'Rule from now on',
};

/** What was answered, in one line. */
export function decisionAnswer(lang: BkLang, d: { chosen_option?: string | null; free_text?: string | null; split?: string | null | unknown }): string {
  let parts = 0;
  try { const s = typeof d.split === 'string' ? JSON.parse(d.split) : d.split; parts = Array.isArray(s?.parts) ? s.parts.length : 0; } catch { parts = 0; }
  const bits = [d.chosen_option, parts ? translate(lang, 'Split in {n} parts', { n: parts }) : null, d.free_text ? `“${d.free_text}”` : null].filter(Boolean);
  return bits.join(' · ') || '—';
}

/** Review comments carry tags for bulk batches and decisions; show them in words. */
export function reviewComment(bk: { t: (k: string, v?: Record<string, string | number>) => string }, comment: string): string {
  const m = /^(batch|decision):([0-9A-Za-z-]+)\s*(.*)$/s.exec(comment);
  if (!m) return `“${comment}”`;
  const head = m[1] === 'batch' ? bk.t('Bulk approval #{id}', { id: m[2].slice(0, 8) }) : bk.t('By decision #{id}', { id: m[2].slice(0, 8) });
  return m[3] ? `${head} · “${m[3]}”` : head;
}
