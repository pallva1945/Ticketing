import type express from 'express';
import { authenticateUser } from './adminRoutes';
import { loadXShopData, getXShopRefreshHistory } from './xshopApi';
import { getMerchSeason, isMerchSale } from '../src/types/merchandising';
import { periodOf } from '../src/utils/corpVerticals';
import { scopeOrdersToTreatment, shippingByMonth } from '../src/utils/xshopTreatments';
import { readXShopProductMap } from './xshopProductMap';

export function hasMerchandisingAccess(user: { role?: string; accessLevel?: string; permissions?: string[] }) {
  return user.role === 'admin' || user.accessLevel === 'full' || !!user.permissions?.includes('merchandising');
}

export function registerXShopRoutes(app: express.Application) {
  app.get('/api/merch/refresh-history', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = authenticateUser(req);
    if (!user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }
    if (!hasMerchandisingAccess(user)) {
      res.status(403).json({ success: false, message: 'Merchandising access required' });
      return;
    }
    try {
      res.json({ success: true, ...await getXShopRefreshHistory() });
    } catch {
      res.status(503).json({ success: false, message: 'XShop refresh history is unavailable' });
    }
  });
  app.get('/api/merch/product-map', async (req, res) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const user = authenticateUser(req);
    if (!user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }
    if (!hasMerchandisingAccess(user)) {
      res.status(403).json({ success: false, message: 'Merchandising access required' });
      return;
    }
    try {
      res.json({ success: true, rules: (await readXShopProductMap()).rules });
    } catch {
      res.status(503).json({ success: false, message: 'The XShop product mapping could not be read' });
    }
  });
  app.get('/api/merch/data', async (req, res) => {
    const user = authenticateUser(req);
    if (!user) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }
    if (!hasMerchandisingAccess(user)) {
      res.status(403).json({ success: false, message: 'Merchandising access required' });
      return;
    }
    try {
      res.setHeader('Cache-Control', 'private, no-store');
      // Accounting detail and pending orders are for the books feed only.
      const { pendingPayment: _pending, ...data } = await loadXShopData(req.query.refresh === 'true', req.query.refresh === 'true' || req.query.wait === 'true');
      res.json({ ...data, orders: data.orders.map(({ accounting: _accounting, ...order }) => order) });
    } catch (error) {
      res.status(502).json({ success: false, message: error instanceof Error ? error.message : 'XShop data is unavailable' });
    }
  });
  app.get('/api/merch/season-revenue', async (req, res) => {
    if (!authenticateUser(req)) {
      res.status(401).json({ success: false, message: 'Not authenticated' });
      return;
    }
    try {
      const season = typeof req.query.season === 'string' ? req.query.season.replace('-', '/') : '26/27';
      if (!/^\d{2}\/\d{2}$/.test(season)) {
        res.status(400).json({ success: false, message: 'Invalid merchandising season' });
        return;
      }
      const data = await loadXShopData(req.query.refresh === 'true', req.query.refresh === 'true' || req.query.wait === 'true');
      const orders = data.orders.filter(order => isMerchSale(order) && getMerchSeason(order.processedAt) === season);
      // Merchandise products only (Luis's mapping), net ex VAT per Rome calendar month (YYYY-MM-01),
      // for comparison with the books' closed months. No mapping → no comparison (never all products).
      let byMonth: Record<string, number> | null = null;
      // Shipping charged to customers is Merchandising revenue in the books (feed Shipping rows).
      const shipping = shippingByMonth(orders, periodOf);
      let mappingError: string | null = null;
      try {
        const { map } = await readXShopProductMap();
        const byMonthCents: Record<string, number> = {};
        for (const order of scopeOrdersToTreatment(orders, map, 'merchandise')) {
          const period = periodOf(order.processedAt);
          if (period) byMonthCents[period] = (byMonthCents[period] || 0) + Math.round((order.totalPrice - order.totalTax) * 100);
        }
        byMonth = Object.fromEntries(Object.entries(byMonthCents).map(([period, value]) => [period, value / 100]));
      } catch {
        mappingError = 'The XShop product mapping could not be read';
      }
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ success: true, source: data.source, complete: data.complete, byMonth, shippingByMonth: shipping, mappingError,
        revenue: Math.round(orders.reduce((sum, order) => sum + order.totalPrice - order.totalTax, 0) * 100) / 100,
        orderCount: orders.length, season, lastUpdated: data.lastUpdated, snapshotStatus: data.snapshotStatus });
    } catch (error) {
      res.status(502).json({ success: false, revenue: 0, message: error instanceof Error ? error.message : 'XShop data is unavailable' });
    }
  });
}
