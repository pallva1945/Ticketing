import { AsyncLocalStorage } from 'node:async_hooks';
import type { XShopRun } from '../src/types/merchandising';

// Only the current lease owner has this context. No URLs, IDs, headers or bodies.
export const runContext = new AsyncLocalStorage<XShopRun>();
export const resources = ['orders', 'products', 'variations', 'refunds', 'customers', 'coupons', 'notes'] as const;
export function recordResponse(resource: string, response: Response) {
  const run = runContext.getStore();
  const key = resources.find((k) => resource.split('/').at(-1) === k);
  if (!run || !key) return;
  const type = response.headers.get('content-type') || '';
  const status = `${response.status} ${/json/i.test(type) ? 'JSON' : /html/i.test(type) ? 'HTML' : 'other'}`;
  const resourceCounts = (run.http[key] ??= {});
  resourceCounts[status] = (resourceCounts[status] || 0) + 1;
}
export function cleanRun(raw: unknown): XShopRun | undefined {
  if (!raw || typeof raw !== 'object') return;
  const r = raw as XShopRun;
  if (!['incremental', 'full', 'shared', 'rebuild'].includes(r.mode)) return;
  const run: XShopRun = {
    mode: r.mode,
    http: {},
    warehouse: r.warehouse === true || r.warehouse === false ? r.warehouse : null,
  };
  for (const k of resources) {
    for (const [label, count] of Object.entries(r.http?.[k] || {})) {
      if (/^[1-5]\d\d (JSON|HTML|other)$/.test(label) && Number.isSafeInteger(count) && count > 0)
        (run.http[k] ??= {})[label] = count;
    }
  }
  for (const k of ['received', 'added', 'modified', 'products', 'customers', 'notesFailed'] as const) {
    const n = r[k];
    if (typeof n === 'number' && Number.isSafeInteger(n) && n >= 0) run[k] = n;
  }
  return run;
}
