/**
 * Unified CRM: shared shapes for the source adapters (server), the identity step (server)
 * and the CRM page. Personal data only ever travels server → page through the
 * paginated /api/crm/unified routes; the browser never receives the raw source tables.
 */

export type CRMSourceId = 'ticketing' | 'merchandising' | 'membership' | 'schoolCup' | 'sponsorship' | 'hospitality' | 'fnb' | 'tv';
export type CRMLiveSourceId = 'ticketing' | 'merchandising' | 'membership' | 'schoolCup' | 'sponsorship' | 'hospitality';
export const LIVE_SOURCE_IDS: CRMLiveSourceId[] = ['ticketing', 'merchandising', 'membership', 'schoolCup', 'sponsorship', 'hospitality'];

/** buyer = paid (ticketing, membership payer); holder = on the ticket; member = membership holder; customer = shop customer. */
export type CRMRole = 'buyer' | 'holder' | 'member' | 'customer' | 'student' | 'sponsor contact' | 'sponsor company' | 'guest' | 'hospitality company';

/** One appearance of a person (or company) in one source. Many rows of a source may share one contact. */
export interface CRMContact {
  shopAccounts?: import('../types/shopDetails').ShopAccount[];
  cardIds?: string[];
  warehouseContactId?: string;
  shopCustomerIds?: string[];
  source: CRMLiveSourceId;
  /** Unique within the source; transactions point at it. */
  ref: string;
  role: CRMRole;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  /** ISO YYYY-MM-DD or ''. */
  dob: string;
  gender: 'M' | 'F' | '';
  province: string;
  city: string;
  isCompany: boolean;
  /** XShop marketing consent: true/false when the account says so, undefined when unknown or not a shop source. */
  marketingConsent?: boolean;
  program?: { tier: string; package: string };
  address?: string; hostKey?: string;
  sponsorKey?: string; sponsorSeason?: string;
  student?: { school: string; attended: boolean | null; entries: number; edition: string };
}

export type CRMTransactionKind = 'ticket_bought' | 'ticket_used' | 'merch_order' | 'membership' | 'membership_paid' | 'hospitality_used' | 'hospitality_paid';

export interface CRMTransaction {
  source: CRMLiveSourceId;
  contactRef: string;
  kind: CRMTransactionKind;
  /** ISO date-time or ''. */
  date: string;
  /** Club season, e.g. '26/27'. */
  season: string;
  description: string;
  /** Ticketing: sell type (ABB, TIX, CORP…); merch: 'order'; membership: package. */
  category: string;
  passValue?: number;
  companyKey?: string;
  quantity: number;
  /** Net amount counted for the contact (0 on 'ticket_used' and 'membership_paid', so nothing counts twice). */
  amountNet: number;
  /** Merch: product lines; membership: status. */
  items?: string[];
  shop?: import('../types/shopDetails').ShopVisit;
  status?: string;
}

/** What an adapter returns: contacts, their transactions, and sales that belong to nobody identifiable. */
export interface CRMSourceData {
  source: CRMLiveSourceId;
  hospitality?: import('./sources/hospitality').HospitalitySourceInfo;
  sponsors?: import('./sources/sponsorship').SponsorData;
  contacts: CRMContact[];
  transactions: CRMTransaction[];
  /** Sales without a person (merch guests without email). Never turned into people. */
  anonymous: { season: string; date: string; amountNet: number }[];
  /** Sum of every counted amount of the source: equals the source's own page total. */
  totalNet: number;
  warnings: string[];
}

export type CRMFlag = 'shared_email' | 'low_confidence';

export interface CRMPersonRow {
  id: string;
  name: string;
  type: 'person' | 'company';
  email: string;
  phone: string;
  age: number | null;
  province: string;
  sources: CRMLiveSourceId[];
  roles: CRMRole[];
  ticketingSpend: number;
  ticketsBought: number;
  ticketsUsed: number;
  merchSpend: number;
  merchOrders: number;
  membership: { package: string; status: string; tier?: string; tiers?: string[] } | null;
  sponsors?: import('./sources/sponsorship').SponsorBadge[];
  school?: string;
  hospitalitySpend: number;
  membershipSpend: number;
  totalSpend: number;
  firstSeen: string;
  lastActivity: string;
  flags: CRMFlag[];
}
