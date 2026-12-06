export type ReviewStatus = 'unreviewed' | 'reviewed' | 'changed_since_review';
export type Tab = 'review' | 'search';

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
}

export interface TreatmentLine {
  period: string | null; entry_type: string | null; description: string | null; business_unit: string | null;
  report_line: string | null; statement_section: string | null; category: string | null; subcategory: string | null;
  detail: string | null; accrual_rule: string | null; rule_source: string | null; split_weight: number | null;
  amount_booked: number | null; amount: number | null;
}
export interface ReviewEntry { status: string; reviewed_by: string | null; reviewer_name: string | null; reviewed_at: string | null; comment: string | null }

export interface MovementsResponse {
  rows: MovementRow[]; total: number; page: number; pageSize: number;
  totals: { debit: number; credit: number; net: number };
}
export interface SummaryResponse {
  counters: { unreviewed: number; reviewed: number; changed_since_review: number; total: number };
  months: { month: string; total: number; reviewed: number; changed: number }[];
}
export interface Facets {
  companies: string[]; bookedMonths: string[]; plSections: string[]; reportLines: string[];
  businessUnits: string[]; accrualRules: string[]; periods: string[];
}

/** Filter state; mirrored into the URL hash so a search can be bookmarked. */
export interface FilterState {
  q?: string; inLedger?: string; status?: string; bookedMonth?: string; period?: string; company?: string;
  reportLine?: string; businessUnit?: string; accrualRule?: string; flagged?: string; amountMin?: string;
  amountMax?: string; dateFrom?: string; dateTo?: string; account?: string; plSection?: string; side?: string;
  sort?: string; page?: string;
}
export const FILTER_KEYS: (keyof FilterState)[] = [
  'q', 'inLedger', 'status', 'bookedMonth', 'period', 'company', 'reportLine', 'businessUnit', 'accrualRule',
  'flagged', 'amountMin', 'amountMax', 'dateFrom', 'dateTo', 'account', 'plSection', 'side', 'sort', 'page',
];

export function toQuery(filters: FilterState): string {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value !== undefined && value !== '') params.set(key, value);
  }
  return params.toString();
}

export function readHashState(): { tab: Tab; filters: FilterState } {
  const [, query = ''] = window.location.hash.replace(/^#/, '').split('?');
  const params = new URLSearchParams(query);
  const filters: FilterState = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  return { tab: params.get('tab') === 'search' ? 'search' : 'review', filters };
}

export function writeHashState(tab: Tab, filters: FilterState) {
  const query = toQuery(filters);
  const hash = `#bookkeeping?tab=${tab}${query ? `&${query}` : ''}`;
  if (window.location.hash !== hash) window.history.replaceState(null, '', hash);
}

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
