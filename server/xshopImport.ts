import type { XShopStore } from './xshopStore';

type Row = Record<string, any>;
export type XShopImportKind = 'orders' | 'customers' | 'products' | 'coupons' | 'giftCards';

/** Which WooCommerce v3 record this is, from its shape (exports may mix records in one list). */
export function classifyXShopRecord(row: Row): XShopImportKind | null {
  if (!row || typeof row !== 'object' || Array.isArray(row)) return null;
  if (Array.isArray(row.line_items) || row.order_key !== undefined) return 'orders';
  if (row.discount_type !== undefined && row.code !== undefined) return 'coupons';
  if (row.balance !== undefined || row.card_number !== undefined || (row.number !== undefined && row.expiration_date !== undefined)) return 'giftCards';
  if (row.username !== undefined || (row.role !== undefined && row.email !== undefined) || row.is_paying_customer !== undefined) return 'customers';
  if (row.type !== undefined && (row.sku !== undefined || row.price !== undefined || row.permalink !== undefined)) return 'products';
  return null;
}

function emptySummary() {
  return { received: 0, stored: 0, unchanged: 0, stale: 0, invalid: 0, refundsWithoutDates: 0,
    byKind: { orders: 0, customers: 0, products: 0, coupons: 0, giftCards: 0 } as Record<XShopImportKind, number> };
}
export type XShopImportSummary = ReturnType<typeof emptySummary>;

/**
 * XShop's history export, WooCommerce REST v3 JSON: orders (line_items, shipping/fee/coupon lines,
 * refunds, meta_data…), customers, products (optional `variations_detail` with the full variations),
 * coupons and, if XShop can export them, gift cards. Every record is kept as sent.
 * Orders: full refunds (own date and lines) may come as `refund_details`, or directly in `refunds`
 * when those carry `date_created_gmt`; refunds known only by amount are dated at the order's last
 * modification. Idempotent: the same version again is unchanged; a newer version already received
 * (e.g. by webhook) is never overwritten.
 */
export async function importXShopRecords(store: XShopStore, input: Partial<Record<XShopImportKind | 'records' | 'gift_cards', unknown>>) {
  const receivedAt = new Date().toISOString();
  const summary = emptySummary();
  const groups: Record<XShopImportKind, Row[]> = { orders: [], customers: [], products: [], coupons: [], giftCards: [] };
  for (const kind of Object.keys(groups) as XShopImportKind[]) {
    const list = kind === 'giftCards' ? input.giftCards ?? input.gift_cards : input[kind];
    if (Array.isArray(list)) groups[kind].push(...list);
  }
  for (const row of Array.isArray(input.records) ? input.records : []) {
    const kind = classifyXShopRecord(row);
    if (kind) groups[kind].push(row);
    else { summary.received++; summary.invalid++; }
  }
  const count = (kind: XShopImportKind, outcome: 'stored' | 'unchanged' | 'stale') => {
    summary[outcome]++;
    if (outcome === 'stored') summary.byKind[kind]++;
  };
  for (const raw of groups.orders) {
    summary.received++;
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
    // The order keeps refund summaries ({ id, reason, total }) as in the order list; details are kept apart.
    payload.refunds = refunds.map(refund => ({ id: refund.id, reason: refund.reason ?? '', total: refund.total ?? `-${Math.abs(Number(refund.amount) || 0)}` }));
    try { count('orders', await store.upsertOrder(payload, 'import', receivedAt, details)); }
    catch { summary.invalid++; }
  }
  const simple: [XShopImportKind, (row: Row) => Promise<'stored' | 'unchanged' | 'stale'>][] = [
    ['customers', row => store.upsertCustomer(row, 'import')],
    ['products', row => {
      const { variations_detail: variations, ...product } = row;
      return store.upsertProduct(product, Array.isArray(variations) ? variations : null);
    }],
    ['coupons', row => store.upsertCoupon(row, 'import')],
    ['giftCards', row => store.upsertGiftCard(row, 'import')],
  ];
  for (const [kind, save] of simple) {
    for (const row of groups[kind]) {
      summary.received++;
      try { count(kind, await save(row)); }
      catch { summary.invalid++; }
    }
  }
  return summary;
}
