/**
 * Giveaway details from XShop's private order notes. Since the move from Shopify the "AUT/DET" tags
 * are gone: staff now write them as order notes ("AUT: MZ", "MOT: SPONSOR (OJM)", "DET …", "DIP: …").
 * Order notes are not part of the order payload or its webhooks, so they are read from the API
 * (`orders/{id}/notes`) for giveaway orders (total 0) — or taken from the payload when XShop adds
 * them there (`order_notes` / `notes`). Only staff-written notes are kept: no author, no system lines.
 */
type Row = Record<string, any>;

export interface XShopOrderNote { id: string; at: string; text: string }
export interface GiveawayNotes { authorizedBy: string | null; reason: string | null }

const ENTITIES: Record<string, string> = { amp: '&', quot: '"', apos: "'", lt: '<', gt: '>', nbsp: ' ', rarr: '→' };
const clean = (html: unknown) => String(html ?? '')
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(#\d+|#x[0-9a-f]+|[a-z]+);/gi, (whole, code: string) => code[0] === '#'
    ? String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : Number(code.slice(1)))
    : ENTITIES[code.toLowerCase()] ?? whole)
  .replace(/\s+/g, ' ').trim();

/** Lines WooCommerce/XShop write by themselves (status, stock, items, coupons, refunds, imports). */
const SYSTEM_AUTHORS = new Set(['woocommerce', 'xshop', 'system']);
const SYSTEM_TEXT = /^(lo stato dell'ordine|order status changed|livelli del magazzino|stock levels|riga articol|righe articol|added line item|codice promozionale|il codice promozionale|coupon|articolo|rimoss|removed|rimborso|refund|importato da shopify)/i;

/** Staff notes from the API (or from the payload), oldest first. Customer-facing notes are left out. */
export function staffNotes(raw: unknown): XShopOrderNote[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((n: Row) => n && typeof n === 'object' && n.customer_note !== true && !SYSTEM_AUTHORS.has(String(n.author ?? '').trim().toLowerCase()))
    .map((n: Row) => ({ id: String(n.id ?? ''), at: String(n.date_created_gmt ?? n.date_created ?? ''), text: clean(n.note ?? n.content ?? n.text).slice(0, 500) }))
    .filter(n => n.text && !SYSTEM_TEXT.test(n.text))
    .sort((a, b) => a.at.localeCompare(b.at) || a.id.localeCompare(b.id));
}

/** Notes XShop may put in the order itself (webhook payload or history export). */
export function payloadNotes(payload: Row): XShopOrderNote[] | null {
  const raw = payload?.order_notes ?? payload?.notes;
  return Array.isArray(raw) ? staffNotes(raw) : null;
}

const KEY = /^(aut|det|mot|dip)\b\.?\s*[:\-–]?\s*/i;
const unique = (values: string[]) => [...new Set(values.filter(Boolean))];

/**
 * "AUT …" = who authorised the giveaway; "MOT …" / "DET …" = why (or what it is). A single note may
 * hold both ("Aut Marco Det sponsor dinner"). Other staff notes are the reason when no MOT/DET exists.
 */
export function parseGiveawayNotes(notes: XShopOrderNote[]): GiveawayNotes {
  const authorized: string[] = [], reasons: string[] = [], other: string[] = [];
  for (const { text } of notes) {
    const match = text.match(KEY);
    if (!match) { other.push(text); continue; }
    // Split a note holding several keys: "AUT MZ DET cena sponsor" → AUT "MZ", DET "cena sponsor".
    const parts = text.split(/\s+(?=(?:aut|det|mot)\b\.?\s*[:\-–]?\s)/i);
    for (const part of parts) {
      const key = part.match(KEY);
      const value = key ? part.slice(key[0].length).trim() : part.trim();
      if (!value) continue;
      const kind = key?.[1].toLowerCase();
      if (kind === 'aut') authorized.push(value);
      else if (kind === 'det' || kind === 'mot') reasons.push(value);
      else other.push(kind === 'dip' ? `DIP: ${value}` : value);
    }
  }
  const reason = unique(reasons.length ? reasons : other).join(' · ');
  return { authorizedBy: unique(authorized).join(' · ') || null, reason: reason || null };
}

/** Giveaway orders whose notes are worth reading: total 0 and written in XShop (imported Shopify orders have only the import note). */
export function wantsGiveawayNotes(payload: Row): boolean {
  return Number(payload?.total) === 0 && String(payload?.created_via ?? '') !== 'shopify-import'
    && Array.isArray(payload?.line_items) && payload.line_items.length > 0;
}
