import type { FinanceSiteLine } from '../src/services/bigQueryService';
import type { VerticalRevenueData } from '../src/utils/financeLedgerClient';

export const FINANCE_SOURCE_MESSAGE = 'This data now comes from the finance ledger in BigQuery';
export const FINANCE_MODULE_TABS: Record<string, string> = {
  vb_pnl: 'vb', venue_ops: 'venue_rev', bops: 'bops_rev',
};
export const COST_SECTION_MAP: Record<string, string> = {
  'Venue Operations': 'venue_ops', 'GameDay': 'gameday', 'Merchandising': 'merchandising',
  'Sponsorship': 'sponsorship', 'Team Operations': 'team_ops', 'Marketing': 'marketing',
  'Office': 'office', 'Utilities and Maintenance': 'utilities', 'Financial': 'financial',
  'Contingencies': 'contingencies', 'Professional Services': 'professional_services',
};
const COLORS = ['#ef4444', '#f97316', '#f59e0b', '#84cc16', '#10b981', '#14b8a6', '#06b6d4', '#3b82f6', '#6366f1', '#8b5cf6', '#a855f7', '#d946ef'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const money = (value: number) => value.toLocaleString('it-IT', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const cents = (value: number) => Math.round(value * 100);

/** P&L-only revenue: sum published line/month amounts, keeping cent precision and credits. */
export function buildVerticalRevenueData(rows: readonly FinanceSiteLine[]): VerticalRevenueData {
  const sections: Record<string, keyof VerticalRevenueData> = {
    GameDay: 'gameday', Sponsorship: 'sponsorship', Merchandising: 'merchandising', EBP: 'ebp',
  };
  const totals: VerticalRevenueData = { gameday: 0, sponsorship: 0, merchandising: 0, ebp: 0 };
  let found = false;
  for (const row of rows) {
    if (row.site_tab !== 'vertical_rev') continue;
    const key = Object.hasOwn(sections, row.site_section) ? sections[row.site_section] : undefined;
    if (!key || !Number.isFinite(row.amount)) throw new Error('Invalid vertical revenue section or amount in finance ledger.');
    totals[key] += cents(row.amount);
    found = true;
  }
  if (!found) throw new Error('No vertical revenue data is published in the finance ledger.');
  return {
    gameday: totals.gameday / 100, sponsorship: totals.sponsorship / 100,
    merchandising: totals.merchandising / 100, ebp: totals.ebp / 100,
  };
}

/** July-first dense calendar through the last published period, with no invented future months. */
export function financePeriods(rows: readonly FinanceSiteLine[]): string[] {
  if (!rows.length) return [];
  const dates = rows.map(row => row.period).sort();
  const firstYear = Number(dates[0].slice(0, 4));
  const firstMonth = Number(dates[0].slice(5, 7));
  const start = new Date(Date.UTC(firstMonth < 7 ? firstYear - 1 : firstYear, 6, 1));
  const end = dates[dates.length - 1];
  const periods: string[] = [];
  while (start.toISOString().slice(0, 10) <= end) {
    periods.push(start.toISOString().slice(0, 10));
    start.setUTCMonth(start.getUTCMonth() + 1);
  }
  return periods;
}

function groupedLines(rows: readonly FinanceSiteLine[], tab: string, periods: string[]) {
  const sections = new Map<string, Map<string, number[]>>();
  const monthIndices = new Map(periods.map((period, index) => [period, index]));
  for (const row of rows.filter(row => row.site_tab === tab)) {
    const index = monthIndices.get(row.period);
    if (index === undefined) throw new Error(`Unmapped finance period: ${row.period}`);
    if (!sections.has(row.site_section)) sections.set(row.site_section, new Map());
    const lines = sections.get(row.site_section)!;
    if (!lines.has(row.site_line)) lines.set(row.site_line, periods.map(() => 0));
    lines.get(row.site_line)![index] += cents(row.amount);
  }
  return sections;
}

export function buildFinanceCostData(rows: readonly FinanceSiteLine[]) {
  const periods = financePeriods(rows);
  const result: Record<string, { name: string; values: number[]; total: number; color: string }[]> =
    Object.fromEntries(Object.values(COST_SECTION_MAP).map(key => [key, []]));
  for (const [section, lines] of groupedLines(rows, 'sga', periods)) {
    const key = COST_SECTION_MAP[section];
    if (!key) throw new Error(`Unknown finance cost section: ${section}`);
    for (const [name, values] of lines) {
      if (values.every(value => value === 0)) continue;
      result[key].push({
        name, values: values.map(value => value / 100),
        total: values.reduce((sum, value) => sum + value, 0) / 100,
        color: COLORS[result[key].length % COLORS.length],
      });
    }
  }
  return result;
}

const VB_SECTIONS = [
  'Revenue / Sponsorship', 'Revenue / BOPS', 'Revenue / Gameday', 'Revenue / EBP',
  'Cost of Sales / BOPS', 'Cost of Sales / EBP',
  'SG&A / Team Operations', 'SG&A / Labor', 'SG&A / Marketing', 'SG&A / Office',
  'SG&A / Utilities', 'SG&A / Maintenance', 'SG&A / Professional Services', 'SG&A / Financial',
];

export function buildFinanceRevenueRows(rows: readonly FinanceSiteLine[], module: string): string[][] {
  const tab = FINANCE_MODULE_TABS[module];
  if (!tab) throw new Error(`Not a finance ledger module: ${module}`);
  const periods = financePeriods(rows);
  if (!periods.length) return [];
  const headers = periods.map(period => `${MONTHS[Number(period.slice(5, 7)) - 1]} ${period.slice(2, 4)}`);
  const sections = groupedLines(rows, tab, periods);
  if (module !== 'vb_pnl') {
    const expectedSection = module === 'venue_ops' ? 'Venue Operations' : 'BOps';
    const result = [['', 'Total', ...headers]];
    for (const [section, lines] of sections) {
      if (section !== expectedSection) throw new Error(`Unknown finance ${module} section: ${section}`);
      for (const [name, values] of lines) {
        if (values.every(value => value === 0)) continue;
        result.push([name, money(values.reduce((sum, value) => sum + value, 0) / 100), ...values.map(value => money(value / 100))]);
      }
    }
    return result;
  }
  const result = [['', ...headers, 'YTD']];
  for (const section of sections.keys()) {
    if (!VB_SECTIONS.includes(section)) throw new Error(`Unknown finance VB section: ${section}`);
  }
  let currentBlock = '';
  let blockTotals = periods.map(() => 0);
  const totalRow = (label: string, values: number[]) => [label, ...values.map(value => money(value / 100)), money(values.reduce((sum, value) => sum + value, 0) / 100)];
  for (const section of VB_SECTIONS) {
    const lines = sections.get(section);
    if (!lines) continue;
    const [block, category] = section.split(' / ');
    if (block !== currentBlock) {
      if (currentBlock) result.push(totalRow(`Total ${currentBlock}`, blockTotals));
      currentBlock = block;
      blockTotals = periods.map(() => 0);
      result.push([block, ...periods.map(() => ''), '']);
    }
    // Blank category headers avoid counting category totals as additional detail lines.
    result.push([category, ...periods.map(() => ''), '']);
    const sectionTotals = periods.map(() => 0);
    for (const [name, values] of lines) {
      if (values.every(value => value === 0)) continue;
      result.push(totalRow(name, values));
      values.forEach((value, index) => { sectionTotals[index] += value; blockTotals[index] += value; });
    }
    result.push(totalRow(`Total ${category}`, sectionTotals));
  }
  if (currentBlock) result.push(totalRow(`Total ${currentBlock}`, blockTotals));
  return result;
}

export function createFinanceLedgerCache(
  fetchRows: () => Promise<FinanceSiteLine[]>,
  ttl = 10 * 60 * 1000,
  now = () => Date.now(),
) {
  let cached: { rows: FinanceSiteLine[]; fetchedAt: number } | null = null;
  let pending: Promise<{ rows: FinanceSiteLine[]; fetchedAt: number }> | null = null;
  // Bumped by clear(): a read that started before a ledger write can't repopulate the cache.
  let generation = 0;
  const load = async () => {
    if (cached && now() - cached.fetchedAt < ttl) return cached;
    if (!pending) {
      const started = generation;
      const p = fetchRows().then(rows => {
        const value = { rows, fetchedAt: now() };
        if (started === generation) cached = value;
        return value;
      }).finally(() => { if (pending === p) pending = null; });
      pending = p;
    }
    // An expired snapshot is never returned after a failed refresh.
    return pending;
  };
  /** Drop the cached ledger (after a Bookkeeping decision changed it). */
  load.clear = () => { generation += 1; cached = null; pending = null; };
  return load;
}
