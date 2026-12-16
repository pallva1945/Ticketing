/**
 * Layout of the XShop tables in BigQuery. Full data (customers included) lives in the club dataset
 * `ticketing_migration`, next to CRM, sponsors and GameDay. `finance` keeps the monthly feed and
 * two views over the order tables without any personal data.
 */
export const PROJECT = 'ticketing-migration';
export const CLUB_DATASET = 'ticketing_migration';
export const FINANCE_DATASET = 'finance';
export const BQ_SCHEMA_VERSION = 'club-dataset-v1';
const club = (name: string) => `${PROJECT}.${CLUB_DATASET}.${name}`;
export function storeTables(id: 'merch' | 'fb') {
  const prefix = id === 'fb' ? 'xshop_fb_' : 'xshop_';
  return { orders: club(prefix + 'orders'), lines: club(prefix + 'order_lines'),
    customers: club(prefix + 'customers'), products: club(prefix + 'products') };
}
export const FB_TABLES = storeTables('fb');
export const TABLES = {
  ...storeTables('merch'), coupons: club('xshop_coupons'), giftCardRecords: club('xshop_gift_card_records'),
  giftCards: club('xshop_gift_cards'), // view
  financeOrders: `${PROJECT}.${FINANCE_DATASET}.xshop_orders`, financeLines: `${PROJECT}.${FINANCE_DATASET}.xshop_order_lines`, // views, no personal data
};

export type ColType = 'STRING' | 'INT64' | 'NUMERIC' | 'BOOL' | 'TIMESTAMP' | 'DATE' | 'DATETIME_ROME' | 'JSON';
export interface Col { name: string; type: ColType; required?: boolean; description?: string }
const c = (name: string, type: ColType, description?: string, required = false): Col => ({ name, type, description, required });
const req = (name: string, type: ColType, description?: string): Col => c(name, type, description, true);

export const ORDER_COLS: Col[] = [
  req('order_id', 'STRING'), c('order_number', 'STRING'), req('status', 'STRING', 'XShop status (completed, processing, refunded, pending, on-hold, cancelled, failed…)'),
  c('financial_status', 'STRING', 'paid / partially_refunded / refunded for orders counted as sales; NULL otherwise'),
  req('counted', 'BOOL', 'Counted as a sale by the portal and the books'), req('pending_payment', 'BOOL'),
  c('created_at', 'TIMESTAMP'), c('created_rome', 'DATETIME_ROME'), c('modified_rome', 'DATETIME_ROME'),
  c('paid_at', 'TIMESTAMP'), c('paid_rome', 'DATETIME_ROME', 'Europe/Rome; the books use the paid date (created when missing)'),
  c('completed_at', 'TIMESTAMP'), req('modified_at', 'TIMESTAMP', 'XShop date_modified (UTC); the latest version wins'),
  req('channel', 'STRING', 'online / POS / imported'), c('created_via', 'STRING'),
  c('payment_method', 'STRING', 'Portal payment group'), c('payment_method_id', 'STRING', 'XShop payment method id'), c('payment_method_title', 'STRING'),
  c('transaction_id', 'STRING'), c('currency', 'STRING'), c('prices_include_tax', 'BOOL'),
  c('total', 'NUMERIC', 'Order total incl. VAT before refunds'), c('total_tax', 'NUMERIC'), c('cart_tax', 'NUMERIC'), c('discount_total', 'NUMERIC'), c('discount_tax', 'NUMERIC'),
  c('shipping_net', 'NUMERIC'), c('shipping_vat', 'NUMERIC'), c('fees_net', 'NUMERIC'), c('refunded', 'NUMERIC', 'Refunded incl. VAT (all refunds)'),
  c('net_after_refunds', 'NUMERIC', 'Ex VAT after refunds, products + shipping + fees (counted orders)'),
  c('gift_card_paid', 'NUMERIC', 'Paid with gift cards incl. VAT; NULL when XShop does not report the amount'),
  c('gameday', 'BOOL', 'Till (POS) sale on a home game date (Rome) when written'), c('item_count', 'INT64'),
  c('customer_id', 'INT64', 'XShop customer id (0 = guest)'), c('customer_email', 'STRING', 'Billing email'), c('customer_first_name', 'STRING'),
  c('customer_last_name', 'STRING'), c('customer_phone', 'STRING'), c('customer_company', 'STRING'), c('billing_vat_number', 'STRING'),
  c('billing_city', 'STRING'), c('billing_postcode', 'STRING'), c('billing_country', 'STRING'), c('shipping_city', 'STRING'), c('shipping_country', 'STRING'),
  c('billing', 'JSON'), c('shipping', 'JSON'), c('customer_note', 'STRING', 'Note left by the customer at checkout'),
  c('customer_ip_address', 'STRING'), c('customer_user_agent', 'STRING'), c('coupon_codes', 'STRING', 'Comma separated'),
  c('loyalty_points', 'NUMERIC', 'Loyalty points awarded with the order (_ypts_points)'), c('loyalty_status', 'STRING'),
  c('pos_register', 'STRING'), c('pos_cashier', 'STRING'), c('pos_session', 'STRING'),
  c('fan_membership', 'STRING', 'Fan card used at the till'), c('fan_season', 'STRING'), c('fan_season_level', 'STRING'),
  c('tracking_carrier', 'STRING'), c('tracking_number', 'STRING'), c('tracking_url', 'STRING'),
  c('fiscal_document_number', 'STRING'), c('fiscal_document_date', 'STRING'), c('fiscal_status', 'STRING'),
  c('imported_order_number', 'STRING', 'Shopify order number for imported orders'), c('attribution_source', 'STRING'),
  c('meta_data', 'JSON', 'All order meta_data (payment secrets removed)'), c('line_items', 'JSON'), c('shipping_lines', 'JSON'), c('fee_lines', 'JSON'),
  c('coupon_lines', 'JSON'), c('tax_lines', 'JSON'), c('refunds', 'JSON', 'Refunds as known: full records with dates and lines, or id + amount'),
  c('payload', 'JSON', 'The order as XShop sent it (payment secrets removed)'),
  c('customer_hash', 'STRING', 'Keyed hash of the lower-case billing email'), c('source', 'STRING', 'webhook / import / api'), req('written_at', 'TIMESTAMP'),
];

export const LINE_MONEY = ['net_revenue', 'vat', 'shipping_net', 'sales_net', 'sales_vat', 'discount_net', 'discount_vat', 'refunds_net', 'refunds_vat', 'gift_card_paid', 'pending_net', 'pending_vat'] as const;
export const LINE_COLS: Col[] = [
  req('order_id', 'STRING'), req('seq', 'INT64', 'Order of the line within the order'),
  req('line_type', 'STRING', 'product / unsplit / shipping / gift_card / refund / pending / fee / coupon'),
  req('kind', 'STRING', 'Feed row it adds to: product / unsplit / shipping / gift; info = fee and coupon lines (not in the feed)'),
  c('line_index', 'INT64', 'Index of the order line item'),
  req('period', 'DATE', 'Rome month: order paid month; refund month for refunds; creation month for pending'),
  req('event_at', 'TIMESTAMP'), req('event_rome', 'DATETIME_ROME'), req('channel', 'STRING'),
  c('product_id', 'STRING'), c('variation_id', 'STRING'), c('sku', 'STRING'), c('product_name', 'STRING'), c('product_family', 'STRING'), c('coupon_code', 'STRING'),
  req('units', 'INT64'), req('gift_card_unknown_orders', 'INT64'), req('pending', 'BOOL'),
  c('net_revenue', 'NUMERIC', 'Ex VAT net of refunds, order month (product / unsplit rows)'), c('vat', 'NUMERIC'), c('shipping_net', 'NUMERIC'),
  c('sales_net', 'NUMERIC', 'Before refunds, after discounts'), c('sales_vat', 'NUMERIC'), c('discount_net', 'NUMERIC'), c('discount_vat', 'NUMERIC'),
  c('refunds_net', 'NUMERIC', 'Refund ex VAT, month of the refund'), c('refunds_vat', 'NUMERIC'), c('gift_card_paid', 'NUMERIC'), c('pending_net', 'NUMERIC'), c('pending_vat', 'NUMERIC'),
  c('line_meta', 'JSON', 'meta_data of the order line (size, personalisation…)'),
  req('modified_at', 'TIMESTAMP'), req('written_at', 'TIMESTAMP'),
];

export const CUSTOMER_COLS: Col[] = [
  req('customer_key', 'STRING', 'id:<XShop id> for accounts, guest:<email> for guests'), req('customer_type', 'STRING', 'registered / guest'),
  c('customer_id', 'INT64'), c('email', 'STRING'), c('first_name', 'STRING'), c('last_name', 'STRING'), c('username', 'STRING'), c('role', 'STRING'),
  c('phone', 'STRING'), c('company', 'STRING'), c('vat_number', 'STRING'), c('birthdate', 'STRING'),
  c('billing_address_1', 'STRING'), c('billing_address_2', 'STRING'), c('billing_city', 'STRING'), c('billing_postcode', 'STRING'), c('billing_state', 'STRING'), c('billing_country', 'STRING'),
  c('shipping_address_1', 'STRING'), c('shipping_city', 'STRING'), c('shipping_postcode', 'STRING'), c('shipping_country', 'STRING'),
  c('billing', 'JSON'), c('shipping', 'JSON'), c('registered_at', 'TIMESTAMP'), c('is_paying_customer', 'BOOL'), c('last_active_at', 'TIMESTAMP'),
  c('consent_privacy', 'STRING', 'xshop_sso_consenso_data_privacy'), c('consent_privacy_read', 'STRING'), c('consent_terms', 'STRING'),
  c('consent_marketing', 'STRING', 'xshop_sso_consenso_comunicazione'), c('consent_profiling', 'STRING'), c('consent_third_parties', 'STRING'),
  c('email_verified', 'STRING'), c('fan_levels', 'STRING'),
  c('loyalty_points', 'NUMERIC', 'Points awarded with counted orders (XShop sends no balance)'),
  c('total_orders', 'INT64', 'Counted orders (same email unifies account and guest orders)'), c('total_spent', 'NUMERIC', 'Incl. VAT after refunds'),
  c('total_spent_net', 'NUMERIC', 'Ex VAT after refunds'), c('first_order_at', 'TIMESTAMP'), c('last_order_at', 'TIMESTAMP'), c('last_order_id', 'STRING'),
  req('deleted', 'BOOL'), c('modified_at', 'TIMESTAMP'), c('meta_data', 'JSON', 'All customer meta_data (login tokens removed)'), c('payload', 'JSON'),
  c('source', 'STRING'), req('written_at', 'TIMESTAMP'),
];

export const PRODUCT_COLS: Col[] = [
  req('product_id', 'STRING'), c('name', 'STRING'), c('slug', 'STRING'), c('permalink', 'STRING'), c('type', 'STRING'), c('status', 'STRING'),
  c('product_family', 'STRING', 'Portal family'), c('sku', 'STRING'), c('price', 'NUMERIC'), c('regular_price', 'NUMERIC'), c('sale_price', 'NUMERIC'),
  c('on_sale', 'BOOL'), c('sale_from', 'TIMESTAMP'), c('sale_to', 'TIMESTAMP'), c('total_sales', 'INT64'), c('featured', 'BOOL'), c('catalog_visibility', 'STRING'),
  c('virtual', 'BOOL'), c('downloadable', 'BOOL'), c('tax_status', 'STRING'), c('tax_class', 'STRING'),
  c('manage_stock', 'BOOL'), c('stock_quantity', 'INT64', 'Product level; per variation in variations'), c('stock_status', 'STRING'), c('backorders', 'STRING'),
  c('category_names', 'STRING'), c('tag_names', 'STRING'), c('categories', 'JSON'), c('tags', 'JSON'), c('images', 'JSON'), c('attributes', 'JSON'),
  c('default_attributes', 'JSON'), c('variation_count', 'INT64'), c('variations', 'JSON', 'Full variations (SKU, prices, stock, attributes, images)'),
  c('description', 'STRING'), c('short_description', 'STRING'), c('weight', 'STRING'), c('dimensions', 'JSON'), c('parent_id', 'STRING'),
  c('created_at', 'TIMESTAMP'), req('modified_at', 'TIMESTAMP'), req('deleted', 'BOOL'), c('meta_data', 'JSON'), c('payload', 'JSON'), req('written_at', 'TIMESTAMP'),
];

export const COUPON_COLS: Col[] = [
  req('coupon_id', 'STRING'), c('code', 'STRING'), c('discount_type', 'STRING'), c('amount', 'NUMERIC'), c('description', 'STRING'),
  c('created_at', 'TIMESTAMP'), c('expires_at', 'TIMESTAMP'), c('usage_count', 'INT64'), c('usage_limit', 'INT64'), c('usage_limit_per_user', 'INT64'),
  c('limit_usage_to_x_items', 'INT64'), c('individual_use', 'BOOL'), c('free_shipping', 'BOOL'), c('exclude_sale_items', 'BOOL'),
  c('minimum_amount', 'NUMERIC'), c('maximum_amount', 'NUMERIC'), c('product_ids', 'JSON'), c('excluded_product_ids', 'JSON'),
  c('product_categories', 'JSON'), c('excluded_product_categories', 'JSON'), c('email_restrictions', 'JSON'), c('used_by', 'JSON'),
  req('modified_at', 'TIMESTAMP'), req('deleted', 'BOOL'), c('meta_data', 'JSON'), c('payload', 'JSON'), c('source', 'STRING'), req('written_at', 'TIMESTAMP'),
];

export const GIFT_CARD_RECORD_COLS: Col[] = [
  req('card_key', 'STRING'), c('card_number', 'STRING'), c('initial_amount', 'NUMERIC'), c('balance', 'NUMERIC', 'Remaining balance as exported'),
  c('active', 'BOOL'), c('created_at', 'TIMESTAMP'), c('expires_at', 'TIMESTAMP'), c('recipient_email', 'STRING'), c('order_id', 'STRING'),
  c('payload', 'JSON'), req('modified_at', 'TIMESTAMP'), req('written_at', 'TIMESTAMP'),
];

const sqlType = (type: ColType) => type === 'DATETIME_ROME' ? 'DATETIME' : type;
const esc = (text: string) => text.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
export function createTableSql(table: string, cols: Col[], tail: string, description: string) {
  const body = cols.map(col => `  ${col.name} ${sqlType(col.type)}${col.required ? ' NOT NULL' : ''}${col.description ? ` OPTIONS(description='${esc(col.description)}')` : ''}`).join(',\n');
  return `CREATE TABLE IF NOT EXISTS \`${table}\` (\n${body}\n) ${tail}\nOPTIONS(description='${esc(description)}');
ALTER TABLE \`${table}\` ${cols.map(col => `ADD COLUMN IF NOT EXISTS ${col.name} ${sqlType(col.type)}`).join(', ')};`;
}
/** Every value travels as a string ('' = NULL) and is converted in SQL. */
export const selectSql = (cols: Col[], alias: string, overrides: Record<string, string> = {}) => selectExprs(cols, alias, overrides).join(', ');
export function selectExprs(cols: Col[], alias: string, overrides: Record<string, string> = {}): string[] {
  return cols.map(col => {
    if (overrides[col.name]) return overrides[col.name];
    const v = `NULLIF(${alias}.${col.name}, '')`;
    switch (col.type) {
      case 'STRING': return col.required ? `${alias}.${col.name}` : v;
      case 'INT64': return `SAFE_CAST(${v} AS INT64)`;
      case 'NUMERIC': return `SAFE_CAST(${v} AS NUMERIC)`;
      case 'BOOL': return col.required ? `${alias}.${col.name} = 'true'` : `(${v} = 'true')`;
      case 'TIMESTAMP': return `SAFE.TIMESTAMP(${v})`;
      case 'DATE': return `SAFE_CAST(${v} AS DATE)`;
      case 'DATETIME_ROME': return `DATETIME(SAFE.TIMESTAMP(${v}), 'Europe/Rome')`;
      case 'JSON': return `SAFE.PARSE_JSON(${v})`;
    }
  });
}
export const paramTypes = (cols: Col[]) => Object.fromEntries(cols.map(col => [col.name, 'STRING']));
export function toParam(cols: Col[], row: Record<string, unknown>) {
  return Object.fromEntries(cols.map(col => {
    const value = row[col.name];
    if (value === null || value === undefined) return [col.name, ''];
    if (col.type === 'JSON') return [col.name, JSON.stringify(value)];
    if (typeof value === 'boolean') return [col.name, value ? 'true' : 'false'];
    return [col.name, String(value)];
  }));
}

/** The finance views: the order tables without personal data (same columns as the earlier finance tables). */
export const FINANCE_ORDER_VIEW_COLUMNS = ['order_id', 'order_number', 'status', 'financial_status', 'counted', 'pending_payment', 'created_rome', 'modified_rome', 'paid_rome',
  'modified_at', 'channel', 'created_via', 'payment_method', 'payment_method_title', 'currency', 'total', 'total_tax', 'discount_total', 'discount_tax',
  'shipping_net', 'shipping_vat', 'fees_net', 'refunded', 'net_after_refunds', 'gift_card_paid', 'gameday', 'item_count', 'customer_hash', 'source', 'written_at'];
export const FINANCE_LINE_VIEW_COLUMNS = LINE_COLS.map(col => col.name).filter(name => !['line_meta', 'variation_id'].includes(name));
