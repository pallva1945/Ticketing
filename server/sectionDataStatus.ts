import type express from 'express';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { plain } from './bookkeepingStore';

/**
 * "Data status + Refresh" for the restricted Bookkeeping and Finance sections:
 * source, when the cached copies were read, and the month the site ledger is
 * published through (finance.site_settings key `published_through`). Read-only.
 */
export const PUBLISHED_THROUGH_QUERY =
  "SELECT value FROM `ticketing-migration.finance.site_settings` WHERE key = 'published_through' LIMIT 1";

/** 'YYYY-MM' of the published_through setting, or null when the key is missing. */
export async function loadPublishedThroughSetting(): Promise<string | null> {
  const [rows] = await getBigQueryClient().query({ query: PUBLISHED_THROUGH_QUERY, location: 'EU' });
  return parsePublishedThrough((rows as Record<string, unknown>[])[0]?.value);
}
export function parsePublishedThrough(value: unknown): string | null {
  const s = String(plain(value) ?? '');
  const m = /^(\d{4})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}` : null;
}

export interface ReadCache<T> {
  (refresh: boolean): Promise<{ at: number; value: T }>;
  /** Drop the copy; a read already running is not stored. */
  clear(): void;
  /** When the current copy was read, or null. */
  cachedAt(): number | null;
}

/** Shared server cache: TTL, failures not cached, one read at a time, `refresh` re-reads copies older than `minAge`. */
export function createReadCache<T>(load: () => Promise<T>, now: () => number, ttlMs: number, refreshMinAgeMs: number): ReadCache<T> {
  let cached: { at: number; value: T } | null = null;
  let inflight: Promise<{ at: number; value: T }> | null = null;
  let generation = 0;
  const get = (async (refresh: boolean) => {
    const age = cached ? now() - cached.at : Infinity;
    if (cached && age <= ttlMs && !(refresh && age > refreshMinAgeMs)) return cached;
    if (!inflight) {
      const gen = generation;
      const p: Promise<{ at: number; value: T }> = load()
        .then(value => {
          const entry = { at: now(), value };
          if (gen === generation) cached = entry;
          return entry;
        })
        .finally(() => { if (inflight === p) inflight = null; });
      inflight = p;
    }
    return inflight;
  }) as ReadCache<T>;
  get.clear = () => { generation++; cached = null; inflight = null; };
  get.cachedAt = () => cached?.at ?? null;
  return get;
}

interface StatusOptions {
  /** Drop every server cache behind the section's routes. */
  clearAll: () => void;
  /** Read times of the section's cached copies (null = not loaded yet). */
  cachedTimes: () => (number | null)[];
  published: ReadCache<string | null>;
  now: () => number;
  logPrefix: string;
}

/**
 * GET <path>: { source, updatedAt, publishedThrough }. `refresh=1` first clears all the
 * section's caches so the next reads of its routes go to BigQuery. Behind `guarded`.
 */
export function registerDataStatusRoute(
  app: express.Application, path: string,
  guarded: (handler: (req: express.Request, res: express.Response) => Promise<void>) => express.RequestHandler,
  opts: StatusOptions,
) {
  app.get(path, guarded(async (req, res) => {
    const refresh = req.query.refresh === '1';
    if (refresh) { opts.clearAll(); opts.published.clear(); }
    try {
      const { value } = await opts.published(false);
      const times = opts.cachedTimes().filter((t): t is number => t !== null);
      // Oldest copy currently served; right after a refresh, or before anything was read, that is now.
      const at = !refresh && times.length ? Math.min(...times) : opts.now();
      res.json({ success: true, source: 'BigQuery', updatedAt: new Date(at).toISOString(), publishedThrough: value, refreshed: refresh });
    } catch (error) {
      const reason = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
      console.error(`[${opts.logPrefix}] data status failed (reason: ${reason})`);
      res.status(503).json({ success: false, code: 'status_unavailable' });
    }
  }));
}
