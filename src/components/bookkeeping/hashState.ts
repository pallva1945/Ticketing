/**
 * URL-hash state for Bookkeeping (pure, DOM-free so it can be tested):
 *   #bookkeeping?tab=search&q=…&status=…        list with filters
 *   #bookkeeping?movement=<key>                  full-page movement view
 *   #bookkeeping?tab=search&group=entry          search grouped by accountant entry
 */
export type Tab = 'review' | 'search';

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
    tab: params.get('tab') === 'search' ? 'search' : 'review',
    filters,
    movement: params.get('movement') || null,
    // 'registration' is the older name of the same toggle; old links keep working.
    group: params.get('group') === 'entry' || params.get('group') === 'registration',
    explicit,
  };
}

export function buildHash(state: { tab: Tab; filters: FilterState; movement?: string | null; group?: boolean; all?: boolean }): string {
  if (state.movement) return `#bookkeeping?movement=${encodeURIComponent(state.movement)}`;
  const query = toQuery(state.filters);
  const extra = [state.group && state.tab === 'search' ? 'group=entry' : '', state.all ? 'all=1' : ''].filter(Boolean).join('&');
  return `#bookkeeping?tab=${state.tab}${query ? `&${query}` : ''}${extra ? `&${extra}` : ''}`;
}

export function movementHref(key: string): string {
  return buildHash({ tab: 'review', filters: {}, movement: key });
}
