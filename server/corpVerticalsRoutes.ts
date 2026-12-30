import { loadFinanceLedger } from './financeLedgerStore';
import { readOtherMerch } from './merchBooks';
import { merchByPeriod } from '../src/utils/merchBooks';
import { authenticateUser } from './adminRoutes';
import { hasMerchandisingAccess } from './xshopRoutes';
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
  fetchOther: typeof readOtherMerch = readOtherMerch,
  session = authenticateUser,
) {
  const cache = financialCache(fetchRows);
  // Separate cache: a failed phase read is not cached and never hides the goals.
  const phaseCache = financialCache(fetchPhases);
  const arenaCache = financialCache(fetchArena);
  // Key the optional read by the exact cut-off, including when a new month closes.
  const otherFor = (periods: string[]) => financialCache(() => fetchOther(periods));
  let other: { key: string; cache: ReturnType<typeof otherFor> } | undefined;
  const clear = () => { cache.clear(); phaseCache.clear(); arenaCache.clear(); other = undefined; };
  refresher?.onRefreshed(clear);
  app.get('/api/corp/verticals', async (req, res) => {
    try {
      if (req.query.refresh === '1' || req.query.refresh === 'true') {
        clear();
        // Refresh the linked revenue breakdowns as well as the targets.
        if (session(req)?.email) loadFinanceLedger.clear();
      }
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
      const periods = summary.closedPeriods;
      const key = periods.join(',');
      if (other?.key !== key) other = {key, cache: otherFor(periods)};
      const lines = await other.cache.load().then(r => r.data.filter(line => periods.includes(line.period))).catch(() => {
        console.warn('[corp] Other merchandising revenue unavailable');
        return null;
      });
      const arenaMerchandiseByMonth = arenaRows && Object.fromEntries(arenaRows.filter(r => periods.includes(r.period)).map(r => [r.period, r.earned_revenue]));
      const otherMerchandiseByMonth = lines && merchByPeriod(periods, lines);
      // Public corporate cards only get totals, never ledger descriptions.
      const user = session(req);
      const otherMerchandise = user && hasMerchandisingAccess(user) ? lines : undefined;
      res.setHeader('Cache-Control', 'private, no-store');
      res.json({ success: true, source: 'bigquery-finance', rows, phases, arenaMerchandise, arenaMerchandiseByMonth, otherMerchandiseByMonth, otherMerchandise, ...summary, updatedAt });
    } catch (error: any) {
      console.error('[corp] /api/corp/verticals failed:', error?.code || error?.name || 'error');
      res.status(503).json({ success: false, message: 'The management books could not be read.' });
    }
  });
  return cache;
}
