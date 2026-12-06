export type ReviewStatus = 'unreviewed' | 'reviewed' | 'changed_since_review';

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
  counters: { unreviewed: number; reviewed: number; changed_since_review: number; total: number };
  months: { month: string; total: number; reviewed: number; changed: number }[];
}
export interface Facets {
  companies: string[]; bookedMonths: string[]; plSections: string[]; reportLines: string[];
  businessUnits: string[]; accrualRules: string[]; periods: string[]; counterparties: string[];
}

export { FILTER_KEYS, toQuery, type FilterState, type Tab } from './hashState';

export class BookkeepingError extends Error {
  constructor(message: string, public status: number) { super(message); }
}

export async function bkFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/api/bookkeeping${path}`, { credentials: 'include', ...init });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.success === false) throw new BookkeepingError(data.message || 'Request failed', res.status);
  return data as T;
}

export async function postReview(keys: string[], action: 'review' | 'unreview', comment = '') {
  return bkFetch<{ count: number; status: string }>('/reviews', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys, action, comment }),
  });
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
