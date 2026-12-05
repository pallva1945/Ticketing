import type express from 'express';
import { authenticateAdmin, authenticateUser } from './adminRoutes.js';
import { getSetting, setSetting, getUserByEmail, getUserPermissions } from './db.js';
import { normalizeBopsSheetConfig } from '../src/utils/bopsCostSheet.js';
import { costFinancialReaders } from './costFinancialSheets.js';

const CONFIG_KEY = 'bops_cost_sheet_config';
const defaultDependencies = {
  authenticateAdmin, authenticateUser, getSetting, setSetting, getUserByEmail, getUserPermissions,
  loadBops: () => costFinancialReaders.bops(),
  loadLabor: () => costFinancialReaders.labor(),
  clearBops: () => costFinancialReaders.clearBops(),
};
export function registerBopsCostRoutes(app: express.Application, overrides: Partial<typeof defaultDependencies> = {}) {
  const deps = { ...defaultDependencies, ...overrides };
  const readFinancials = (kind: 'bops' | 'labor' | 'summary'): express.RequestHandler => async (req, res) => {
    const auth = deps.authenticateUser(req);
    if (!auth) { res.status(401).json({ success: false, message: 'Not authenticated' }); return; }
    try {
      const user = await deps.getUserByEmail(auth.email);
      if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date())) {
        res.status(403).json({ success: false, message: 'Your access is not active' }); return;
      }
      const allowedPages = kind === 'summary' ? ['cost', 'pnl'] : ['cost'];
      if (user.access_level !== 'full' && !(await deps.getUserPermissions(user.id)).some(page => allowedPages.includes(page))) {
        res.status(403).json({ success: false, message: 'Cost Center access required' }); return;
      }
      let data;
      if (kind === 'summary') {
        const [bops, labor] = await Promise.all([deps.loadBops(), deps.loadLabor()]);
        const current = bops.data.find(row => row.season === '26/27');
        if (!current) throw new Error('No BOps financials.');
        data = { success: true, bops: current.totalBops, labor: labor.data.totals.total, cutoff: bops.cutoff };
      } else data = await (kind === 'bops' ? deps.loadBops() : deps.loadLabor());
      res.set('Cache-Control', 'private, no-store').json(data);
    } catch {
      // In particular, never serialize provider errors that might contain Labor rows.
      res.status(503).json({ success: false, message: `Could not read ${kind === 'bops' ? 'BOps Financial sheet' : 'Labor Financials sheet'} or the published finance cut-off. No fallback data is used.` });
    }
  };
  app.get('/api/costs/bops/data', readFinancials('bops'));
  app.get('/api/costs/labor/data', readFinancials('labor'));
  app.get('/api/costs/financial-summary', readFinancials('summary'));
  app.get('/api/costs/bops/sheet-config', async (req, res) => {
    if (!deps.authenticateAdmin(req, res)) return;
    try {
      const saved = await deps.getSetting(CONFIG_KEY);
      res.json({ success: true, ...(saved ? JSON.parse(saved) : { sheetId: '', sheetName: '' }) });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Could not load sheet configuration.' });
    }
  });
  app.post('/api/costs/bops/sheet-config', async (req, res) => {
    if (!deps.authenticateAdmin(req, res)) return;
    let config;
    try { config = normalizeBopsSheetConfig(req.body?.sheetId, req.body?.sheetName); }
    catch (error: any) { res.status(400).json({ success: false, message: error.message }); return; }
    try {
      await deps.setSetting(CONFIG_KEY, JSON.stringify(config));
      deps.clearBops();
      res.json({ success: true, ...config });
    } catch (error: any) {
      res.status(500).json({ success: false, message: error.message || 'Could not save sheet configuration.' });
    }
  });
  app.post('/api/costs/bops/sync-sheet', async (req, res) => {
    if (!deps.authenticateAdmin(req, res)) return;
    res.status(410).json({ success: false, message: 'BOps costs are read live from the Financial sheet with a 10-minute cache. Manual updates are retired.' });
  });
}