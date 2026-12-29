import type { CRMContact, CRMSourceData, CRMTransaction } from '../types';
import { SHARED_EMAIL_NAMES } from '../identity';
import { foldText, normalizeCity, normalizeDob, normalizePhone, normalizeProvince } from '../normalize';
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
  const registered = new Map(input.customers.filter(c=>c.accounts?.length).map(c=>[normalizeMerchEmail(c.email),c]));
  // Count the names before the customer table collapses rows by e-mail.
  const names = new Map<string,Set<string>>();
  for (const o of input.orders) {
    const e=normalizeMerchEmail(o.customerEmail), name=foldText(o.customerName);
    if(!e||!name||name==='guest')continue;
    if(!names.has(e))names.set(e,new Set());
    names.get(e)!.add(name);
  }
  const contacts = new Map<string, CRMContact>();
  const transactions: CRMTransaction[] = [];
  const anonymous: CRMSourceData['anonymous'] = [];
  let totalNet = 0;

  const ensure = (email: string, firstName: string, lastName: string) => {
    const shared=(names.get(email)?.size??0)>SHARED_EMAIL_NAMES;
    const ref = `email:${email}`+(shared?`|${foldText(firstName+' '+lastName)}`:'');
    const existing = contacts.get(ref);
    if (existing) {
      if (!existing.firstName && !existing.lastName) { existing.firstName = firstName; existing.lastName = lastName; }
      return ref;
    }
    const record = registered.get(email);
    const owner = !shared || (record && foldText(record.firstName+' '+record.lastName)===foldText(firstName+' '+lastName));
    const account = owner ? record : undefined;
    const acc = owner ? accounts.get(email) : undefined;
    contacts.set(ref, {
      source: 'merchandising', ref, role: 'customer', firstName, lastName, email,
      phone: normalizePhone(account?.phone || acc?.phone), dob: normalizeDob(account?.birthdate || acc?.birthdate), gender: '',
      province: normalizeProvince(account?.province || acc?.province), city: normalizeCity(account?.city || acc?.city), isCompany: false,
      marketingConsent: account?.accounts?.length===1 ? account.accounts[0].consent.marketing ?? undefined : acc?.marketingConsent, shopAccounts:account?.accounts,
      shopCustomerIds:account?.accounts?.map(a=>a.customerId)||[], cardIds:[],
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
    const contact=contacts.get(ref)!;
    const buyer=order.buyer, purchase=order.purchase;
    if(buyer){
      contact.phone ||= normalizePhone(buyer.phone);
      contact.city ||= normalizeCity(buyer.city,{postcode:buyer.postcode,address:buyer.address});
      contact.province ||= normalizeProvince(buyer.province,{postcode:buyer.postcode,address:buyer.address,city:buyer.city});
      if(buyer.customerId && !contact.shopCustomerIds!.includes(buyer.customerId)) contact.shopCustomerIds!.push(buyer.customerId);
      if(purchase?.membershipId && (buyer.identity.startsWith('fan') || purchase.fanEmail===contact.email) && !contact.cardIds!.includes(purchase.membershipId)) contact.cardIds!.push(purchase.membershipId);
    }
    if (!sale) continue;
    transactions.push({
      source: 'merchandising', contactRef: ref, kind: 'merch_order', date: order.processedAt, season,
      description: `#${order.orderNumber}`, category: 'order', quantity: 1, amountNet: amount,
      shop:purchase?{purchase,products:order.lineItems.map(({title,quantity,attributes})=>({title,quantity,attributes}))}:undefined,
      items: order.lineItems.map(li => `${li.quantity} × ${li.title}`),
    });
  }
  return { source: 'merchandising', contacts: [...contacts.values()], transactions, anonymous, totalNet, warnings: input.warnings || [] };
}
