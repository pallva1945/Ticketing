import type { XShopStore } from './xshopStore';

type Row = Record<string, any>;

/**
 * XShop's one-off history export, in the REST v3 order shape (line_items, shipping_lines,
 * fee_lines, coupon_lines, refunds, dates in GMT, created_via, status, date_modified_gmt).
 * Full refunds (own date and lines) may come as `refund_details` on the order, or directly in
 * `refunds` when those entries carry `date_created_gmt`. Refunds known only by amount are dated
 * at the order's last modification (the export has nothing better). Idempotent: the same order
 * version imported twice is unchanged; a newer version (e.g. from a webhook) is never overwritten.
 */
export async function importXShopOrders(store: XShopStore, orders: Row[], products: Row[] = []) {
  const receivedAt = new Date().toISOString();
  const summary = { received: orders.length, stored: 0, unchanged: 0, stale: 0, invalid: 0, refundsWithoutDates: 0, products: 0 };
  for (const raw of orders) {
    const id = Number(raw?.id);
    if (!raw || typeof raw !== 'object' || !Number.isSafeInteger(id) || id <= 0 || !raw.date_created_gmt) {
      summary.invalid++;
      continue;
    }
    const { refund_details: given, ...payload } = raw;
    const refunds: Row[] = Array.isArray(payload.refunds) ? payload.refunds : [];
    let details: Row[] | null = Array.isArray(given) ? given : null;
    if (!details && refunds.every(refund => refund?.date_created_gmt)) details = refunds;
    if (!details) {
      summary.refundsWithoutDates += refunds.length;
      details = refunds.map(refund => ({ id: refund.id, amount: String(Math.abs(Number(refund.total ?? refund.amount) || 0)),
        date_created_gmt: payload.date_modified_gmt || payload.date_created_gmt }));
    }
    // The order list keeps refund summaries ({ id, total }); details are kept apart.
    payload.refunds = refunds.map(refund => ({ id: refund.id, reason: refund.reason ?? '', total: refund.total ?? `-${Math.abs(Number(refund.amount) || 0)}` }));
    try {
      summary[await store.upsertOrder(payload, 'import', receivedAt, details)]++;
    } catch {
      summary.invalid++;
    }
  }
  for (const product of products) {
    if (Number.isSafeInteger(Number(product?.id)) && await store.upsertProduct(product, Array.isArray(product.variations_detail) ? product.variations_detail : null) === 'stored') {
      summary.products++;
    }
  }
  return summary;
}
