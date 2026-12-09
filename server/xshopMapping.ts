import type { MerchOrder, MerchOrderAccounting, MerchPendingOrder, MerchProduct, MerchCustomer } from '../src/types/merchandising';
import { classifyMerchFamily } from '../src/utils/merchandisingFamilies';
import { normalizeImportedLineTax, normalizeOrderDiscounts, allocateMoney } from './xshopLineTax';
import { buildMerchCustomers } from '../src/utils/merchandisingCustomers';

type Row = Record<string, any>;
const amount = (value: unknown): number => {
  if (value === undefined || value === null || value === '') return 0;
  const number = Number(value);
  if (!Number.isFinite(number)) throw new Error('XShop returned an invalid monetary value');
  return number;
};
const money = (value: number) => Math.round(value * 100) / 100;
const meta = (row: Row, key: string) => (row.meta_data || []).find((m: Row) => m.key === key)?.value;

function isoDate(gmt: string | null | undefined): string {
  if (!gmt) throw new Error('XShop returned a record without its original date');
  const date = new Date(gmt.endsWith('Z') ? gmt : `${gmt}Z`);
  if (!Number.isFinite(date.getTime())) throw new Error('XShop returned an invalid date');
  return date.toISOString();
}

export function isRecognizedOrder(order: Row): boolean {
  if (['cancelled', 'failed', 'trash', 'auto-draft', 'checkout-draft'].includes(order.status)) return false;
  const importedStatus = meta(order, '_shopify_financial_status');
  if (importedStatus && ['pending', 'voided', 'authorized', 'unpaid'].includes(importedStatus) && amount(order.total) > 0) return false;
  return ['completed', 'processing', 'refunded'].includes(order.status) || Boolean(order.date_paid_gmt);
}

export function normalizeXShopPayment(method: string): string {
  const value = (method || '').toLowerCase();
  if (value.includes('paypal')) return 'PayPal';
  if (/xpay|nexi|cartasi|stripe|card|credit|visa|mastercard/.test(value)) return 'Card';
  if (/cash|contanti|cod/.test(value)) return 'Cash';
  if (/bacs|bank|bonifico|wire|transfer/.test(value)) return 'Wire Transfer';
  if (/gift.?card/.test(value)) return 'Gift Card';
  if (/pos|manual/.test(value)) return 'Manual/POS';
  return method || 'Unknown';
}

export function mapXShopOrder(order: Row, refunds: Row[] = []): MerchOrder {
  const normalized = normalizeImportedLineTax(order, refunds);
  const discounts = normalizeOrderDiscounts(normalized.order);
  order = discounts.order;
  refunds = normalized.refunds;
  const originalTotal = amount(order.total);
  const refunded = (order.refunds || []).reduce((sum: number, r: Row) => sum + Math.abs(amount(r.total)), 0);
  const fullyRefunded = order.status === 'refunded' || meta(order, '_shopify_financial_status') === 'refunded'
    || (refunded > 0 && refunded >= originalTotal);
  const totalPrice = fullyRefunded ? 0 : money(Math.max(0, originalTotal - refunded));
  const refundItems = refunds.flatMap(r => r.line_items || []);
  // WooCommerce refund line totals/taxes are negative; item IDs reference the original order lines.
  const refundForLine = (id: number) => refundItems.filter((li: Row) =>
    Number((li.meta_data || []).find((m: Row) => m.key === '_refunded_item_id')?.value) === id);
  const taxLines = refunds.flatMap(r => r.tax_lines || []);
  const refundTax = taxLines.length
    ? taxLines.reduce((sum: number, li: Row) => sum + Math.abs(amount(li.tax_total)) + Math.abs(amount(li.shipping_tax_total)), 0)
    : refunds.flatMap(r => [...(r.line_items || []), ...(r.shipping_lines || []), ...(r.fee_lines || [])])
      .reduce((sum: number, li: Row) => sum + Math.abs(amount(li.total_tax)), 0);
  const originalTax = amount(order.total_tax);
  const totalTax = fullyRefunded ? 0 : money(Math.max(0, originalTax - (
    refunds.some(r => (r.line_items?.length || r.shipping_lines?.length || r.fee_lines?.length || r.tax_lines?.length))
      ? refundTax : originalTotal > 0 ? originalTax * refunded / originalTotal : 0
  )));
  const unallocatedRefund = refunded > 0 && !refunds.some(r =>
    r.line_items?.length || r.shipping_lines?.length || r.fee_lines?.length);
  const remainingRatio = originalTotal > 0 ? totalPrice / originalTotal : 1;
  const lineItems = (order.line_items || []).map((li: Row) => {
    const lineRefunds = refundForLine(Number(li.id));
    const returnedQty = lineRefunds.reduce((sum: number, r: Row) => sum + Math.abs(amount(r.quantity)), 0);
    const quantity = fullyRefunded ? 0 : Math.max(0, amount(li.quantity) - returnedQty);
    const discountAdjustedNet = amount(li.total);
    const netRevenue = fullyRefunded || originalTotal === 0 ? 0 : money(Math.max(0, unallocatedRefund
      ? discountAdjustedNet * remainingRatio
      : discountAdjustedNet - lineRefunds.reduce((sum: number, r: Row) => sum + Math.abs(amount(r.total)), 0)));
    const tax = fullyRefunded ? 0 : Math.max(0, unallocatedRefund
      ? amount(li.total_tax) * remainingRatio
      : amount(li.total_tax) - lineRefunds.reduce((sum: number, r: Row) => sum + Math.abs(amount(r.total_tax)), 0));
    return {
      title: String(li.name || ''), quantity, price: quantity > 0 ? (netRevenue + tax) / quantity : 0,
      sku: String(li.sku || ''), productId: String(li.product_id || ''), netRevenue,
    };
  });
  const componentRevenue = (original: number, refundLines: Row[]) => fullyRefunded || originalTotal === 0 ? 0
    : money(Math.max(0, unallocatedRefund ? original * remainingRatio
      : original - refundLines.reduce((sum, row) => sum + Math.abs(amount(row.total)), 0)));
  let shippingRevenue = componentRevenue(amount(order.shipping_total), refunds.flatMap(r => r.shipping_lines || []));
  let feeRevenue = componentRevenue((order.fee_lines || []).reduce((sum: number, row: Row) => sum + amount(row.total), 0),
    refunds.flatMap(r => r.fee_lines || []));
  if (unallocatedRefund && totalPrice >= totalTax) {
    const values = allocateMoney(totalPrice - totalTax, [
      ...lineItems.map((row: Row) => row.netRevenue), shippingRevenue, feeRevenue,
    ]);
    lineItems.forEach((row: Row, index: number) => { row.netRevenue = values[index]; });
    shippingRevenue = values[lineItems.length];
    feeRevenue = values[lineItems.length + 1];
  }
  const target = money(totalPrice - totalTax - shippingRevenue - feeRevenue);
  const difference = money(target - lineItems.reduce((sum: number, row: Row) => sum + row.netRevenue, 0));
  let revenueAllocation: MerchOrder['revenueAllocation'] = normalized.allocated ? 'order-vat'
    : discounts.allocated ? 'order-discount' : 'exact';
  let unallocatedRevenue = 0;
  if (Math.abs(difference) <= 0.02 && difference !== 0) {
    const largest = [...lineItems].sort((a, b) => b.netRevenue - a.netRevenue)[0];
    if (largest && largest.netRevenue + difference >= 0) largest.netRevenue = money(largest.netRevenue + difference);
  } else if (Math.abs(difference) > 0.02) {
    // The header remains authoritative; do not assign inconsistent item amounts to product families.
    revenueAllocation = 'unreconciled';
    lineItems.forEach((row: Row) => { row.netRevenue = 0; });
    shippingRevenue = 0;
    feeRevenue = 0;
    unallocatedRevenue = money(totalPrice - totalTax);
  }
  const tags = meta(order, '_shopify_order_tags') || meta(order, '_shopify_tags') || meta(order, 'tags') || '';
  const accounting = orderAccounting(order, refunds, normalized.allocated, fullyRefunded);
  return {
    id: String(order.id),
    orderNumber: String(meta(order, '_shopify_order_number') || order.number || order.id).replace(/^#/, ''),
    createdAt: isoDate(order.date_created_gmt),
    processedAt: isoDate(order.date_paid_gmt || order.date_created_gmt),
    totalPrice, totalTax, currency: String(order.currency || 'EUR'),
    customerName: `${order.billing?.first_name || ''} ${order.billing?.last_name || ''}`.trim() || order.billing?.company || 'Guest',
    customerEmail: String(order.billing?.email || '').trim().toLowerCase(),
    itemCount: lineItems.reduce((sum: number, li: Row) => sum + li.quantity, 0),
    paymentMethod: normalizeXShopPayment(order.payment_method || order.payment_method_title),
    lineItems,
    financialStatus: fullyRefunded ? 'refunded' : refunded > 0 ? 'partially_refunded' : 'paid',
    fulfillmentStatus: order.status === 'completed' ? 'fulfilled' : 'unfulfilled',
    sourceName: String(order.created_via || 'woocommerce'),
    tags: Array.isArray(tags) ? tags.join(', ') : String(tags),
    shippingRevenue, feeRevenue, unallocatedRevenue, revenueAllocation, accounting,
  };
}

/**
 * What accounting needs per order (books feed): line and shipping amounts before refunds (after
 * discounts), the discounts given, each refund with its own date split over lines and shipping,
 * and the part paid with a gift card. `order` and `refunds` are already normalized.
 */
function orderAccounting(order: Row, refunds: Row[], importedTaxAllocated: boolean, fullyRefunded: boolean): MerchOrderAccounting {
  const items: Row[] = order.line_items || [];
  const lines = items.map(li => {
    const net = money(amount(li.total)), vat = money(amount(li.total_tax));
    let discountNet: number, discountVat: number;
    if (importedTaxAllocated) {
      // Imported prices include VAT: the subtotal is gross, the normalized total is net.
      const discountGross = Math.max(0, amount(li.subtotal) - net - vat);
      discountNet = net + vat > 0 ? money(discountGross * net / (net + vat)) : 0;
      discountVat = money(discountGross - discountNet);
    } else {
      discountNet = money(Math.max(0, amount(li.subtotal) - net));
      discountVat = money(Math.max(0, amount(li.subtotal_tax) - vat));
    }
    return { net, vat, discountNet, discountVat };
  });
  const shippingNet = money(amount(order.shipping_total)), shippingVat = money(amount(order.shipping_tax));
  const refundedId = (row: Row) => Number((row.meta_data || []).find((m: Row) => m.key === '_refunded_item_id')?.value);
  const datedRefunds = refunds.map(refund => {
    const rows = [...(refund.line_items || []), ...(refund.shipping_lines || []), ...(refund.fee_lines || [])];
    const date = isoDate(refund.date_created_gmt || order.date_modified_gmt);
    if (rows.length) {
      return {
        date,
        lines: items.map(li => {
          const matched = (refund.line_items || []).filter((row: Row) => refundedId(row) === Number(li.id));
          return { net: money(matched.reduce((s: number, r: Row) => s + Math.abs(amount(r.total)), 0)),
            vat: money(matched.reduce((s: number, r: Row) => s + Math.abs(amount(r.total_tax)), 0)) };
        }),
        shippingNet: money((refund.shipping_lines || []).reduce((s: number, r: Row) => s + Math.abs(amount(r.total)), 0)),
        shippingVat: money((refund.shipping_lines || []).reduce((s: number, r: Row) => s + Math.abs(amount(r.total_tax)), 0)),
      };
    }
    // A refund of an amount only: split it over the lines and shipping by their gross value.
    return splitRefund(date, Math.abs(amount(refund.amount ?? refund.total)), lines, shippingNet, shippingVat);
  });
  if (fullyRefunded && !refunds.length) {
    const gross = lines.reduce((s, l) => s + l.net + l.vat, 0) + shippingNet + shippingVat;
    datedRefunds.push(splitRefund(isoDate(order.date_modified_gmt || order.date_created_gmt), gross, lines, shippingNet, shippingVat));
  }
  // A gift card reduces the order total below its lines and shipping (PW Gift Cards). Imported
  // Shopify orders only name it in the payment method, without the amount.
  const fees = (order.fee_lines || []).reduce((s: number, r: Row) => s + amount(r.total) + amount(r.total_tax), 0);
  const components = lines.reduce((s, l) => s + l.net + l.vat, 0) + shippingNet + shippingVat + fees;
  const shortfall = money(components - amount(order.total));
  const giftCardPaid = order.created_via === 'shopify-import'
    ? /gift.?card/i.test(String(order.payment_method_title || '')) ? null : 0
    : shortfall > 0.02 ? shortfall : 0;
  return { lines, shippingNet, shippingVat, refunds: datedRefunds, giftCardPaid };
}

function splitRefund(date: string, gross: number, lines: MerchOrderAccounting['lines'], shippingNet: number, shippingVat: number) {
  const parts = [...lines.map(l => ({ net: l.net, vat: l.vat })), { net: shippingNet, vat: shippingVat }];
  const shares = allocateMoney(gross, parts.map(p => p.net + p.vat));
  const split = parts.map((p, i) => {
    const net = p.net + p.vat > 0 ? money(shares[i] * p.net / (p.net + p.vat)) : 0;
    return { net, vat: money(shares[i] - net) };
  });
  const shipping = split.pop()!;
  return { date, lines: split, shippingNet: shipping.net, shippingVat: shipping.vat };
}

/** Orders waiting for payment (XShop status pending / on-hold): reported, never counted as sales. */
export function isPendingPaymentOrder(order: Row): boolean {
  return ['pending', 'on-hold'].includes(order.status) && !order.date_paid_gmt;
}

export function mapPendingOrder(order: Row): MerchPendingOrder {
  const normalized = normalizeImportedLineTax(order, []).order;
  return {
    id: String(order.id), createdAt: isoDate(order.date_created_gmt), sourceName: String(order.created_via || 'woocommerce'),
    lines: (normalized.line_items || []).map((li: Row) => ({
      productId: String(li.product_id || ''), sku: String(li.sku || ''), title: String(li.name || ''),
      quantity: amount(li.quantity), net: money(amount(li.total)), vat: money(amount(li.total_tax)),
    })),
    shippingNet: money(amount(normalized.shipping_total)), shippingVat: money(amount(normalized.shipping_tax)),
  };
}

export function mapXShopProduct(product: Row, variations: Row[] = []): MerchProduct {
  const storeCategories = (product.categories || []).map((c: Row) => String(c.name || ''));
  const variants = (variations.length ? variations : [product]).map(v => ({
    id: String(v.id), title: (v.attributes || []).map((a: Row) => a.option).filter(Boolean).join(' / ') || 'Default',
    price: amount(v.price), inventoryQuantity: v.stock_quantity === null ? 0 : amount(v.stock_quantity),
    inventoryTracked: v.stock_quantity !== null && v.stock_quantity !== undefined,
    sku: String(v.sku || ''),
  }));
  return {
    id: String(product.id), title: String(product.name || ''),
    productType: classifyMerchFamily(String(product.name || ''), storeCategories),
    storeCategories,
    collections: storeCategories.filter((name: string) => /\b\d{2}\/\d{2}\b|collezione|fashion line/i.test(name)),
    promotions: storeCategories.filter((name: string) => /outlet|aste|pack festa/i.test(name)),
    vendor: (product.brands || []).map((b: Row) => b.name).join(', ') || String(meta(product, '_shopify_vendor') || ''),
    status: product.status === 'publish' ? 'active' : product.status === 'draft' ? 'draft' : 'archived',
    totalInventory: variants.reduce((sum, v) => sum + v.inventoryQuantity, 0),
    variants, images: (product.images || []).map((i: Row) => ({ src: String(i.src) })),
  };
}

export function mapXShopCustomers(rows: Row[], orders: MerchOrder[]): MerchCustomer[] {
  return buildMerchCustomers(rows.filter(row => String(row.email || '').trim()).map(row => ({
      id: String(row.id), email: String(row.email || ''), firstName: row.first_name || '', lastName: row.last_name || '',
      ordersCount: 0, totalSpent: 0, createdAt: isoDate(row.date_created_gmt), tags: [],
  })), orders);
}
