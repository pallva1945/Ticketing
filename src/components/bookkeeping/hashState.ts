/**
 * URL-hash state for Bookkeeping (pure, DOM-free so it can be tested):
 *   #bookkeeping?tab=search&q=…&status=…        list with filters
 *   #bookkeeping?movement=<key>                  full-page movement view
 *   #bookkeeping?tab=search&group=entry          search grouped by accountant entry
 *   #bookkeeping?tab=invoices&bookedMonth=2026-11&status=not_yet   read-only invoices
 *   #bookkeeping?tab=preview                     read-only PV monthly preview
 */
export type Tab = 'review' | 'search' | 'invoices' | 'preview';
const TABS: Tab[] = ['review', 'search', 'invoices', 'preview'];
/** Review tab views: cases (default), the row table, or the decisions log. */
export type ReviewView = 'cases' | 'rows' | 'decisions';

export interface FilterState {
  q?: string; inLedger?: string; status?: string; bookedMonth?: string; period?: string; company?: string;
  reportLine?: string; businessUnit?: string; accrualRule?: string; flagged?: string; amountMin?: string;
  amountMax?: string; dateFrom?: string; dateTo?: string; account?: string; plSection?: string; side?: string;
  aiOpinion?: string; counterparty?: string; entryGroup?: string; sort?: string; page?: string;
}
export const FILTER_KEYS: (keyof FilterState)[] = [
  'q', 'inLedger', 'status', 'bookedMonth', 'period', 'company', 'reportLine', 'businessUnit', 'accrualRule',
  'flagged', 'amountMin', 'amountMax', 'dateFrom', 'dateTo', 'account', 'plSection', 'side', 'aiOpinion', 'counterparty',
  'entryGroup', 'sort', 'page',
];

export interface HashState {
  tab: Tab;
  filters: FilterState;
  movement: string | null;
  group: boolean;
  view: ReviewView;
  /** Case to focus in the Cases view. */
  caseKey: string | null;
  /** Decision to show in the Decisions view. */
  decision: string | null;
  /** True when the link carried explicit filters, so defaults must not override them. */
  explicit: boolean;
}

export function toQuery(filters: FilterState): string {
  const params = new URLSearchParams();
  for (const key of FILTER_KEYS) {
    const value = filters[key];
    if (value !== undefined && value !== '') params.set(key, value);
  }
  return params.toString();
}

export function isBookkeepingHash(hash: string): boolean {
  const h = hash.replace(/^#/, '');
  return h === 'bookkeeping' || h.startsWith('bookkeeping?');
}

export function parseHash(hash: string): HashState {
  const h = hash.replace(/^#/, '');
  const query = h.includes('?') ? h.slice(h.indexOf('?') + 1) : '';
  const params = new URLSearchParams(query);
  const filters: FilterState = {};
  for (const key of FILTER_KEYS) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  const explicit = Object.keys(filters).some(k => k !== 'sort' && k !== 'page') || params.has('all');
  return {
    tab: (TABS as string[]).includes(params.get('tab') ?? '') ? params.get('tab') as Tab : 'review',
    filters,
    movement: params.get('movement') || null,
    // 'registration' is the older name of the same toggle; old links keep working.
    group: params.get('group') === 'entry' || params.get('group') === 'registration',
    view: params.get('view') === 'rows' ? 'rows' : params.get('view') === 'decisions' ? 'decisions' : 'cases',
    caseKey: params.get('case') || null,
    decision: params.get('decision') || null,
    explicit,
  };
}

export function buildHash(state: { tab: Tab; filters: FilterState; movement?: string | null; group?: boolean; all?: boolean; view?: ReviewView; caseKey?: string | null; decision?: string | null }): string {
  if (state.movement) return `#bookkeeping?movement=${encodeURIComponent(state.movement)}`;
  const query = toQuery(state.filters);
  const review = state.tab === 'review';
  const extra = [
    review && state.view && state.view !== 'cases' ? `view=${state.view}` : '',
    review && state.caseKey ? `case=${encodeURIComponent(state.caseKey)}` : '',
    review && state.decision ? `decision=${encodeURIComponent(state.decision)}` : '',
    state.group && state.tab === 'search' ? 'group=entry' : '', state.all ? 'all=1' : '',
  ].filter(Boolean).join('&');
  return `#bookkeeping?tab=${state.tab}${query ? `&${query}` : ''}${extra ? `&${extra}` : ''}`;
}

/** Link to a case in the Cases view of its month. */
export function caseHref(caseKey: string, month?: string | null): string {
  return buildHash({ tab: 'review', filters: month ? { bookedMonth: month } : {}, view: 'cases', caseKey });
}

export function movementHref(key: string): string {
  return buildHash({ tab: 'review', filters: {}, movement: key });
}

/** Link to one decision (with its full history) in the Decisions view. */
export function decisionHref(id: string): string {
  return buildHash({ tab: 'review', filters: {}, view: 'decisions', decision: id });
}
