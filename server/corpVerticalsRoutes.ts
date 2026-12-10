import type express from 'express';
import { fetchCorpScreenMonthly, fetchCorpPhaseGoals, fetchCorpArenaMerchandise } from '../src/services/bigQueryService';
import { summariseCorpRows, summarisePhaseGoals, summariseArenaMerchandise, type CorpScreenRow, type CorpPhaseGoalRow } from '../src/utils/corpVerticals';
import { financialCache } from './costFinancialSheets';

type Refresher = { onRefreshed(listener: () => void): unknown };

/**
 * Read-only corporate screen numbers from the management books.
 * 10-minute shared cache, cleared whenever the finance copies are rebuilt
 * (Refresh button or background rebuild) and on `?refresh=1`.
 * Failures are not cached and never fall back to constants.
 */
export function registerCorpVerticalsRoutes(
  app: express.Application,
  refresher?: Refresher,
  fetchRows: () => Promise<CorpScreenRow[]> = fetchCorpScreenMonthly,
  fetchPhases: () => Promise<CorpPhaseGoalRow[]> = fetchCorpPhaseGoals,
  fetchArena: typeof fetchCorpArenaMerchandise = fetchCorpArenaMerchandise,
) {
  const cache = financialCache(fetchRows);
  // Separate cache: a failed phase read is not cached and never hides the goals.
  const phaseCache = financialCache(fetchPhases);
  const arenaCache = financialCache(fetchArena);
  refresher?.onRefreshed(() => { cache.clear(); phaseCache.clear(); arenaCache.clear(); });
  app.get('/api/corp/verticals', async (req, res) => {
    try {
      if (req.query.refresh === '1' || req.query.refresh === 'true') { cache.clear(); phaseCache.clear(); arenaCache.clear(); }
      const [{ data: rows, updatedAt }, phases, arenaRows] = await Promise.all([
        cache.load(),
        phaseCache.load().then(({ data }) => summarisePhaseGoals(data)).catch((error: any) => {
          console.error('[corp] phase goals unavailable:', error?.code || error?.name || 'error');
          return null;
        }),
        arenaCache.load().then(({ data }) => data).catch((error: any) => {
          console.error('[corp] arena merchandise unavailable:', error?.code || error?.name || 'error');
          return null;
        }),
      ]);
      const summary = summariseCorpRows(rows);
      // Same cut-off as the verticals: only the books' closed months count to date.
      const arenaMerchandise = arenaRows ? summariseArenaMerchandise(arenaRows, summary.closedPeriods) : null;
      res.setHeader('Cache-Control', 'no-store');
      res.json({ success: true, source: 'bigquery-finance', rows, phases, arenaMerchandise, ...summary, updatedAt });
    } catch (error: any) {
      console.error('[corp] /api/corp/verticals failed:', error?.code || error?.name || 'error');
      res.status(503).json({ success: false, message: 'The management books could not be read.' });
    }
  });
  return cache;
}
