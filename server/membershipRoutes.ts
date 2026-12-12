import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions } from './db.js';
import { getBigQueryClient } from '../src/services/bigQueryService.js';
import type { MembershipRow } from '../src/utils/membership.js';

/**
 * BOps memberships: one row per member from `ticketing-migration.ticketing_migration.membership_db` (EU).
 * Personal data (names, emails, phones, birth dates): guarded like the CRM page (Ticketing access, checked
 * in the database on every request), never logged, never cached by the browser.
 */
export const MEMBERSHIP_TABLE = 'ticketing-migration.ticketing_migration.membership_db';
export const MEMBERSHIP_CRM_PAGE = 'ticketing';
const TTL = 10 * 60 * 1000;

const QUERY = `SELECT
  CAST(membership_id AS STRING) AS membership_id, CAST(season AS STRING) AS season, status,
  last_name, name, holder_type, gender, email, CAST(cell AS STRING) AS cell, CAST(phone AS STRING) AS phone,
  CAST(dob AS STRING) AS dob, pob, nationality, province, address,
  buyer_last_name, buyer_name, buyer_email, CAST(buyer_cell AS STRING) AS buyer_cell,
  \`group\` AS \`group\`, zone, pv_zone, CAST(seat AS STRING) AS seat, package, price_type, sell, payment, channel, event,
  CAST(buy_date AS STRING) AS buy_date,
  CAST(pass_price_gross AS FLOAT64) AS pass_price_gross, CAST(pass_net AS FLOAT64) AS pass_net,
  CAST(membership_gross AS FLOAT64) AS membership_gross, CAST(membership_net AS FLOAT64) AS membership_net,
  CAST(membership_vat AS FLOAT64) AS membership_vat, source
FROM \`${MEMBERSHIP_TABLE}\``;

const TEXT = ['membership_id', 'season', 'status', 'last_name', 'name', 'holder_type', 'gender', 'email', 'cell', 'phone', 'dob',
  'pob', 'nationality', 'province', 'address', 'buyer_last_name', 'buyer_name', 'buyer_email', 'buyer_cell', 'group', 'zone',
  'pv_zone', 'seat', 'package', 'price_type', 'sell', 'payment', 'channel', 'event', 'buy_date', 'source'] as const;
const MONEY = ['pass_price_gross', 'pass_net', 'membership_gross', 'membership_net', 'membership_vat'] as const;

export function normalizeMembershipRow(raw: Record<string, unknown>): MembershipRow {
  const row: Record<string, unknown> = {};
  for (const k of TEXT) {
    const v = raw[k];
    const s = v === null || v === undefined ? '' : typeof v === 'object' && 'value' in (v as object) ? String((v as { value: unknown }).value) : String(v);
    row[k] = s.trim();
  }
  for (const k of MONEY) {
    const n = Number(raw[k]);
    row[k] = raw[k] === null || raw[k] === undefined || !Number.isFinite(n) ? null : n;
  }
  return row as unknown as MembershipRow;
}

async function queryMemberships(): Promise<MembershipRow[]> {
  const [rows] = await getBigQueryClient().query({ query: QUERY, location: 'EU' });
  return (rows as Record<string, unknown>[]).map(normalizeMembershipRow);
}

const defaultDeps = { authenticateUser, getUserByEmail, getUserPermissions, fetchRows: queryMemberships, now: () => Date.now() };

/** Same rule as the CRM page: admin, full access, or the Ticketing page. */
export async function hasMembershipAccess(req: express.Request, deps: Pick<typeof defaultDeps, 'authenticateUser' | 'getUserByEmail' | 'getUserPermissions'>): Promise<401 | 403 | true> {
  const session = deps.authenticateUser(req);
  if (!session?.email) return 401;
  const user = await deps.getUserByEmail(String(session.email));
  if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date())) return 403;
  if (user.role === 'admin' || user.access_level === 'full') return true;
  return (await deps.getUserPermissions(user.id)).includes(MEMBERSHIP_CRM_PAGE) ? true : 403;
}

export function registerMembershipRoutes(app: express.Application, overrides: Partial<typeof defaultDeps> = {}) {
  const deps = { ...defaultDeps, ...overrides };
  let cached: { rows: MembershipRow[]; at: number } | null = null;
  let pending: Promise<{ rows: MembershipRow[]; at: number }> | null = null;
  const load = (refresh: boolean) => {
    if (!refresh && cached && deps.now() - cached.at < TTL) return Promise.resolve(cached);
    if (!pending) {
      // Failures are not cached and an expired copy is never served.
      pending = deps.fetchRows().then(rows => (cached = { rows, at: deps.now() }))
        .finally(() => { pending = null; });
    }
    return pending;
  };

  app.get('/api/bops/memberships', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    let access: 401 | 403 | true;
    try { access = await hasMembershipAccess(req, deps); }
    catch { res.status(503).json({ success: false, code: 'access_check_failed', message: 'Access could not be checked.' }); return; }
    if (access === 401) { res.status(401).json({ success: false, code: 'not_authenticated', message: 'Not authenticated' }); return; }
    if (access === 403) { res.status(403).json({ success: false, code: 'crm_access_required', message: 'CRM (Ticketing) access required' }); return; }
    try {
      const snapshot = await load(req.query.refresh === '1');
      res.json({ success: true, rows: snapshot.rows, fetchedAt: new Date(snapshot.at).toISOString() });
    } catch (error: any) {
      // Never log rows or provider payloads: only that the feed failed and the BigQuery reason code.
      console.warn(`Membership feed unavailable (${String(error?.errors?.[0]?.reason || error?.code || 'error')})`);
      res.status(503).json({ success: false, code: 'memberships_unavailable', message: 'Membership data not loaded yet' });
    }
  });
  // Shared with the unified CRM so both read the same 10-minute copy.
  return { load };
}
