import { getBigQueryClient } from '../src/services/bigQueryService';
import { TABLES } from './xshopBigQuerySchema';
import { buildMerchCustomers, normalizeMerchEmail } from '../src/utils/merchandisingCustomers';
import type { MerchandisingData, MerchCustomer } from '../src/types/merchandising';
import type { ShopAttributes, ShopPurchase } from '../src/types/shopDetails';

// Read-only projections: no raw payloads, arbitrary metadata, payment identifiers or writeback.
const meta = (key: string) =>
  `(SELECT MAX(JSON_VALUE(m,'$.value')) FROM UNNEST(JSON_QUERY_ARRAY(meta_data)) m WHERE JSON_VALUE(m,'$.key')='${key}')`;
const address = (side: string, fields: string[]) =>
  `ARRAY_TO_STRING([${fields.map((k) => `NULLIF(JSON_VALUE(${side},'$.${k}'),'')`).join(',')}],', ')`;
const buyersSQL = `SELECT order_id,channel,CAST(customer_id AS STRING) customer_id,customer_first_name,customer_last_name,
 customer_email, customer_phone,customer_company,billing_vat_number,billing_city,billing_postcode,billing_country,
 JSON_VALUE(billing,'$.state') province, ${address('billing', ['address_1', 'address_2'])} address,customer_note,
 ${address('shipping', ['first_name', 'last_name', 'company', 'address_1', 'address_2', 'postcode', 'city', 'state', 'country'])} shipping_address,
 (SELECT STRING_AGG(JSON_VALUE(s,'$.method_title'),', ') FROM UNNEST(JSON_QUERY_ARRAY(shipping_lines)) s) shipping_method,
 coupon_codes,pos_register,pos_cashier,payment_method_title,attribution_source,
 ${meta('_wc_order_attribution_utm_source')} utm_source,${meta('_wc_order_attribution_device_type')} device,
 NET.HOST(${meta('_wc_order_attribution_referrer')}) referrer,
 fan_membership,fan_season,fan_season_level,${meta('_xpos_fan_email')} fan_email,${meta('_xpos_fan_sub')} fan_subject,
 ${meta('_xpos_fan_membership_id')} membership_id,${meta('_xpos_fan_read_at')} fan_read_at,${meta('_xpos_fan_discount_cents')} fan_discount
 FROM \`${TABLES.orders}\``;
const accountsSQL = `SELECT CAST(customer_id AS STRING) customer_id,email,first_name,last_name,phone,birthdate,billing_city,billing_state,
 FORMAT_TIMESTAMP('%FT%TZ',registered_at) registered, consent_privacy,consent_privacy_read,consent_terms,consent_marketing,consent_profiling,consent_third_parties
 FROM \`${TABLES.customers}\` WHERE NOT deleted AND customer_type='registered' ORDER BY customer_id`;
const attribute = (keys: string) =>
  `MAX(IF(LOWER(JSON_VALUE(m,'$.key')) IN (${keys
    .split(' ')
    .map((k) => `'${k.replaceAll('+', ' ')}'`)
    .join(',')}),JSON_VALUE(m,'$.value'),NULL))`;
const linesSQL = `SELECT order_id,line_index,${attribute('taglia size pa_taglia pa_size taglia-t-shirt taglia-canotta')} size,
 ${attribute('colore color colour pa_colore pa_color')} colour,${attribute('giocatore player')} player,
 ${attribute('personalizzazione personalization')} personalization,${attribute('nome+e+numero')} jersey,
 ${attribute('nome+maglia jersey_name')} jersey_name,${attribute('numero+maglia jersey_number')} jersey_number,
 ${attribute('_shopify_variant_title')} variant FROM \`${TABLES.lines}\`,UNNEST(JSON_QUERY_ARRAY(line_meta)) m
 WHERE line_index IS NOT NULL AND line_type='product' GROUP BY order_id,line_index`;

type Row = Record<string, any>;
const text = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const email = (v: unknown) => normalizeMerchEmail(text(v));
const consent = (v: unknown) => (v === '1' ? true : v === '0' ? false : null);
const validEmail = (v: unknown) => (/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email(v)) ? email(v) : '');
const uniqueKey = (v: unknown) => (/^(?:0+|null|none|false|unknown|n\/a|-)$/i.test(text(v)) ? '' : text(v));
export function shopAttributes(r: Row): ShopAttributes {
  const jersey = text(r.jersey),
    number = jersey.match(/(?:^|\D)(\d{1,3})(?!\d)/)?.[1] || '';
  const parts = text(r.variant).split(/\s*\/\s*/);
  const size = text(r.size) || parts.find((s) => /^(?:\d?X{0,4}[SML]|\d{1,3}\s*(?:anni|Y))$/i.test(s)) || '';
  const colour =
    text(r.colour) ||
    parts.find((s) => /^(?:nero|bianco|rosso|blu|verde|grigio|rosa|black|white|red|blue|navy)$/i.test(s)) ||
    '';
  return {
    size,
    colour,
    player: text(r.player),
    personalization: text(r.personalization),
    jerseyNumber: text(r.jersey_number) || number,
    jerseyName: text(r.jersey_name) || jersey.replace(number, '').replace(/^[\s#.,:–-]+|[\s#.,:–-]+$/g, ''),
  };
}
export function projectBuyers(rows: Row[], accounts: Row[], lines: Row[]) {
  const buyers = new Map<string, Row>(),
    directory = new Map<string, string>(),
    fanOwners = new Map<string, string>();
  const customers: MerchCustomer[] = [];
  for (const a of accounts) {
    const id = uniqueKey(a.customer_id),
      mail = email(a.email);
    if (!mail || !id) continue;
    if (directory.has(id)) throw Error('Duplicate XShop account');
    directory.set(id, mail);
    customers.push({
      id,
      email: mail,
      firstName: text(a.first_name),
      lastName: text(a.last_name),
      createdAt: text(a.registered),
      tags: [],
      ordersCount: 0,
      totalSpent: 0,
      phone: text(a.phone),
      birthdate: text(a.birthdate),
      city: text(a.billing_city),
      province: text(a.billing_state),
      accounts: [
        {
          customerId: id,
          registeredAt: text(a.registered),
          consent: {
            privacy: consent(a.consent_privacy),
            privacyRead: consent(a.consent_privacy_read),
            terms: consent(a.consent_terms),
            marketing: consent(a.consent_marketing),
            profiling: consent(a.consent_profiling),
            thirdParties: consent(a.consent_third_parties),
          },
        },
      ],
    });
  }
  for (const r of rows) {
    if (buyers.has(r.order_id)) throw Error('Duplicate XShop buyer row');
    buyers.set(r.order_id, r);
    if (r.channel !== 'POS') continue;
    // Membership is a tier, NOT a unique card ID. Only explicit holder evidence can seed a lookup.
    const fan = validEmail(r.fan_email);
    if (fan)
      for (const key of fanKeys(r)) fanOwners.set(key, fanOwners.has(key) && fanOwners.get(key) !== fan ? '' : fan);
  }
  const attrs = new Map(lines.map((r) => [`${r.order_id}:${r.line_index}`, shopAttributes(r)]));
  function identify(r: Row) {
    const billing = email(r.customer_email),
      account = directory.get(uniqueKey(r.customer_id));
    const fan = r.channel === 'POS' ? validEmail(r.fan_email) : '';
    const candidates = new Set(
      r.channel === 'POS'
        ? fanKeys(r)
            .map((k) => fanOwners.get(k))
            .filter(Boolean)
        : [],
    );
    const inferred = candidates.size === 1 ? [...candidates][0] : '';
    const resolved = billing || account || fan || inferred || '';
    return {
      resolved,
      identity: billing
        ? ('billing' as const)
        : account
          ? ('account' as const)
          : fan
            ? ('fan email' as const)
            : inferred
              ? ('fan account' as const)
              : ('anonymous' as const),
    };
  }
  return {
    identify,
    apply(data: MerchandisingData): MerchandisingData {
      const orders = data.orders.map((o) => {
        const r = buyers.get(o.id);
        if (!r) throw Error('Incomplete shared XShop buyer feed');
        const { resolved, identity } = identify(r);
        const purchase: ShopPurchase = {
          fanEmail: validEmail(r.fan_email),
          fanMembership: text(r.fan_membership),
          fanSeason: text(r.fan_season),
          fanLevel: text(r.fan_season_level),
          fanSubject: uniqueKey(r.fan_subject),
          membershipId: uniqueKey(r.membership_id),
          fanReadAt: text(r.fan_read_at),
          fanDiscountCents: text(r.fan_discount),
          coupon: text(r.coupon_codes),
          register: text(r.pos_register),
          cashier: text(r.pos_cashier),
          payment: text(r.payment_method_title) || o.paymentMethod,
          shippingMethod: text(r.shipping_method),
          source: text(r.attribution_source),
          utmSource: text(r.utm_source),
          device: text(r.device),
          referrer: text(r.referrer),
        };
        return {
          ...o,
          customerEmail: resolved,
          customerName:
            [text(r.customer_first_name), text(r.customer_last_name)].filter(Boolean).join(' ') ||
            text(r.customer_company) ||
            'Guest',
          purchase,
          buyer: {
            customerId: uniqueKey(r.customer_id),
            billingEmail: email(r.customer_email),
            identity,
            phone: text(r.customer_phone),
            company: text(r.customer_company),
            vat: text(r.billing_vat_number),
            city: text(r.billing_city),
            postcode: text(r.billing_postcode),
            province: text(r.province),
            country: text(r.billing_country),
            address: text(r.address),
            shipping: text(r.shipping_address),
            note: text(r.customer_note),
          },
          lineItems: o.lineItems.map((item, index) => ({ ...item, attributes: attrs.get(`${o.id}:${index}`) })),
        };
      });
      return { ...data, orders, customers: buildMerchCustomers(customers, orders) };
    },
  };
}
function fanKeys(r: Row) {
  return [
    uniqueKey(r.fan_subject) && `sub:${text(r.fan_subject)}`,
    uniqueKey(r.membership_id) && `card:${text(r.membership_id)}`,
  ].filter(Boolean);
}
export async function readBuyerProjection() {
  const read = async (query: string) => (await getBigQueryClient().query({ query, location: 'EU' }))[0];
  const [rows, accounts, lines] = await Promise.all([buyersSQL, accountsSQL, linesSQL].map(read));
  if (!rows.length || !accounts.length || !lines.length) throw Error('Incomplete XShop detail read');
  return { rows, ...projectBuyers(rows, accounts, lines) };
}
// Join only after the warehouse writer commits. Never feed resolved identities back into accounting.
let cached: { key: string; until: number; value: Promise<MerchandisingData> } | undefined;
export async function withSharedBuyers(data: MerchandisingData) {
  const key = data.lastUpdated;
  if (!cached || cached.key !== key || cached.until < Date.now()) {
    const value = readBuyerProjection().then((p) => p.apply(data));
    cached = { key, until: Date.now() + 600000, value };
    value.catch(() => {
      if (cached?.value === value) cached = undefined;
    });
  }
  return { ...(await cached.value), snapshotStatus: data.snapshotStatus };
}
