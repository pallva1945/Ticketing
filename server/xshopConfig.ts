/** Only fixed server-side settings select a store. Never accept a store, URL or prefix from a request. */
export const MERCH_STORE = {
  id: 'merch', prefix: 'xshop_', webhookPath: '/api/xshop/webhook',
  root: 'https://store.pallacanestrovarese.it/wp-json/wc/v3/',
  keyName: 'XSHOP_CONSUMER_KEY', secretName: 'XSHOP_CONSUMER_SECRET', webhookName: 'XSHOP_WEBHOOK_SECRET',
} as const;
export const FB_STORE = {
  id: 'fb', prefix: 'xshop_fb_', webhookPath: '/api/xshop/fb/webhook',
  urlName: 'XSHOP_FB_URL', keyName: 'XSHOP_FB_CONSUMER_KEY', secretName: 'XSHOP_FB_CONSUMER_SECRET', webhookName: 'XSHOP_FB_WEBHOOK_SECRET',
} as const;
export type XShopConfig = typeof MERCH_STORE | typeof FB_STORE;

export function fbRoot(env = process.env): string | null {
  const raw = env[FB_STORE.urlName]?.trim();
  if (!raw) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return null;
    url.pathname = url.pathname.replace(/\/+$/, '').replace(/\/wp-json\/wc\/v3$/, '') + '/wp-json/wc/v3/';
    if (url.href === MERCH_STORE.root) return null;
    return url.href;
  } catch { return null; }
}
export function fbConfigured(env = process.env) {
  return !!fbRoot(env) && [FB_STORE.keyName, FB_STORE.secretName, FB_STORE.webhookName].every(k => !!env[k]?.trim());
}
