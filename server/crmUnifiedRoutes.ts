import { companySources, hospitalitySummary, servicePeople } from '../src/crm/hospitality.js';
import type { ServiceAccount } from '../src/crm/sources/hospitality.js';
import { sponsorPeople } from '../src/crm/sponsors';
import { membershipRoster, schoolCupSummary } from '../src/crm/programs.js';
import type express from 'express';
import type { CRMLiveSourceId, CRMSourceData } from '../src/crm/types.js';
import { LIVE_SOURCE_IDS } from '../src/crm/types.js';
import { CRM_SOURCES } from '../src/crm/sources/registry.js';
import { buildProfile, buildSummary, buildUnifiedDB, csvCell, CROSS_SELL, filterPeople, type CrossSellId, type PeopleFilters, type UnifiedDB } from '../src/crm/unified.js';

/**
 * Unified CRM (#crm): one customer database across Ticketing, Merchandising and Membership.
 * Access is checked in the database on every request (active, not expired):
 *   admin / full access → every live source; 'ticketing' → Ticketing + Membership; 'merchandising' → Merchandising.
 * The database is built only from the sources the user may see, so contact details never leak
 * across permissions. Responses are `private, no-store`, errors are generic codes, rows are never logged.
 */

type User = { id: number; role?: string; access_level?: string; status?: string; expires_at?: string | Date | null };
export interface CRMUnifiedDeps {
  authenticateUser: (req: express.Request) => { email?: string } | null | undefined;
  getUserByEmail: (email: string) => Promise<User | null | undefined>;
  getUserPermissions: (userId: number) => Promise<string[]>;
  loaders: Record<CRMLiveSourceId, (refresh: boolean) => Promise<CRMSourceData>>;
  linkShopContacts?: (sources:CRMSourceData[])=>Promise<CRMSourceData[]>;
  loadAccountServices?: () => Promise<ServiceAccount[]>;
  now?: () => number;
}

const TTL = 10 * 60 * 1000;
const PARTIAL_TTL = 60 * 1000;
const PAGE_SIZE = 50;
const EXPORT_LIMIT = 10_000;

/** Visible live sources for the request, or the HTTP status to answer. */
async function crmAccess(req: express.Request, deps: Pick<CRMUnifiedDeps, 'authenticateUser' | 'getUserByEmail' | 'getUserPermissions'>): Promise<401 | 403 | { sources: CRMLiveSourceId[]; admin: boolean }> {
  const session = deps.authenticateUser(req);
  if (!session?.email) return 401;
  const user = await deps.getUserByEmail(String(session.email));
  if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date())) return 403;
  const live = CRM_SOURCES.filter(s => s.status === 'live');
  if (user.role === 'admin' || user.access_level === 'full') return { sources: live.map(s => s.id as CRMLiveSourceId), admin: user.role === 'admin' };
  const perms = await deps.getUserPermissions(user.id);
  const visible = live.filter(s => s.permission && perms.includes(s.permission)).map(s => s.id as CRMLiveSourceId);
  return visible.length ? { sources: visible, admin: false } : 403;
}

export async function crmVisibleSources(...args: Parameters<typeof crmAccess>) {
  const access = await crmAccess(...args);
  return typeof access === 'number' ? access : access.sources;
}

const list = (v: unknown): string[] => (Array.isArray(v) ? v : v === undefined ? [] : [v]).flatMap(x => String(x).split(',')).map(s => s.trim()).filter(Boolean);
const one = (v: unknown) => (Array.isArray(v) ? String(v[0] ?? '') : v === undefined ? '' : String(v)).trim();

function filtersFrom(query: express.Request['query']): PeopleFilters {
  const type = one(query.type);
  const hasEmail = one(query.hasEmail);
  const segment = one(query.segment);
  return {
    sponsor: one(query.sponsor), relation: one(query.relation),
    q: one(query.q).slice(0, 200),
    sources: list(query.source ?? query['source[]']).filter((s): s is CRMLiveSourceId => (LIVE_SOURCE_IDS as string[]).includes(s)),
    combo: one(query.combo), season: one(query.season),
    type: type === 'company' || type === 'all' ? type : 'person',
    hasEmail: hasEmail === 'yes' || hasEmail === 'no' ? hasEmail : '',
    province: one(query.province), sort: one(query.sort),
    segment: CROSS_SELL.some(c => c.id === segment) ? segment as CrossSellId : '',
  };
}

export function registerCRMUnifiedRoutes(app: express.Application, deps: CRMUnifiedDeps) {
  const now = deps.now ?? (() => Date.now());
  const cache = new Map<string, { db: UnifiedDB; at: number; ttl: number }>();
  const pending = new Map<string, Promise<UnifiedDB>>();

  const build = async (visible: CRMLiveSourceId[], refresh: boolean): Promise<UnifiedDB> => {
    const settled = await Promise.allSettled(visible.map(async id => deps.loaders[id](refresh)));
    const sources: CRMSourceData[] = [];
    const missing: { source: CRMLiveSourceId; code: string }[] = [];
    settled.forEach((r, i) => {
      if (r.status === 'fulfilled') sources.push(r.value);
      else {
        missing.push({ source: visible[i], code: `${visible[i]}_unavailable` });
        const e = r.reason as any;
        console.warn(`CRM unified: ${visible[i]} unavailable (${String(e?.errors?.[0]?.reason || e?.code || 'error')})`);
      }
    });
    if (!sources.length) throw Object.assign(new Error('No CRM source available'), { code: 'crm_unavailable' });
    const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Rome' }).format(new Date(now()));
    const linked=deps.linkShopContacts?await deps.linkShopContacts(sources).catch(()=>{
      console.warn('CRM shop crosswalk unavailable; using standard identity rules');return sources;
    }):sources;
    return buildUnifiedDB({ sources:linked, visible: sources.map(s => s.source), missing, today });
  };

  const load = (visible: CRMLiveSourceId[], refresh: boolean) => {
    const key = [...visible].sort().join('+');
    const hit = cache.get(key);
    if (!refresh && hit && now() - hit.at < hit.ttl) return Promise.resolve(hit.db);
    let p = pending.get(key);
    if (!p) {
      p = build(visible, refresh)
        .then(db => { cache.set(key, { db, at: now(), ttl: db.missing.length ? PARTIAL_TTL : TTL }); return db; })
        .finally(() => pending.delete(key));
      pending.set(key, p);
    }
    return p;
  };

  /** Guard + database for a request; answers the error itself and returns null. */
  const guarded = async (req: express.Request, res: express.Response): Promise<{ db: UnifiedDB; visible: CRMLiveSourceId[]; admin: boolean } | null> => {
    res.set('Cache-Control', 'private, no-store');
    let access: Awaited<ReturnType<typeof crmAccess>>;
    try { access = await crmAccess(req, deps); }
    catch { res.status(503).json({ success: false, code: 'access_check_failed' }); return null; }
    if (access === 401) { res.status(401).json({ success: false, code: 'not_authenticated' }); return null; }
    if (access === 403) { res.status(403).json({ success: false, code: 'crm_access_required' }); return null; }
    try {
      return { db: await load(access.sources, one(req.query.refresh) === '1'), visible: access.sources, admin: access.admin };
    } catch (e: any) {
      // Error kind and code location only; never values or rows.
      console.warn(`CRM unified build failed (${e?.code || e?.name || 'error'} ${String(e?.stack || '').split('\n')[1]?.trim() || ''})`);
      res.status(503).json({ success: false, code: 'crm_unavailable' });
      return null;
    }
  };

  app.get('/api/crm/unified/access', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const access = await crmVisibleSources(req, deps);
      if (access === 401) { res.status(401).json({ success: false, code: 'not_authenticated' }); return; }
      if (access === 403) { res.status(403).json({ success: false, code: 'crm_access_required' }); return; }
      res.json({ success: true, sources: access });
    } catch { res.status(503).json({ success: false, code: 'access_check_failed' }); }
  });

  app.get('/api/crm/unified/hospitality', async (req,res) => {
    const g = await guarded(req,res);
    if (!g) return;
    if (!g.visible.includes('hospitality')) return res.status(403).json({success:false,code:'crm_access_required'});
    if (!g.db.hospitality) return res.status(503).json({success:false,code:'hospitality_unavailable'});
    res.json({success:true,...hospitalitySummary(g.db)});
  });

  // Lifetime follows the permission-specific CRM snapshot (including ?refresh=1).
  const services = new WeakMap<UnifiedDB,Promise<ServiceAccount[]>>();
  app.get('/api/crm/unified/companies', async (req,res) => {
    const g = await guarded(req,res);
    if (!g) return;
    if (!companySources.every(id=>g.visible.includes(id))) return res.status(403).json({success:false,code:'crm_access_required'});
    if (!deps.loadAccountServices || !companySources.every(id=>g.db.visible.includes(id))) return res.status(503).json({success:false,code:'companies_unavailable'});
    try {
      const pending = services.get(g.db) ?? deps.loadAccountServices();
      services.set(g.db,pending);
      const rows = await pending;
      const key = one(req.query.company);
      if (!key) return res.json({success:true,rows});
      if (!rows.some(r=>r.account_key===key)) return res.status(404).json({success:false,code:'not_found'});
      res.json({success:true,...servicePeople(g.db,key)});
    } catch {
      services.delete(g.db);
      res.status(503).json({success:false,code:'companies_unavailable'});
    }
  });

  app.get('/api/crm/unified/sponsors', async (req,res) => {
    const g = await guarded(req,res);
    if (!g) return;
    if (!g.visible.includes('sponsorship')) return res.status(403).json({success:false,code:'crm_access_required'});
    if (!g.db.sponsors) return res.status(503).json({success:false,code:'sponsorship_unavailable'});
    const key = one(req.query.company);
    const result = key ? sponsorPeople(g.db,key) : g.db.sponsors.list;
    if (!result) return res.status(404).json({success:false,code:'not_found'});
    res.json({success:true,...result});
  });

  for (const source of ['membership', 'schoolCup'] as const) {
    app.get(`/api/crm/unified/${source}`, async (req, res) => {
      const g = await guarded(req, res);
      if (!g) return;
      if (!g.visible.includes(source)) { res.status(403).json({ success: false, code: 'crm_access_required' }); return; }
      if (!g.db.visible.includes(source)) { res.status(503).json({ success: false, code: `${source}_unavailable` }); return; }
      const data = source === 'membership'
        ? membershipRoster(g.db, one(req.query.tier), one(req.query.q).slice(0, 200), Number(req.query.page))
        : schoolCupSummary(g.db);
      res.json({ success: true, ...data });
    });
  }

  app.get('/api/crm/unified/summary', async (req, res) => {
    const g = await guarded(req, res);
    if (!g) return;
    const chosen = list(req.query.source ?? req.query['source[]']).filter((s): s is CRMLiveSourceId => (LIVE_SOURCE_IDS as string[]).includes(s));
    res.json({ success: true, ...buildSummary(g.db, one(req.query.season), chosen) });
  });

  app.get('/api/crm/unified/people', async (req, res) => {
    const g = await guarded(req, res);
    if (!g) return;
    const rows = filterPeople(g.db, filtersFrom(req.query));
    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    const page = Math.min(pages, Math.max(1, Math.floor(Number(one(req.query.page)) || 1)));
    const totals = rows.reduce((t, r) => ({ spend: t.spend + r.totalSpend, withEmail: t.withEmail + (r.email ? 1 : 0) }), { spend: 0, withEmail: 0 });
    res.json({
      success: true, total: rows.length, page, pages, pageSize: PAGE_SIZE,
      totals: { spend: Math.round(totals.spend * 100) / 100, withEmail: totals.withEmail },
      sponsorOptions: g.db.sponsors?.list.rows.map(r=>({key:r.sponsor_key,name:r.sponsor_name})),
      rows: rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
      visible: g.db.visible, missing: g.db.missing, seasons: g.db.seasons, builtAt: g.db.builtAt,
    });
  });

  app.get('/api/crm/unified/person/:id', async (req, res) => {
    const g = await guarded(req, res);
    if (!g) return;
    const profile = buildProfile(g.db, String(req.params.id || ''));
    if (!profile) { res.status(404).json({ success: false, code: 'not_found' }); return; }
    res.json({ success: true, visible: g.db.visible, ...profile });
  });

  app.get('/api/crm/unified/export.csv', async (req, res) => {
    const g = await guarded(req, res);
    if (!g) return;
    const allowStudents = g.admin && req.query.includeSchoolCup === '1';
    const rows = filterPeople(g.db, filtersFrom(req.query))
      .filter(r => allowStudents || r.sources.some(source => source !== 'schoolCup'))
      .slice(0, EXPORT_LIMIT);
    const header = ['id', 'name', 'type', 'email', 'phone', 'age', 'province', 'sources', 'ticketing_spend', 'tickets_bought', 'tickets_used',
      'merch_spend', 'merch_orders', 'membership_package', 'membership_status', 'membership_spend', 'total_spend', 'first_seen', 'last_activity', 'flags'];
    if (g.db.hospitality) header.push('hospitality_spend');
    if (g.db.sponsors) header.push('sponsor_company','sponsor_relation');
    const lines = rows.map(r => [r.id, r.name, r.type, r.email, r.phone, r.age ?? '', r.province, r.sources.join('+'), r.ticketingSpend, r.ticketsBought,
      r.ticketsUsed, r.merchSpend, r.merchOrders, r.membership?.package ?? '', r.membership?.status ?? '', r.membershipSpend, r.totalSpend,
      r.firstSeen.slice(0, 10), r.lastActivity.slice(0, 10), r.flags.join(' '),
      ...(g.db.hospitality ? [r.hospitalitySpend] : []),
      ...(g.db.sponsors ? [r.sponsors?.map(s=>s.name).join(' | ') ?? '', r.sponsors?.map(s=>s.relation).join(' | ') ?? ''] : [])].map(csvCell).join(','));
    res.set('Content-Type', 'text/csv; charset=utf-8');
    res.set('Content-Disposition', 'attachment; filename="crm-people.csv"');
    res.send('\uFEFF' + [header.join(','), ...lines].join('\n'));
  });
}
