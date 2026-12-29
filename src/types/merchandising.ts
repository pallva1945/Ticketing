import type {ShopAccount, ShopBuyer, ShopPurchase, ShopAttributes} from './shopDetails';
export interface MerchOrder {
  buyer?: ShopBuyer;
  purchase?: ShopPurchase;
  id: string;
  orderNumber: string;
  createdAt: string;
  processedAt: string;
  totalPrice: number;
  totalTax: number;
  currency: string;
  customerName: string;
  customerEmail: string;
  itemCount: number;
  paymentMethod: string;
  lineItems: MerchLineItem[];
  financialStatus: string;
  fulfillmentStatus: string;
  sourceName: string;
  tags: string;
  /** Giveaways: who authorised it and why, from the staff order notes ("AUT …", "MOT …"/"DET …"). */
  giveawayAuthorizedBy?: string | null;
  giveawayReason?: string | null;
  shippingRevenue?: number;
  feeRevenue?: number;
  unallocatedRevenue?: number;
  revenueAllocation?: 'exact' | 'order-vat' | 'order-discount' | 'unreconciled';
  /** Server only (stripped from page responses): amounts accounting needs for the books feed. */
  accounting?: MerchOrderAccounting;
}

/**
 * Before refunds, after discounts, ex VAT unless named vat. `lines` follow `lineItems` by index.
 * Refunds are dated (Rome month of the refund) and already split over the lines and shipping.
 */
export interface MerchOrderAccounting {
  lines: { net: number; vat: number; discountNet: number; discountVat: number }[];
  shippingNet: number; shippingVat: number;
  refunds: { date: string; lines: { net: number; vat: number }[]; shippingNet: number; shippingVat: number }[];
  /** Paid with a gift card (incl. VAT); null when the order says gift card but the amount is not in the data. */
  giftCardPaid: number | null;
}

/** Orders XShop holds as pending payment (not sales). No customer data. */
export interface MerchPendingOrder {
  id: string;
  createdAt: string;
  sourceName: string;
  lines: { productId: string; sku: string; title: string; quantity: number; net: number; vat: number }[];
  shippingNet: number; shippingVat: number;
}

export interface MerchLineItem {
  attributes?: ShopAttributes;
  title: string;
  quantity: number;
  price: number;
  sku: string;
  productId: string;
  netRevenue?: number;
}

export type MerchFamily = 'Game Jerseys' | 'Apparel' | 'Accessories' | 'Bundles' | 'Experiences & Services' | 'Unclassified';

export interface MerchProduct {
  id: string;
  title: string;
  productType: string;
  storeCategories?: string[];
  collections?: string[];
  promotions?: string[];
  vendor: string;
  status: string;
  totalInventory: number;
  variants: {
    id: string;
    title: string;
    price: number;
    inventoryQuantity: number;
    inventoryTracked?: boolean;
    sku: string;
  }[];
  images: { src: string }[];
}

export interface MerchCustomer {
  accounts?: ShopAccount[];
  phone?: string; birthdate?: string; city?: string; province?: string;
  id: string;
  email: string;
  firstName: string;
  lastName: string;
  ordersCount: number;
  totalSpent: number;
  createdAt: string;
  tags: string[];
  nameAliases?: string[];
}

export interface MerchandisingData {
  latestOrderAt?: string;
  syncedAt?: string | null;
  sharedFeed?: boolean;
  orders: MerchOrder[];
  products: MerchProduct[];
  customers: MerchCustomer[];
  lastUpdated: string;
  source: 'XShop';
  complete: true;
  sourceOrderCount: number;
  excludedOrderCount: number;
  /** Server only (stripped from page responses). */
  pendingPayment?: MerchPendingOrder[];
  snapshotStatus?: MerchSnapshotStatus;
}

export type MerchRefreshErrorCode = 'timeout' | 'connection' | 'access' | 'blocked' | 'temporary'
  | 'response' | 'pagination' | 'credentials';

export type MerchHistoryFailureCode = MerchRefreshErrorCode | 'persistence' | 'unknown';
export interface XShopRun {
  mode:'incremental'|'full'|'shared'|'rebuild';
  http: Record<string,Record<string,number>>;
  received?:number; added?:number; modified?:number; products?:number; customers?:number; notesFailed?:number;
  warehouse:boolean|null;
}
export interface MerchRefreshAttempt {
  run?: XShopRun;
  id: string;
  startedAt: string;
  finishedAt: string | null;
  outcome: 'success' | 'failure' | 'unfinished';
  failureCode: MerchHistoryFailureCode | null;
  lastSuccessfulSnapshotAt: string | null;
  recognizedOrderCount: number | null;
}
export interface MerchRefreshHistory {
  attempts: MerchRefreshAttempt[];
  persistenceUnavailable: boolean;
  refreshing: boolean;
}

export interface MerchSnapshotStatus {
  stale: boolean;
  restored: boolean;
  refreshing: boolean;
  refreshError: string | null;
  refreshErrorCode?: MerchRefreshErrorCode | null;
  persistenceError: string | null;
  historyPersistenceError?: boolean;
}

export function getMerchSeason(dateStr: string): string {
  const parts = new Intl.DateTimeFormat('en', {
    timeZone: 'Europe/Rome', year: 'numeric', month: 'numeric',
  }).formatToParts(new Date(dateStr));
  let year = Number(parts.find(p => p.type === 'year')?.value);
  if (Number(parts.find(p => p.type === 'month')?.value) < 7) year--;
  return `${String(year).slice(-2)}/${String(year + 1).slice(-2)}`;
}

export function isMerchSale(order: MerchOrder): boolean {
  return order.financialStatus !== 'refunded'
    && !(order.sourceName === 'shopify_draft_order' && order.totalPrice === 0);
}

export function isMerchGiveaway(order: MerchOrder): boolean {
  return isMerchSale(order) && order.totalPrice === 0 && order.itemCount > 0;
}

export function merchLineNetRevenue(order: MerchOrder, item: MerchLineItem): number {
  if (item.netRevenue !== undefined) return item.netRevenue;
  const taxRate = order.totalPrice > 0 ? order.totalTax / order.totalPrice : 0;
  return item.price * item.quantity * (1 - taxRate);
}
