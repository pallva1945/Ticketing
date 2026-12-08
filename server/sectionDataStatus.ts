import type express from 'express';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { plain } from './bookkeepingStore';

/**
 * "Data status + Refresh" for the restricted Bookkeeping and Finance sections:
 * source, when the cached copies were read, and the month the site ledger is
 * published through (finance.site_settings key `published_through`). Read-only.
 */
export const SITE_STATUS_QUERY =
  "SELECT key, value FROM `ticketing-migration.finance.site_settings` WHERE key IN ('published_through', 'fast_refreshed_at')";

export interface SiteStatus {
  /** 'YYYY-MM' of `published_through`, or null when the key is missing. */
  publishedThrough: string | null;
  /** ISO time of the last `refresh_fast()` rebuild of the stored copies (`fast_refreshed_at`), or null. */
  dataAsOf: string | null;
}

/** finance.site_settings: published month and when the stored copies were rebuilt. */
export async function loadSiteStatus(): Promise<SiteStatus> {
  const [rows] = await getBigQueryClient().query({ query: SITE_STATUS_QUERY, location: 'EU' });
  const get = (k: string) => (rows as Record<string, unknown>[]).find(r => r.key === k)?.value;
  return { publishedThrough: parsePublishedThrough(get('published_through')), dataAsOf: parseIsoTime(get('fast_refreshed_at')) };
}
export function parsePublishedThrough(value: unknown): string | null {
  const s = String(plain(value) ?? '');
  const m = /^(\d{4})-(\d{2})/.exec(s);
  return m ? `${m[1]}-${m[2]}` : null;
}
export function parseIsoTime(value: unknown): string | null {
  const t = Date.parse(String(plain(value) ?? ''));
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
}

/** Timing log (ms) for every route of a section. Logs method, path and status only — never the query string. */
export function registerTimingLog(app: express.Application, prefix: string, logPrefix: string) {
  app.use(prefix, (req, res, next) => {
    const started = process.hrtime.bigint();
    res.on('finish', () => {
      const ms = Number((process.hrtime.bigint() - started) / 1_000_000n);
      console.log(`[${logPrefix}] ${req.method} ${req.baseUrl}${req.path} ${res.statusCode} ${ms} ms`);
    });
    next();
  });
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
  /** Rebuild the stored copies (CALL finance.refresh_fast()) and wait for it. */
  rebuild: () => Promise<void>;
  /** Read times of the section's cached copies (null = not loaded yet). */
  cachedTimes: () => (number | null)[];
  published: ReadCache<SiteStatus>;
  now: () => number;
  logPrefix: string;
}

/**
 * GET <path>: { source, updatedAt, publishedThrough, dataAsOf }. `refresh=1` first rebuilds
 * the stored copies (waits ~1 min), then clears all the section's caches so the next reads
 * of its routes go to BigQuery. Behind `guarded`.
 */
export function registerDataStatusRoute(
  app: express.Application, path: string,
  guarded: (handler: (req: express.Request, res: express.Response) => Promise<void>) => express.RequestHandler,
  opts: StatusOptions,
) {
  app.get(path, guarded(async (req, res) => {
    const refresh = req.query.refresh === '1';
    if (refresh) {
      try { await opts.rebuild(); }
      catch (error) {
        const reason = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
        console.error(`[${opts.logPrefix}] rebuild failed (reason: ${reason})`);
        res.status(503).json({ success: false, code: 'rebuild_failed' });
        return;
      }
      finally { opts.clearAll(); opts.published.clear(); }
    }
    try {
      const { value } = await opts.published(false);
      const times = opts.cachedTimes().filter((t): t is number => t !== null);
      // Oldest copy currently served; right after a refresh, or before anything was read, that is now.
      const at = !refresh && times.length ? Math.min(...times) : opts.now();
      res.json({ success: true, source: 'BigQuery', updatedAt: new Date(at).toISOString(), publishedThrough: value.publishedThrough, dataAsOf: value.dataAsOf, refreshed: refresh });
    } catch (error) {
      const reason = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
      console.error(`[${opts.logPrefix}] data status failed (reason: ${reason})`);
      res.status(503).json({ success: false, code: 'status_unavailable' });
    }
  }));
}
