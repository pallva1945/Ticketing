import React from 'react';
import type { ShopAccount, ShopAttributes, ShopBuyer, ShopPurchase, ShopVisit } from '../types/shopDetails';
import { formatMerchDate } from '../utils/merchandisingDate';

const labels: Record<string, [string, string]> = {
  size: ['Size', 'Taglia'],
  colour: ['Colour', 'Colore'],
  player: ['Player', 'Giocatore'],
  jerseyName: ['Jersey name', 'Nome maglia'],
  jerseyNumber: ['Jersey number', 'Numero maglia'],
  personalization: ['Personalization', 'Personalizzazione'],
  fanEmail: ['Fan email', 'Email tifoso'],
  fanMembership: ['Fan membership', 'Membership tifoso'],
  fanSeason: ['Fan season', 'Stagione tifoso'],
  fanLevel: ['Fan level', 'Livello tifoso'],
  fanReadAt: ['Card read', 'Lettura tessera'],
  fanDiscountCents: ['Fan discount (cents)', 'Sconto tifoso (cent.)'],
  membershipId: ['Membership ID', 'ID tessera'],
  coupon: ['Coupon', 'Buono'],
  register: ['Register', 'Cassa'],
  cashier: ['Cashier', 'Cassiere'],
  payment: ['Payment', 'Pagamento'],
  shippingMethod: ['Shipping method', 'Spedizione'],
  source: ['Source', 'Origine'],
  utmSource: ['UTM source', 'Sorgente UTM'],
  device: ['Device', 'Dispositivo'],
  referrer: ['Referrer', 'Provenienza'],
  customerId: ['Account ID', 'ID account'],
  identity: ['Matched by', 'Identificato tramite'],
  billingEmail: ['Billing email', 'Email fatturazione'],
  phone: ['Phone', 'Telefono'],
  company: ['Company', 'Azienda'],
  vat: ['VAT ID', 'P. IVA'],
  address: ['Address', 'Indirizzo'],
  city: ['City', 'Città'],
  province: ['Province', 'Provincia'],
  postcode: ['Postcode', 'CAP'],
  country: ['Country', 'Paese'],
  shipping: ['Ship to', 'Destinazione'],
  note: ['Customer note', 'Nota cliente'],
  marketing: ['Marketing', 'Marketing'],
  profiling: ['Profiling', 'Profilazione'],
  thirdParties: ['Third parties', 'Terzi'],
  privacy: ['Privacy', 'Privacy'],
  privacyRead: ['Privacy notice read', 'Informativa letta'],
  terms: ['Terms', 'Condizioni'],
};
function Fields({ data, it }: { data: object; it: boolean }) {
  const fields = Object.entries(data).filter(([key, value]) => labels[key] && value !== '');
  return fields.length ? (
    <dl className="my-2 grid grid-cols-1 gap-x-4 gap-y-1 sm:grid-cols-2 text-xs text-gray-700 dark:text-gray-200">
      {fields.map(([key, value]) => (
        <div className="min-w-0 break-words" key={key}>
          <dt className="inline text-gray-500 dark:text-gray-400">{labels[key][it ? 1 : 0]}: </dt>
          <dd className="inline font-medium">
            {value == null
              ? it
                ? 'Non indicato'
                : 'Unknown'
              : typeof value === 'boolean'
                ? value
                  ? it
                    ? 'Sì'
                    : 'Yes'
                  : 'No'
                : value}
          </dd>
        </div>
      ))}
    </dl>
  ) : null;
}
export function AccountDetails({ account, it }: { account: ShopAccount; it: boolean }) {
  return (
    <div className="mt-2 rounded-lg border border-gray-200 dark:border-gray-700 p-3 text-xs text-gray-700 dark:text-gray-200">
      <strong>
        XShop #{account.customerId} · {it ? 'Registrazione' : 'Registered'}{' '}
        {formatMerchDate(account.registeredAt, it ? 'it' : 'en')} · {it ? 'Consensi' : 'Consent'}
      </strong>
      <Fields data={account.consent} it={it} />
    </div>
  );
}
export function PurchaseDetails({ purchase, buyer, it }: { purchase: ShopPurchase; buyer?: ShopBuyer; it: boolean }) {
  return (
    <div className="text-xs text-gray-700 dark:text-gray-200 mt-2">
      {buyer && (
        <>
          <strong>{it ? 'Acquirente' : 'Buyer'}</strong>
          <Fields data={buyer} it={it} />
        </>
      )}
      <strong>{it ? 'Acquisto e tessera tifoso' : 'Purchase and fan card'}</strong>
      <Fields data={purchase} it={it} />
    </div>
  );
}
export function Attributes({ attributes, it }: { attributes?: ShopAttributes; it: boolean }) {
  return attributes ? <Fields data={attributes} it={it} /> : null;
}
export function ShopHistory({ visits, it }: { visits: { date: string; shop?: ShopVisit }[]; it: boolean }) {
  const purchases = visits.filter((v) => v.shop);
  if (!purchases.length) return null;
  const preferences = new Map<string, Map<string, number>>();
  for (const { shop } of purchases)
    for (const p of shop!.products) {
      if (p.quantity <= 0) continue;
      for (const k of ['size', 'colour', 'player'] as const) {
        const val = p.attributes?.[k];
        if (!val) continue;
        const counts = preferences.get(k) || new Map<string, number>();
        counts.set(val, (counts.get(val) || 0) + p.quantity);
        preferences.set(k, counts);
      }
    }
  const months = new Set(
    purchases.map((v) =>
      new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'Europe/Rome' }).format(
        new Date(v.date),
      ),
    ),
  );
  return (
    <section className="rounded-lg bg-gray-50 dark:bg-gray-900 p-3 text-xs text-gray-700 dark:text-gray-200">
      <strong>
        XShop · {purchases.length} {it ? 'ordini' : 'orders'} · {(purchases.length / months.size).toFixed(1)}{' '}
        {it ? 'ordini per mese attivo' : 'orders per active month'}
      </strong>
      {Array.from(preferences, ([k, counts]) => (
        <p key={k} className="mt-1 break-words">
          {labels[k][it ? 1 : 0]}:{' '}
          {[...counts]
            .sort((a, b) => b[1] - a[1])
            .slice(0, 3)
            .map(([v, n]) => `${v} (${n})`)
            .join(' · ')}
        </p>
      ))}
    </section>
  );
}
