import { getUncachableGoogleSheetClient } from './googleSheets';
import { getSetting } from './db';
import { normalizeBopsSheetConfig, parseBopsCostSheet } from '../src/utils/bopsCostSheet';
import { accrual, scaleBopsSeason, scaleLabor } from '../src/utils/costFinancials';
import { aggregateLaborRows } from './laborFinancials';
import { loadFinanceLedger } from './financeLedgerStore';
import { financePeriods } from './financeLedger';

export function financialCache<T>(read: () => Promise<T>, now = () => Date.now(), ttl = 600000) {
  type Cached = { data: T; updatedAt: string; time: number };
  let cached: Cached | null = null;
  let pending: Promise<Cached> | null = null;
  let generation = 0;
  return {
    clear() { cached = null; pending = null; generation++; },
    async load() {
      if (cached && now() - cached.time < ttl) return cached;
      if (!pending) {
        const started = generation;
        const request = read().then(data => {
          const result = { data, updatedAt: new Date(now()).toISOString(), time: now() };
          if (started === generation) cached = result;
          return result;
        }).finally(() => { if (pending === request) pending = null; });
        pending = request;
      }
      return pending;
    },
  };
}

const readRows = async (sheetId: string, sheetName: string) => {
  const sheets = await getUncachableGoogleSheetClient();
  const response = await sheets.spreadsheets.values.get({
    spreadsheetId: sheetId, range: `'${sheetName.replace(/'/g, "''")}'`,
    valueRenderOption: 'UNFORMATTED_VALUE',
  });
  return response.data.values || [];
};

export function createCostFinancialReaders(deps = { getSetting, readRows, loadFinanceLedger }, now = () => Date.now()) {
  const bops = financialCache(async () => {
    const saved = await deps.getSetting('bops_cost_sheet_config');
    if (!saved) throw new Error('The BOps Financial sheet is not configured.');
    const config = JSON.parse(saved);
    const normalized = normalizeBopsSheetConfig(config.sheetId, config.sheetName);
    const data = parseBopsCostSheet(await deps.readRows(normalized.sheetId, normalized.sheetName));
    if (!data.some(row => row.season === '26/27')) throw new Error('BOps Financial sheet has no complete 26/27 season.');
    return data;
  }, now);
  const labor = financialCache(async () => {
    // Cache ONLY the returned department aggregates, never the Google response/raw rows.
    return aggregateLaborRows(await deps.readRows('1dXr9X9Sj_2qHK-Iu7VnPLGGyy-Wi-TzxGB16Rrmse2I', 'Labor 26-27'));
  }, now);
  async function published() {
    const { rows } = await deps.loadFinanceLedger();
    const periods = financePeriods(rows);
    const cutoff = periods.at(-1);
    if (!cutoff) throw new Error('No published finance cut-off is available.');
    return { periods, cutoff };
  }
  return {
    clearBops: () => bops.clear(),
    async bops() {
      const [cached, publication] = await Promise.all([bops.load(), published()]);
      const annualData = cached.data;
      return {
        success: true, source: 'bops-financial-sheet', annualData,
        data: annualData.map(row => scaleBopsSeason(row, accrual(publication.cutoff, 'bops', row.season).factor)),
        ...publication, ...accrual(publication.cutoff, 'bops'), updatedAt: cached.updatedAt,
      };
    },
    async labor() {
      const [cached, publication] = await Promise.all([labor.load(), published()]);
      const info = accrual(publication.cutoff, 'labor');
      return {
        success: true, source: 'labor-financials-sheet', annual: cached.data,
        data: scaleLabor(cached.data, info.factor), ...publication, ...info, updatedAt: cached.updatedAt,
      };
    },
  };
}
export const costFinancialReaders = createCostFinancialReaders();
