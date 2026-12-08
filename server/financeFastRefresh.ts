import { getBigQueryClient } from '../src/services/bigQueryService';
import { FINANCE_DS } from '../src/services/financeFastTables';

/**
 * Rebuilds the stored copies (`_t` tables) with `CALL finance.refresh_fast()` (~1 min).
 * - after a write: debounced, at most one run per 60 s, never two at once
 *   (writes arriving during a run queue exactly one more run);
 * - Refresh button: runs now and waits;
 * - safety net (on start, then every 15 min): copies older than 15 min with a write
 *   since, or older than 6 h.
 * When a run finishes, every registered cache is cleared. Nothing here blocks a write.
 */
export const REFRESH_FAST_CALL = `CALL \`${FINANCE_DS}.refresh_fast\`()`;
export const FAST_STATE_QUERY = `SELECT
  (SELECT SAFE.TIMESTAMP(value) FROM \`${FINANCE_DS}.site_settings\` WHERE key = 'fast_refreshed_at') AS refreshed_at,
  GREATEST(
    IFNULL((SELECT MAX(reviewed_at) FROM \`${FINANCE_DS}.bk_reviews\`), TIMESTAMP '1970-01-01'),
    IFNULL((SELECT MAX(decided_at) FROM \`${FINANCE_DS}.bk_decisions\`), TIMESTAMP '1970-01-01'),
    IFNULL((SELECT MAX(decided_at) FROM \`${FINANCE_DS}.bk_treatments\`), TIMESTAMP '1970-01-01'),
    IFNULL((SELECT MAX(written_at) FROM \`${FINANCE_DS}.bk_explanations\`), TIMESTAMP '1970-01-01')) AS last_write_at`;

export const DEBOUNCE_MS = 60_000;
export const SAFETY_EVERY_MS = 15 * 60_000;
export const STALE_AFTER_WRITE_MS = 15 * 60_000;
export const MAX_AGE_MS = 6 * 60 * 60_000;

export interface FastRefreshDeps {
  call: () => Promise<void>;
  /** When the copies were last rebuilt and when the last write happened (ms, null when unknown). */
  state: () => Promise<{ refreshedAt: number | null; lastWriteAt: number | null }>;
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (handle: unknown) => void;
  log: (msg: string) => void;
}

const ts = (v: unknown): number | null => {
  const s = typeof v === 'string' ? v : (v as any)?.value;
  const n = s ? Date.parse(s) : NaN;
  return Number.isFinite(n) ? n : null;
};

const defaultDeps: FastRefreshDeps = {
  call: async () => {
    const [job] = await getBigQueryClient().createQueryJob({ query: REFRESH_FAST_CALL, location: 'EU' });
    await job.getQueryResults();
  },
  state: async () => {
    const [rows] = await getBigQueryClient().query({ query: FAST_STATE_QUERY, location: 'EU' });
    const r = (rows as Record<string, unknown>[])[0] ?? {};
    return { refreshedAt: ts(r.refreshed_at), lastWriteAt: ts(r.last_write_at) };
  },
  now: () => Date.now(),
  setTimer: (fn, ms) => { const h = setTimeout(fn, ms); (h as any).unref?.(); return h; },
  clearTimer: h => clearTimeout(h as any),
  log: msg => console.log(msg),
};

export function createFastRefresher(overrides: Partial<FastRefreshDeps> = {}) {
  const deps: FastRefreshDeps = { ...defaultDeps, ...overrides };
  const listeners = new Set<() => void>();
  let running: Promise<void> | null = null;
  let lastStart = -Infinity;
  let timer: unknown = null;
  let queued = false;
  let writesSinceStart = false;
  let enabled = false;
  let safetyTimer: unknown = null;

  const notify = () => { for (const l of listeners) { try { l(); } catch { /* a cache clear never fails the run */ } } };

  const runOnce = (reason: string): Promise<void> => {
    if (running) return running;
    if (timer !== null) { deps.clearTimer(timer); timer = null; }
    lastStart = deps.now();
    writesSinceStart = false;
    const started = deps.now();
    const p = deps.call()
      .then(() => { deps.log(`[finance-fast] refresh_fast done in ${deps.now() - started} ms (${reason})`); notify(); })
      .catch(error => {
        const code = (error as any)?.code ?? (error as any)?.errors?.[0]?.reason ?? 'unknown';
        deps.log(`[finance-fast] refresh_fast failed (${reason}, code: ${code})`);
        throw error;
      })
      .finally(() => {
        running = null;
        if (queued || writesSinceStart) { queued = false; schedule(); }
      });
    running = p;
    return p;
  };

  /** Debounced background run: at most one start per DEBOUNCE_MS. */
  const schedule = () => {
    if (!enabled) return;
    if (running) { queued = true; return; }
    if (timer !== null) return;
    const wait = Math.max(0, lastStart + DEBOUNCE_MS - deps.now());
    timer = deps.setTimer(() => { timer = null; runOnce('after a change').catch(() => undefined); }, wait);
  };

  const safetyCheck = async () => {
    try {
      const { refreshedAt, lastWriteAt } = await deps.state();
      const age = refreshedAt === null ? Infinity : deps.now() - refreshedAt;
      const writeSince = lastWriteAt !== null && (refreshedAt === null || lastWriteAt > refreshedAt);
      if ((age > STALE_AFTER_WRITE_MS && writeSince) || age > MAX_AGE_MS) await runOnce('safety net');
    } catch { /* logged by runOnce or retried at the next check */ }
  };

  return {
    /** A write that changes Bookkeeping/Finance results: schedule a rebuild, never wait for it. */
    noteWrite() {
      writesSinceStart = true;
      schedule();
    },
    /** Refresh button: run now (or join the run in progress, plus one more if writes arrived), and wait. */
    async rebuildNow() {
      if (running) {
        await running.catch(() => undefined);
        if (running) return running;
        if (!writesSinceStart) return;
      }
      return runOnce('refresh button');
    },
    /** Called after every finished rebuild. */
    onRefreshed(listener: () => void) { listeners.add(listener); return () => listeners.delete(listener); },
    /** Server start: enable background runs and the safety net. Tests never call this. */
    start() {
      if (enabled) return;
      enabled = true;
      const tick = () => { void safetyCheck(); safetyTimer = deps.setTimer(tick, SAFETY_EVERY_MS); };
      tick();
    },
    stop() {
      enabled = false;
      if (timer !== null) deps.clearTimer(timer);
      if (safetyTimer !== null) deps.clearTimer(safetyTimer);
      timer = null; safetyTimer = null;
    },
    get running() { return running !== null; },
    safetyCheck,
  };
}
export type FastRefresher = ReturnType<typeof createFastRefresher>;

/** The one refresher of this server process. */
export const financeFastRefresher = createFastRefresher();
