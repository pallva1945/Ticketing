import { LIVE_SOURCE_IDS, type CRMLiveSourceId, type CRMPersonRow } from '../../crm/types';

/** Client shapes of the /api/crm/unified routes (see server/crmUnifiedRoutes.ts). */

export type CRMTab = 'overview' | 'people' | 'ticketing' | 'merchandising' | 'membership' | 'schoolCup' | 'sponsorship' | 'hospitality' | 'companies';
export const CRM_TABS: CRMTab[] = ['overview', 'people', 'ticketing', 'merchandising', 'membership', 'schoolCup', 'sponsorship', 'hospitality', 'companies'];

export interface CRMHashState {
  tab: CRMTab;
  q: string;
  source: CRMLiveSourceId[];
  season: string;
  combo: string;
  segment: string;
  person: string;
}

export function readCRMHash(hash = window.location.hash): CRMHashState {
  const raw = hash.replace(/^#/, '');
  const params = new URLSearchParams(raw.startsWith('crm?') ? raw.slice(4) : '');
  const tab = params.get('tab') as CRMTab | null;
  return {
    tab: tab && CRM_TABS.includes(tab) ? tab : (params.get('person') ? 'people' : 'overview'),
    q: params.get('q') || '',
    source: (params.get('source') || '').split(',').filter((s): s is CRMLiveSourceId => (LIVE_SOURCE_IDS as string[]).includes(s)),
    season: params.get('season') || '',
    combo: params.get('combo') || '',
    segment: params.get('segment') || '',
    person: params.get('person') || '',
  };
}

export function crmHash(state: Partial<CRMHashState>): string {
  const params = new URLSearchParams();
  if (state.tab && state.tab !== 'overview') params.set('tab', state.tab);
  if (state.q) params.set('q', state.q);
  if (state.source?.length) params.set('source', state.source.join(','));
  if (state.season) params.set('season', state.season);
  if (state.combo) params.set('combo', state.combo);
  if (state.segment) params.set('segment', state.segment);
  if (state.person) params.set('person', state.person);
  const qs = params.toString();
  return qs ? `#crm?${qs}` : '#crm';
}

export interface CRMSummary {
  sponsorOverview?: ReturnType<typeof import('../../crm/sponsors').sponsorIndex>['overview'];
  season: string; seasons: string[]; currentSeason: string; previousSeason: string;
  visible: CRMLiveSourceId[]; missing: { source: CRMLiveSourceId; code: string }[]; warnings: string[]; builtAt: string;
  kpis: {
    people: number; companies: number; reachableEmail: number; reachablePhone: number;
    anonymousMerch: { sales: number; amount: number } | null;
    marketingConsent: { yes: number; known: number } | null;
  };
  overlap: { combo: string; sources: CRMLiveSourceId[]; people: number; spend: number }[];
  crossSell: { id: string; available: boolean; count: number }[];
  spendBySourceCount: { sources: number; people: number; spend: number; avg: number }[];
  demographics: {
    age: { key: string; count: number }[]; gender: { key: string; count: number }[];
    provinces: { key: string; count: number }[]; cities: { key: string; count: number }[];
    provincesUnknown: number; citiesUnknown: number;
  };
  dataQuality: { sharedEmails: number; peopleOnSharedEmails: number; lowConfidencePeople: number };
  bySource: { source: CRMLiveSourceId; people: number; companies: number; notLinked: number; notLinkedCount: number; total: number; sourceTotal: number | null }[];
  newPerMonth: ({ month: string } & Partial<Record<CRMLiveSourceId, number>>)[];
  top: { id: string; name: string; ticketing: number; merchandising: number; membership: number; hospitality:number; total: number }[];
  sourceTotals: Record<string, number>;
}

export interface CRMPeoplePage {
  sponsorOptions?: {key:string; name:string}[];
  total: number; page: number; pages: number; pageSize: number;
  totals: { spend: number; withEmail: number };
  rows: CRMPersonRow[];
  visible: CRMLiveSourceId[]; missing: { source: CRMLiveSourceId; code: string }[]; seasons: string[]; builtAt: string;
}

export interface CRMProfile {
  person: CRMPersonRow;
  visible: CRMLiveSourceId[];
  details: { shopAccounts?:import('../../types/shopDetails').ShopAccount[]; addresses:string[]; names: string[]; emails: string[]; phones: string[]; dob: string; gender: string; province: string; city: string; marketingConsent: boolean | null };
  perSource: {
    source: CRMLiveSourceId; roles: string[]; seasons: string[];
    ticketingSpend: number; ticketsBought: number; ticketsUsed: number; merchSpend: number; merchOrders: number;
    hospitalitySpend:number; membershipSpend: number; membership: { package: string; status: string; tier?: string } | null; firstSeen: string; lastActivity: string;
  }[];
  timeline: { source: CRMLiveSourceId; kind: string; date: string; season: string; description: string; category: string;
    quantity: number; passValue?:number; amountNet: number; shop?:import('../../types/shopDetails').ShopVisit; items?: string[]; status?: string }[];
}

export class CRMApiError extends Error {
  constructor(public status: number, public code: string) { super(code); }
}

export async function crmGet<T>(path: string, params?: URLSearchParams): Promise<T> {
  const url = params && params.toString() ? `${path}?${params}` : path;
  const res = await fetch(url, { credentials: 'include', cache: 'no-store' });
  const body = await res.json().catch(() => null);
  if (!res.ok || !body?.success) throw new CRMApiError(res.status, body?.code || 'crm_unavailable');
  return body as T;
}

export const formatEuro = (n: number) => `€${Math.round(n).toLocaleString('it-IT')}`;
export const formatEuroCents = (n: number) => `€${n.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
export const formatDay = (iso: string) => (iso ? iso.slice(0, 10).split('-').reverse().join('/') : '—');
