export type ShopConsents = Record<
  'marketing' | 'profiling' | 'thirdParties' | 'privacy' | 'privacyRead' | 'terms',
  boolean | null
>;
export interface ShopAccount {
  customerId: string;
  registeredAt: string;
  consent: ShopConsents;
}
export interface ShopBuyer {
  customerId: string;
  billingEmail: string;
  phone: string;
  company: string;
  vat: string;
  address: string;
  city: string;
  postcode: string;
  province: string;
  country: string;
  note: string;
  shipping: string;
  identity: 'billing' | 'account' | 'fan email' | 'fan account' | 'anonymous';
}
export interface ShopPurchase {
  fanEmail: string;
  fanMembership: string;
  fanSeason: string;
  fanLevel: string;
  fanSubject: string;
  fanReadAt: string;
  fanDiscountCents: string;
  membershipId: string;
  coupon: string;
  register: string;
  cashier: string;
  payment: string;
  shippingMethod: string;
  source: string;
  utmSource: string;
  device: string;
  referrer: string;
}
export interface ShopAttributes {
  size: string;
  colour: string;
  player: string;
  jerseyName: string;
  jerseyNumber: string;
  personalization: string;
}
export interface ShopVisit {
  purchase: ShopPurchase;
  products: { title: string; quantity: number; attributes?: ShopAttributes }[];
}
