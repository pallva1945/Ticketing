import { withPublishedConfirm } from './publishedConfirm';
import type { TreatmentPart } from './decisionRules';

/** 'decided' = covered by a decision waiting to be applied (the decision is the approval). */
export type ReviewStatus = 'unreviewed' | 'reviewed' | 'changed_since_review' | 'decided';

export interface MovementRow {
  movement_key: string;
  source: string | null;
  movement_date: string | null;
  booked_month: string | null;
  company: string | null;
  description: string | null;
  document_ref: string | null;
  registration_no: string | null;
  account_code: string | null;
  account_name: string | null;
  subaccount_name: string | null;
  xero_account: string | null;
  xero_pl_section: string | null;
  debit: number | null;
  credit: number | null;
  amount_booked: number | null;
  ledger_amount: number | null;
  in_ledger: boolean | null;
  n_lines: number | null;
  first_period: string | null;
  last_period: string | null;
  report_lines: string | null;
  accrual_rules: string | null;
  business_units: string | null;
  flag: string | null;
  to_review: string | null;
  review_status: ReviewStatus;
  reviewed_by: string | null;
  reviewer_name: string | null;
  reviewed_at: string | null;
  journal_row_id?: number | null;
  entry_nature?: string | null;
  entry_types?: string | null;
  review_comment?: string | null;
  line_in_entry?: number | null;
  rows_in_entry?: number | null;
  entry_group_key?: string | null;
  counterparty?: string | null;
  subaccount_code?: string | null;
  xero_code?: string | null;
  explanation?: string | null;
  explanation_author_kind?: 'person' | 'assistant' | string | null;
  pending_decision_id?: string | null;
  applied_decision_id?: string | null;
  auto_explanation?: string | null;
  // Detail-only fields
  accountant_section?: string | null;
  journal_entry_type?: string | null;
  xero_group?: string | null;
  model_line?: string | null;
  reclass_source?: string | null;
  mapping_note?: string | null;
  loaded_on?: string | null;
  rule_sources?: string | null;
  classifications?: string | null;
  explanation_author?: string | null;
  explanation_author_name?: string | null;
  explanation_written_at?: string | null;
  ai_opinion?: string | null;
  ai_confidence?: string | null;
  ai_basis?: string | null;
  ai_author?: string | null;
  ai_written_at?: string | null;
}

export interface ExplanationVersion {
  explanation: string; language: string | null; author: string | null; author_name: string | null;
  author_kind: string | null; written_at: string | null;
}

export interface MovementDetail {
  movement: MovementRow; lines: TreatmentLine[]; reviews: ReviewEntry[];
  explanations: ExplanationVersion[]; entry: MovementRow[]; aiFeedback: AiFeedback | null;
  case?: CaseRow | null; decisions?: DecisionLogRow[];
  /** Set when the movement's treatment was changed in Bookkeeping. */
  changed?: { decisionId: string; decidedBy: string | null; decidedByName: string | null; decidedAt: string | null; before: { report_line: string; amount: number }[]; after: { report_line: string; amount: number }[];
    parts?: { share: number; report_line: string | null; category: string | null; subcategory: string | null; detail: string | null }[] } | null;
}

export type AiVerdict = 'agree' | 'disagree';
export interface AiFeedback { verdict: AiVerdict; comment: string | null; user_email: string | null; user_name: string | null; created_at: string | null }

/** One accountant entry (company + registration no. + entry date) in grouped search. */
export interface EntryGroup {
  group_key: string; entry_group_key: string | null; company: string | null; registration_no: string | null; movement_date: string | null;
  n: number; debit: number; credit: number; net: number; rows_in_entry: number | null; counterparty: string | null;
  description: string | null; document_ref: string | null; reviewed: number; in_ledger: number;
}
export interface GroupsResponse {
  grouped: true; groups: EntryGroup[]; groupTotal: number; total: number; page: number; pageSize: number;
  totals: { debit: number; credit: number; net: number };
}

export interface TreatmentLine {
  period: string | null; entry_type: string | null; description: string | null; business_unit: string | null;
  report_line: string | null; statement_section: string | null; category: string | null; subcategory: string | null;
  detail: string | null; accrual_rule: string | null; rule_source: string | null; split_weight: number | null;
  amount_booked: number | null; amount: number | null;
}
export interface ReviewEntry { status: string; reviewed_by: string | null; reviewer_name: string | null; reviewed_at: string | null; comment: string | null }

export interface MovementsResponse {
  grouped?: false;
  rows: MovementRow[]; total: number; page: number; pageSize: number;
  totals: { debit: number; credit: number; net: number };
}
export interface SummaryResponse {
  counters: { unreviewed: number; reviewed: number; changed_since_review: number; decided: number; total: number };
  /** reviewed includes decided (both count as done). */
  months: { month: string; total: number; reviewed: number; changed: number; decided: number }[];
}
export interface Facets {
  companies: string[]; bookedMonths: string[]; plSections: string[]; reportLines: string[];
  businessUnits: string[]; accrualRules: string[]; periods: string[]; counterparties: string[];
}

export { FILTER_KEYS, toQuery, type FilterState, type Tab } from './hashState';

export class BookkeepingError extends Error {
  constructor(message: string, public status: number, public code?: string, public months?: string[], public data?: Record<string, any>) { super(message); }
}

// ---- Workload (read-only calculated hours) -------------------------------------
export interface WorkloadTask {
  taskType: string; taskName: string; unit: string;
  minutesPerUnit: number; unitsNeeded: number; unitsDone: number;
  hoursNeeded: number; hoursDone: number; hoursLeft: number;
}
export interface WorkloadMonth { period: string; hoursNeeded: number; hoursDone: number; hoursLeft: number; tasks: WorkloadTask[] }
export interface WorkloadResponse { months: WorkloadMonth[] }

export async function bkFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/bookkeeping${path}`, { credentials: 'include', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new BookkeepingError(data.message || 'Request failed', res.status, data.code, data.months, data);
  return data as T;
}

export async function postReview(keys: string[], action: 'review' | 'unreview', comment = '') {
  return postJson<{ count: number; status: string; batchId: string | null }>('/reviews', { keys, action, comment });
}

export async function postAiFeedback(key: string, verdict: AiVerdict, comment: string) {
  return bkFetch<{ success: true; verdict: AiVerdict }>('/ai-feedback', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, verdict, comment }),
  });
}

export async function postExplanation(key: string, explanation: string, language: 'en' | 'it') {
  return bkFetch<{ success: true }>('/explanations', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, explanation, language }),
  });
}

// ---- Stage 2: review by cases -------------------------------------------------
export type OpinionKind = 'finding' | 'doubt' | 'routine' | 'closing';
export type DecisionStatus = 'pending_apply' | 'applied' | 'needs_info' | 'withdrawn';

export interface CaseRow {
  case_key: string; booked_month: string | null; company: string | null; counterparty: string | null;
  xero_account: string | null; account_name: string | null; report_lines: string | null; accrual_rules: string | null;
  business_units: string | null; source: string | null; n_movements: number; amount_booked: number | null;
  ledger_amount: number | null; amount: number; first_period: string | null; last_period: string | null;
  n_reviewed: number; n_open: number; n_flagged: number; mapping_notes: string | null; sample_descriptions: string | null;
  sample_documents: string | null; opinion_kind: OpinionKind; opinion: string | null; question: string | null;
  options: string[]; suggested_option: string | null; confidence: string | null; opinion_author: string | null;
  opinion_written_at: string | null; last_decision_id: string | null; last_chosen_option: string | null;
  last_free_text: string | null; last_scope: string | null; last_decision_status: DecisionStatus | null;
  last_decided_by: string | null; last_decided_at: string | null; priority_rank: number;
  /** Left to do (unreviewed or changed) and decided (waiting to be applied). */
  n_left?: number; n_decided?: number; open_amount?: number; last_applied_note?: string | null; last_decided_by_name?: string | null;
  /** 'bk_treatments' when the latest decision changed the ledger in Bookkeeping; `last_change` = before/after JSON. */
  last_ledger?: string | null; last_change?: string | null; last_applied_at?: string | null;
}

export interface CaseMonth {
  booked_month: string; opinion_kind: OpinionKind; cases: number; open_cases: number;
  movements: number; open_movements: number; pending_decisions: number; needs_info?: number;
}

export interface DecisionLogRow {
  decision_id: string; case_key: string | null; n_movements: number | null; movement_keys?: string[] | null;
  supersedes?: string | null; revert_of?: string | null; from_case?: string | null; scope: string; question: string | null;
  chosen_option: string | null; free_text: string | null; split: string | null; proposed_treatment: string | null;
  status: DecisionStatus; decided_by: string | null; decided_by_name: string | null; decided_at: string | null;
  status_by?: string | null; status_by_name?: string | null; status_at?: string | null; applied_at: string | null; applied_note: string | null;
  counterparty: string | null; account_name: string | null; xero_account: string | null; booked_month: string | null; opinion_kind: OpinionKind | null;
}

export interface DecisionPayload {
  caseKey: string; scope: 'this_movement' | 'selected_movements' | 'whole_case' | 'rule_from_now_on'; alsoSimilar?: boolean;
  movementKeys?: string[]; chosenOption?: string | null; freeText?: string | null; split?: unknown; timing?: unknown;
  /** "Change this decision": the decision this one replaces. */
  supersedes?: string | null;
  /** How it should be booked: applied to the ledger at once. */
  treatment?: { parts: TreatmentPart[] } | null;
  /** Retry after a partial failure, with the ids the server returned. */
  retryIds?: string[];
}
export interface LedgerMonths { month: string; pv: number; vb: number; excluded: number }
export interface LedgerChange { before: { lines: { report_line: string; amount: number }[]; months: LedgerMonths[] }; after: { lines: { report_line: string; amount: number }[]; months: LedgerMonths[] } }
export interface DecisionResult {
  decisionIds: string[]; cases: number; covered: number; keepsTreatment: boolean; reviewed: number;
  applied?: boolean; appliedMovements?: number; pendingMovements?: number; change?: LedgerChange;
}
export interface CurrentTreatment {
  movements: number; treatable: number; notTreatable: number;
  lines: { month: string; report_line: string | null; amount: number; category?: string | null; subcategory?: string | null; detail?: string | null }[];
  months: LedgerMonths[]; activeDecisionId: string | null; activeParts: TreatmentPart[] | null;
}
export const currentTreatment = (q: { case?: string; keys?: string[] }) => {
  const p = new URLSearchParams();
  if (q.case) p.set('case', q.case);
  if (q.keys?.length) p.set('keys', q.keys.join(','));
  return bkFetch<CurrentTreatment>(`/treatment/current?${p.toString()}`);
};
export interface ClassificationRow { category: string | null; subcategory: string | null; detail: string | null; n: number }
export const fetchClassification = (line: string) => bkFetch<{ rows: ClassificationRow[] }>(`/classification?line=${encodeURIComponent(line)}`);
export const fetchReportLines = () => bkFetch<{ lines: { report_line: string; statement_section: string | null }[] }>('/report-lines');

/** Every write goes through the published-month confirmation. */
function postJson<T>(path: string, body: Record<string, unknown>) {
  return withPublishedConfirm(b => bkFetch<T>(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(b) }), body);
}

export const postDecision = (payload: DecisionPayload) => postJson<DecisionResult>('/decisions', { ...payload });
export const approveCases = (body: { caseKeys: string[] } | { closingMonth: string }) => postJson<{ cases: number; count: number; batchId: string }>('/cases/approve', { ...body });
/** Pending → withdrawn; applied → a new decision that puts it back as before. */
export const withdrawDecision = (id: string) => postJson<{ success: true; reverted: boolean; applied?: boolean; decisionId?: string; change?: LedgerChange }>(`/decisions/${encodeURIComponent(id)}/withdraw`, {});
export const reopenCase = (caseKey: string, reason: string) => postJson<{ count: number }>(`/cases/${encodeURIComponent(caseKey)}/reopen`, { reason });
export const undoBatch = (batchId: string) => postJson<{ count: number }>(`/reviews/batches/${encodeURIComponent(batchId)}/undo`, {});

export interface DecisionHistoryRow {
  decision_id: string; case_key: string | null; n_movements: number | null; scope: string; chosen_option: string | null;
  free_text: string | null; split: string | null; supersedes: string | null; revert_of: string | null; from_case: string | null;
  movement_keys: string[] | null; proposed_treatment: string | null;
  status: DecisionStatus; decided_by: string | null; decided_by_name: string | null; decided_at: string | null;
  applied_at: string | null; applied_note: string | null;
}
export interface ReviewBatch {
  batch_id: string; reviewed_by: string | null; reviewer_name: string | null; reviewed_at: string | null;
  n: number; n_active: number; months: string[] | null;
}
export const decisionHistory = (target: { case?: string; movement?: string; decision?: string }) =>
  bkFetch<{ history: DecisionHistoryRow[] }>(`/decisions/history?${new URLSearchParams(target as Record<string, string>).toString()}`);

// ---- Read-only Invoices and Preview ---------------------------------------------
export type InvoiceStatus = 'journal' | 'differs' | 'not_yet' | 'other';
export interface InvoiceRow {
  docId: string; batch: string | null; supplierName: string | null; supplierVat: string | null; docType: string | null;
  docNumber: string | null; docDate: string | null; month: string | null; net: number; total: number; creditNote: boolean;
  competenceStart: string | null; competenceEnd: string | null; matchStatus: string | null; status: InvoiceStatus;
  journalMonth: string | null; registrationNo: string | null; sourceFile: string | null; proposedRows: number;
}
export interface InvoiceMonthSummary { month: string; count: number; net: number; journal: number; notYet: number; differs: number }
export interface InvoicesResponse {
  updatedAt: string; page: number; pageSize: number; sort: string; months: InvoiceMonthSummary[]; total: number; net: number; rows: InvoiceRow[];
}
export interface ProposedRow {
  period: string | null; reportLine: string | null; statementSection: string | null; businessUnit: string | null;
  category: string | null; subcategory: string | null; accrualRule: string | null; amount: number; basis: string | null; status: string | null;
}
export interface InvoiceDetailResponse { updatedAt: string; invoice: InvoiceRow; proposed: ProposedRow[] }
export interface OriginSplit { ledger: number; invoice: number; estimate: number }
export interface EstimateNote { category: string | null; detail: string | null; amount: number; basis: string | null }
export interface PreviewLine {
  reportLine: string; section: string; inEbitda: boolean; actual: number; budget: number | null; difference: number | null;
  origins: OriginSplit; estimates: EstimateNote[];
}
export interface PreviewMonth {
  month: string; inProgress: boolean; revenue: number; costs: number; ebitda: number; budgetEbitda: number; difference: number;
  revenueOrigins: OriginSplit; costOrigins: OriginSplit; lines: PreviewLine[];
}
export interface PreviewResponse {
  updatedAt: string; currentMonth: string; months: PreviewMonth[];
  totals: { revenue: number; costs: number; ebitda: number; budgetEbitda: number; difference: number; months: number };
}
