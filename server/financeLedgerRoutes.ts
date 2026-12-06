import type express from 'express';
import { fetchFinanceSiteLines } from '../src/services/bigQueryService';
import { loadFinanceLedger } from './financeLedgerStore';
import {
  buildFinanceCostData, buildFinanceRevenueRows, buildVerticalRevenueData, createFinanceLedgerCache,
  FINANCE_MODULE_TABS, FINANCE_SOURCE_MESSAGE, financePeriods,
} from './financeLedger';

export function registerFinanceLedgerRoutes(app: express.Application, fetchRows = fetchFinanceSiteLines) {
  const load = fetchRows === fetchFinanceSiteLines ? loadFinanceLedger : createFinanceLedgerCache(fetchRows);
  const retired: express.RequestHandler = (_req, res) => {
    res.status(410).json({ success: false, message: FINANCE_SOURCE_MESSAGE });
  };
  // Register before the legacy handlers. Other module names continue unchanged.
  app.all(['/api/costs/upload', '/api/costs/sheet-config', '/api/costs/sync-sheet'], retired);
  for (const path of ['/api/revenue/sheet-config/:module', '/api/revenue/sync-sheet/:module']) {
    app.all(path, (req, res, next) => {
      if (Object.hasOwn(FINANCE_MODULE_TABS, String(req.params.module))) return retired(req, res, next);
      next();
    });
  }
  app.get('/api/costs/data', async (_req, res) => {
    try {
      const { rows, fetchedAt } = await load();
      res.json({
        success: true, source: 'bigquery-finance', periods: financePeriods(rows),
        data: buildFinanceCostData(rows), uploadedAt: new Date(fetchedAt).toISOString(),
      });
    } catch (error: any) {
      res.status(503).json({ success: false, message: error.message, source: 'bigquery-finance' });
    }
  });
  app.get('/api/finance/vertical-revenue', async (_req, res) => {
    try {
      const { rows, fetchedAt } = await load();
      res.json({
        success: true, source: 'bigquery-finance', periods: financePeriods(rows),
        data: buildVerticalRevenueData(rows), updatedAt: new Date(fetchedAt).toISOString(),
      });
    } catch (error: any) {
      res.status(503).json({ success: false, message: error.message, source: 'bigquery-finance' });
    }
  });
  app.get('/api/revenue/sheet-data/:module', async (req, res, next) => {
    const module = String(req.params.module);
    if (!Object.hasOwn(FINANCE_MODULE_TABS, module)) return next();
    try {
      const { rows, fetchedAt } = await load();
      res.json({
        success: true, source: 'bigquery-finance', periods: financePeriods(rows),
        data: buildFinanceRevenueRows(rows, module), updatedAt: new Date(fetchedAt).toISOString(),
      });
    } catch (error: any) {
      res.status(503).json({ success: false, message: error.message, source: 'bigquery-finance' });
    }
  });
}
