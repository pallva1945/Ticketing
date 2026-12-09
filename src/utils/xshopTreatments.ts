import type { MerchOrder } from '../types/merchandising';
import { merchLineNetRevenue } from '../types/merchandising';

/**
 * Where each XShop product counts, from the mapping kept in BigQuery
 * (`finance.xshop_product_map`: ordered regex patterns on the lower-case product name → treatment).
 * The view `finance.xshop_products_mapped` applies the same rule to the books feed; the app
 * applies it to live XShop data. Only `merchandise` counts toward Merchandising.
 */
export type XShopTreatment = 'merchandise' | 'venue_ops' | 'ebp' | 'gift_card' | 'ticket_glitch'
  | 'gameday_hospitality' | 'gameday_experience';

export interface XShopProductMapRule { ord: number; pattern: string; treatment: string }

/** Name of the feed row for an order whose total could not be split by product (mapped like a product). */
export const UNSPLIT_PRODUCT_NAME = '(order total not split by product)';

/** Non-merchandise treatments and where they count (display order of the "counted elsewhere" block). */
export const COUNTED_ELSEWHERE: { treatment: XShopTreatment; label: string; countsIn: string }[] = [
  { treatment: 'venue_ops', label: 'Birthday parties', countsIn: 'Venue Ops' },
  { treatment: 'ebp', label: 'Coaches Club', countsIn: 'EBP' },
  { treatment: 'gameday_experience', label: 'Game-day experiences', countsIn: 'GameDay (entered by hand in the Gameday Revenue sheet)' },
  { treatment: 'gameday_hospitality', label: 'Lounge and hospitality access', countsIn: 'GameDay (entered by hand in the Gameday Revenue sheet)' },
  { treatment: 'gift_card', label: 'Gift cards', countsIn: 'Not revenue until redeemed' },
  { treatment: 'ticket_glitch', label: 'Tickets sold on XShop by mistake', countsIn: 'To be refunded' },
];

export interface XShopProductMap { rules: { ord: number; regex: RegExp; treatment: string }[] }

/** Compiles the BigQuery rules (RE2 syntax; the patterns used are also valid JavaScript). */
export function compileProductMap(rules: XShopProductMapRule[]): XShopProductMap {
  if (!rules.length) throw new Error('The XShop product mapping is empty');
  return { rules: [...rules].sort((a, b) => a.ord - b.ord).map(rule => ({ ord: rule.ord, regex: new RegExp(rule.pattern), treatment: rule.treatment })) };
}

/** First rule (by ord) whose pattern matches the lower-case name, as in the BigQuery view; null when none matches. */
export function treatmentOf(name: string, map: XShopProductMap): string | null {
  const lower = String(name || '').toLowerCase();
  return map.rules.find(rule => rule.regex.test(lower))?.treatment ?? null;
}

/**
 * Keeps only the lines of one treatment, with the order totals rebuilt from those lines (ex shipping,
 * like the books feed). Orders with nothing of that treatment disappear.
 */
export function scopeOrdersToTreatment(orders: MerchOrder[], map: XShopProductMap, treatment: string): MerchOrder[] {
  const unsplitTreatment = treatmentOf(UNSPLIT_PRODUCT_NAME, map);
  return orders.flatMap(order => {
    const keep = order.lineItems.map(item => treatmentOf(item.title, map) === treatment);
    if (keep.every(Boolean) && !(order.shippingRevenue || order.feeRevenue)) {
      if (!order.unallocatedRevenue || unsplitTreatment === treatment) return [order];
    }
    const lineItems = order.lineItems.filter((_, index) => keep[index]);
    const pending = unsplitTreatment === treatment ? order.unallocatedRevenue || 0 : 0;
    if (!lineItems.length && !pending) return [];
    const net = lineItems.reduce((sum, item) => sum + merchLineNetRevenue(order, item), pending);
    const tax = order.revenueAllocation === 'unreconciled'
      ? pending ? order.totalTax : 0
      : Math.min(order.totalTax, Math.max(0, lineItems.reduce((sum, item) =>
        sum + item.price * item.quantity - merchLineNetRevenue(order, item), 0)));
    return [{
      ...order, lineItems,
      itemCount: lineItems.reduce((sum, item) => sum + item.quantity, 0),
      totalTax: Math.round(tax * 100) / 100,
      totalPrice: Math.round((net + tax) * 100) / 100,
      shippingRevenue: 0, feeRevenue: 0, unallocatedRevenue: pending,
    }];
  });
}

/**
 * Shipping charged to customers, ex VAT, after refunds, per Rome month (YYYY-MM-01) — the feed's
 * Shipping rows. Shipping is Merchandising revenue in the books (its own ledger row).
 */
export function shippingByMonth(orders: MerchOrder[], periodOf: (date: string) => string | null): Record<string, number> {
  const cents: Record<string, number> = {};
  for (const order of orders) {
    const period = periodOf(order.processedAt);
    if (period && order.shippingRevenue) cents[period] = (cents[period] || 0) + Math.round(order.shippingRevenue * 100);
  }
  return Object.fromEntries(Object.entries(cents).map(([period, value]) => [period, value / 100]));
}

/** Net (ex VAT) and units per treatment, with the unsplit order totals mapped like the feed does. */
export function netByTreatment(orders: MerchOrder[], map: XShopProductMap) {
  const totals = new Map<string, { cents: number; units: number; orders: Set<string> }>();
  const add = (treatment: string, value: number, units: number, orderId: string) => {
    const row = totals.get(treatment) ?? { cents: 0, units: 0, orders: new Set<string>() };
    row.cents += Math.round(value * 100);
    row.units += units;
    row.orders.add(orderId);
    totals.set(treatment, row);
  };
  for (const order of orders) {
    for (const item of order.lineItems) {
      add(treatmentOf(item.title, map) ?? 'unmapped', merchLineNetRevenue(order, item), item.quantity, order.id);
    }
    if (order.unallocatedRevenue) add(treatmentOf(UNSPLIT_PRODUCT_NAME, map) ?? 'unmapped', order.unallocatedRevenue, 0, order.id);
  }
  return new Map([...totals].map(([treatment, row]) => [treatment, { net: row.cents / 100, units: row.units, orders: row.orders.size }]));
}
