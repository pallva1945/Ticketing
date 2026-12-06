/**
 * Writes that touch a month already published on the site come back from the
 * server as 409 `published_month`. The page registers a dialog; the write is
 * retried with `confirmPublished: true` only after an explicit "yes".
 */
export const PUBLISHED_CONFIRM_TEXT = 'This month is already published on the site. The change will alter published numbers once applied.';

export type PublishedAsk = (months: string[]) => Promise<boolean>;

export class PublishedCancelled extends Error {
  constructor() { super('Change cancelled'); this.name = 'PublishedCancelled'; }
}

let handler: PublishedAsk | null = null;
export function setPublishedConfirmHandler(next: PublishedAsk | null) { handler = next; }

const fallbackAsk: PublishedAsk = async () => (typeof window !== 'undefined' ? window.confirm(PUBLISHED_CONFIRM_TEXT) : false);

export async function withPublishedConfirm<T, B extends Record<string, unknown>>(
  call: (body: B & { confirmPublished?: boolean }) => Promise<T>, body: B, ask?: PublishedAsk,
): Promise<T> {
  try { return await call(body); }
  catch (error) {
    const e = error as { code?: string; months?: string[] };
    if (e?.code !== 'published_month') throw error;
    const ok = await (ask ?? handler ?? fallbackAsk)(Array.isArray(e.months) ? e.months : []);
    if (!ok) throw new PublishedCancelled();
    return call({ ...body, confirmPublished: true });
  }
}
