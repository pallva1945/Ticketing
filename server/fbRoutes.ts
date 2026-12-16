import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions } from './db.js';
import { fetchFBFromBigQuery } from '../src/services/bigQueryService.js';
import type { FBData } from '../src/utils/fb.js';

const defaults = { authenticateUser, getUserByEmail, getUserPermissions, fetchFBFromBigQuery };
export function registerFBRoutes(app: express.Application, ttl: number, deps = defaults, fbConnected = false) {
  let cache: { data: FBData; timestamp: number } | undefined;
  let pending: Promise<FBData> | undefined;
  app.get('/api/fb/bigquery', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const session = deps.authenticateUser(req);
      if (!session?.email) return res.status(401).json({ success: false, code: 'not_authenticated' });
      const user = await deps.getUserByEmail(String(session.email));
      if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date()) ||
        !(user.role === 'admin' || user.access_level === 'full' || (await deps.getUserPermissions(user.id)).includes('gameday'))) {
        return res.status(403).json({ success: false, code: 'gameday_access_required' });
      }
      const refresh = req.query.refresh === 'true' || req.query.refresh === '1';
      if (!refresh && cache && Date.now() - cache.timestamp < ttl) {
        return res.json({ success: true, fbConnected, ...cache.data, cached: true, cacheAge: Date.now() - cache.timestamp });
      }
      pending ??= deps.fetchFBFromBigQuery().then(data => {
        cache = { data, timestamp: Date.now() };
        return data;
      }).finally(() => { pending = undefined; });
      return res.json({ success: true, fbConnected, ...await pending, cached: false });
    } catch {
      return res.status(503).json({ success: false, code: 'fb_unavailable' });
    }
  });
  return () => { cache = undefined; };
}
