import type { CRMContact, CRMSourceData, CRMTransaction } from '../types';
import { normalizeCity, normalizeDob, normalizePhone, normalizeProvince } from '../normalize';
import { getMerchSeason, isMerchSale, type MerchCustomer, type MerchOrder } from '../../types/merchandising';
import { merchCustomerKey, normalizeMerchEmail } from '../../utils/merchandisingCustomers';

/**
 * Merchandising (XShop snapshot, the same one the Merchandising page reads).
 * `orders` must already carry the page's treatment scope (2026/27: merchandise products only).
 * Spend per customer = the Customers tab: sales only (isMerchSale), totalPrice − totalTax (ex VAT,
 * refunds already deducted). Customers are keyed by e-mail; guests without e-mail stay anonymous
 * sales and never become people.
 */
export interface XShopAccountDetails {
  email: string; phone: string; birthdate: string; city: string; province: string; marketingConsent?: boolean;
}

/** Contact details from a raw XShop customer payload (server only). */
export function xshopAccountDetails(payload: any): XShopAccountDetails | null {
  const email = normalizeMerchEmail(String(payload?.email || ''));
  if (!email) return null;
  const meta = (key: string) => {
    const v = (Array.isArray(payload?.meta_data) ? payload.meta_data : []).find((m: any) => m?.key === key)?.value;
    return v === undefined || v === null ? '' : String(v);
  };
  const consent = meta('xshop_sso_consenso_comunicazione');
  const billing = payload?.billing || {};
  return {
    email, phone: String(billing.phone || meta('telefono') || ''), birthdate: meta('xshop_sso_birthdate'),
    // Province as a code and placeholder cities ("NA", "-") as unknown; Napoli only when the address supports it.
    city: normalizeCity(billing.city, { address: billing.address_1, postcode: billing.postcode }),
    province: normalizeProvince(billing.state, { address: billing.address_1, postcode: billing.postcode, city: billing.city }),
    marketingConsent: consent === '1' ? true : consent === '0' ? false : undefined,
  };
}

export function buildMerchandisingSource(input: {
  orders: MerchOrder[]; customers: MerchCustomer[]; accounts?: XShopAccountDetails[]; warnings?: string[];
}): CRMSourceData {
  const accounts = new Map((input.accounts || []).map(a => [a.email, a]));
  const contacts = new Map<string, CRMContact>();
  const transactions: CRMTransaction[] = [];
  const anonymous: CRMSourceData['anonymous'] = [];
  let totalNet = 0;

  const ensure = (email: string, firstName: string, lastName: string) => {
    const ref = `email:${email}`;
    const existing = contacts.get(ref);
    if (existing) {
      if (!existing.firstName && !existing.lastName) { existing.firstName = firstName; existing.lastName = lastName; }
      return ref;
    }
    const acc = accounts.get(email);
    contacts.set(ref, {
      source: 'merchandising', ref, role: 'customer', firstName, lastName, email,
      phone: normalizePhone(acc?.phone), dob: normalizeDob(acc?.birthdate), gender: '',
      province: acc?.province || '', city: acc?.city || '', isCompany: false, marketingConsent: acc?.marketingConsent,
    });
    return ref;
  };

  for (const c of input.customers) {
    const email = normalizeMerchEmail(c.email || '');
    if (email) ensure(email, c.firstName || '', c.lastName || '');
  }
  for (const order of input.orders) {
    const key = merchCustomerKey(order);
    const sale = isMerchSale(order);
    const amount = sale ? order.totalPrice - order.totalTax : 0;
    if (sale) totalNet += amount;
    const season = getMerchSeason(order.processedAt);
    if (!key.startsWith('email:')) {
      if (sale) anonymous.push({ season, date: order.processedAt, amountNet: amount });
      continue;
    }
    const [firstName = '', ...rest] = order.customerName.trim().split(/\s+/);
    const ref = ensure(key.slice(6), firstName, rest.join(' '));
    if (!sale) continue;
    transactions.push({
      source: 'merchandising', contactRef: ref, kind: 'merch_order', date: order.processedAt, season,
      description: `#${order.orderNumber}`, category: 'order', quantity: 1, amountNet: amount,
      items: order.lineItems.map(li => `${li.quantity} × ${li.title}`),
    });
  }
  return { source: 'merchandising', contacts: [...contacts.values()], transactions, anonymous, totalNet, warnings: input.warnings || [] };
}
