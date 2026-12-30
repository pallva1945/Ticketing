import React, { useState, useEffect, useMemo } from 'react';
import { useCorpVerticals } from '../hooks/useCorpVerticals';
import { closedCutoffFrom, corpVertical, formatCutoffMonth } from '../utils/corpVerticals';
import { VenueActivity } from './VenueActivity';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';

const MODULE_KEY = 'venue_ops';
const SHEET_CONTROLS_ENABLED = false;
const SEASON_MONTHS = ['Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec', 'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun'];
const COLORS_POOL = ['#3b82f6', '#10b981', '#f59e0b', '#ef4444', '#a855f7', '#14b8a6', '#f97316', '#ec4899', '#8b5cf6', '#6366f1'];

const formatCurrency = (val: number) => `€${val.toLocaleString('it-IT', { maximumFractionDigits: 0 })}`;
const formatCompact = (val: number) => {
  if (Math.abs(val) >= 10000) return `€${Math.round(val / 1000)}K`;
  if (Math.abs(val) >= 1000) return `€${(val / 1000).toFixed(1)}K`;
  return `€${Math.round(val)}`;
};

const parseEuro = (s: string): number => {
  if (!s || typeof s !== 'string') return 0;
  const cleaned = s.replace(/[€\s]/g, '').replace(/\./g, '').replace(',', '.');
  const n = parseFloat(cleaned);
  return isNaN(n) ? 0 : n;
};

interface MonthlyRevenueItem {
  name: string;
  values: number[];
  color: string;
  note: string;
}

export interface VenueOpsSheetData {
  monthlyRevenue: MonthlyRevenueItem[];
  seasonBudget: number;
}

const EMPTY_MONTHLY_REVENUE: MonthlyRevenueItem[] = [];

// 2026/27 goal comes only from the management books (/api/corp/verticals goal_full_year).

const MONTH_ALIASES: Record<string, number> = {
  'jul': 0, 'july': 0, 'lug': 0, 'luglio': 0,
  'aug': 1, 'august': 1, 'ago': 1, 'agosto': 1,
  'sep': 2, 'sept': 2, 'september': 2, 'set': 2, 'settembre': 2,
  'oct': 3, 'october': 3, 'ott': 3, 'ottobre': 3,
  'nov': 4, 'november': 4, 'novembre': 4,
  'dec': 5, 'december': 5, 'dic': 5, 'dicembre': 5,
  'jan': 6, 'january': 6, 'gen': 6, 'gennaio': 6,
  'feb': 7, 'february': 7, 'febbraio': 7,
  'mar': 8, 'march': 8, 'marzo': 8,
  'apr': 9, 'april': 9, 'aprile': 9,
  'may': 10, 'maggio': 10, 'mag': 10,
  'jun': 11, 'june': 11, 'giu': 11, 'giugno': 11,
};

export function parseVenueOpsSheetData(rows: string[][]): VenueOpsSheetData | null {
  if (!rows || rows.length < 2) return null;

  const header = rows[0].map(h => (h || '').trim());
  const monthIndices: Record<number, number> = {};

  for (let c = 1; c < header.length; c++) {
    const h = header[c].toLowerCase().replace(/[^a-z]/g, '');
    if (MONTH_ALIASES[h] !== undefined) {
      monthIndices[c] = MONTH_ALIASES[h];
    }
  }

  const isMonthly = Object.keys(monthIndices).length >= 1;
  let seasonBudget = 0;

  if (isMonthly) {
    const items: MonthlyRevenueItem[] = [];
    for (let i = 1; i < rows.length; i++) {
      const row = rows[i];
      if (!row || row.length === 0) continue;
      const label = (row[0] || '').trim();
      const lowerLabel = label.toLowerCase();

      if (['season budget', 'seasonbudget', 'budget'].includes(lowerLabel)) {
        seasonBudget = parseEuro(row[1] || '');
        continue;
      }
      if (['', 'category', 'name', 'item', 'total', 'ytd', 'header'].includes(lowerLabel)) continue;

      const values = new Array(12).fill(0);
      let hasValue = false;
      for (const [colStr, monthIdx] of Object.entries(monthIndices)) {
        const col = parseInt(colStr);
        const val = parseEuro(row[col] || '');
        values[monthIdx] = val;
        if (val !== 0) hasValue = true;
      }

      if (hasValue) {
        items.push({
          name: label,
          values,
          color: COLORS_POOL[items.length % COLORS_POOL.length],
          note: '',
        });
      }
    }

    if (items.length === 0) return null;
    return { monthlyRevenue: items, seasonBudget };
  }

  let h1ActualRevenue = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.length === 0) continue;
    const label = (row[0] || '').trim().toLowerCase();
    if (['h1 actual revenue', 'h1 actual', 'actual revenue'].includes(label)) {
      h1ActualRevenue = parseEuro(row[1] || '');
    } else if (['season budget'].includes(label)) {
      seasonBudget = parseEuro(row[1] || '');
    }
  }

  if (h1ActualRevenue > 0) {
    const items: MonthlyRevenueItem[] = [{
      name: 'Venue Revenue',
      values: SEASON_MONTHS.map((_, mi) => mi === 5 ? h1ActualRevenue : 0),
      color: COLORS_POOL[0],
      note: 'Imported from legacy format',
    }];
    return { monthlyRevenue: items, seasonBudget };
  }

  return null;
}

export const VenueOpsDashboard: React.FC = () => {
  const { t, language } = useLanguage();
  const { theme } = useTheme();
  const isDark = theme === 'dark';
  const [sheetData, setSheetData] = useState<VenueOpsSheetData | null>(null);
  const [periods, setPeriods] = useState<string[]>([]);
  const [financeError, setFinanceError] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(`/api/revenue/sheet-data/${MODULE_KEY}`, {signal:controller.signal});
        const res = await response.json();
        if (!res.success || !res.periods?.length) throw Error();
        const parsed = parseVenueOpsSheetData(res.data);
        if (!parsed) throw Error();
        setPeriods(res.periods);
        setSheetData(parsed);
        setFinanceError(false);
      } catch {
        if (!controller.signal.aborted) setFinanceError(true);
      }
    }
    void load();
    const timer = setInterval(load, 600_000);
    return () => { clearInterval(timer); controller.abort(); };
  }, []);
  const monthlyRevenue = sheetData?.monthlyRevenue || EMPTY_MONTHLY_REVENUE;
  const corpVerticals = useCorpVerticals();
  const booksGoal = corpVertical(corpVerticals, 'Venue Operations')?.goal_full_year ?? null;
  // Never fall back to the ledger's budget row or an old constant.
  const goalUnavailable = booksGoal === null;
  const seasonBudget = booksGoal ?? 0;
  const hasLiveData = !!sheetData;

  const monthlyTotals = useMemo(() =>
    SEASON_MONTHS.map((_, mi) => monthlyRevenue.reduce((s, item) => s + item.values[mi], 0)),
    [monthlyRevenue]
  );

  const ytd = monthlyTotals.reduce((s, v) => s + v, 0);
  // Books cut-off: goal to date vs the ledger's own months through the last closed month.
  const booksRow = corpVertical(corpVerticals, 'Venue Operations');
  const cutoff = closedCutoffFrom(corpVerticals);
  const closedActual = cutoff ? cutoff.periods.reduce((sum, period) => sum + (monthlyTotals[(Number(period.slice(5, 7)) + 5) % 12] || 0), 0) : null;
  const goalToDateLine = booksRow && cutoff && closedActual !== null ? (
    <p data-testid="goal-to-date" className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">
      {t('Goal to date')}: {formatCurrency(booksRow.goal_to_date)} · {t('Actual, same months')}: {formatCurrency(closedActual)}
      <span className="text-[10px]"> · {t('through')} {formatCutoffMonth(cutoff.closedThrough)}</span>
    </p>
  ) : null;
  const pctOfBudget = seasonBudget > 0 ? (ytd / seasonBudget) * 100 : 0;

  const lastActiveMonth = periods.length - 1;
  const itemYTDs = useMemo(() =>
    monthlyRevenue.map(item => item.values.reduce((s, v) => s + v, 0)),
    [monthlyRevenue]
  );

  const cardClass = `rounded-xl border shadow-sm p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-100'}`;


  return (
    <div className="space-y-6">
      {goalUnavailable && (
        <div role="alert" className="rounded-xl border border-amber-300 bg-amber-50 p-3 text-sm text-amber-800 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-200">
          {corpVerticals.status === 'loading' ? t('Loading the goal from the management books…') : t('Goal unavailable: the management books could not be read.')}
        </div>
      )}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className={`text-2xl font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>{t('Venue Operations')}</h1>
          <p className={`text-sm mt-1 ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{language==='it'?'Stagione':'Season'} 26/27</p>
        </div>
      </div>
      {financeError && <p role="alert" className="rounded-lg p-3 bg-amber-50 text-amber-900">{language==='it'?'Ricavi non disponibili.':'Revenue unavailable.'} {sheetData && (language==='it'?'Ultimi dati disponibili.':'Showing last available figures.')}</p>}
      {hasLiveData && <>
          <div className="bg-gradient-to-r from-slate-800 to-slate-900 rounded-xl p-6 text-white">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">{t('YTD Revenue')} · {language==='it'?'Contabilità':'Books'}</p>
                <p className="text-3xl font-bold">{formatCurrency(ytd)}</p>
                <p className="text-xs text-gray-400 mt-1">{t('Through')} {SEASON_MONTHS[lastActiveMonth] || '—'} · {lastActiveMonth + 1}/12 {t('months')}</p>
              </div>
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">{t('Season Budget')}</p>
                <p className="text-3xl font-bold text-gray-300">{goalUnavailable ? '—' : formatCurrency(seasonBudget)}</p>
                <div className="w-full bg-gray-700 h-2 rounded-full mt-3 overflow-hidden">
                  <div className="h-full bg-green-500 rounded-full" style={{ width: `${Math.min(pctOfBudget, 100).toFixed(1)}%` }}></div>
                </div>
                <p className="text-[10px] text-gray-300 mt-1">{goalUnavailable?'—':`${pctOfBudget.toFixed(1)}%`} {t('of target')}</p>
                {goalToDateLine}
              </div>
              <div>
                <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider mb-1">{language==='it'?'Media mensile':'Monthly average'}</p>
                <p className="text-3xl font-bold">{formatCurrency(ytd/periods.length)}</p>
              </div>
            </div>
          </div>

          <div className={cardClass}>
            <h3 className={`text-sm font-semibold mb-4 ${isDark ? 'text-white' : 'text-gray-800'}`}>{t('Monthly Revenue Breakdown')} · {language==='it'?'Contabilità':'Books'}</h3>
            <div className="overflow-x-auto -mx-5 px-5">
              <table className="w-full text-xs min-w-[700px]">
                <thead>
                  <tr className={`border-b ${isDark ? 'border-gray-800' : 'border-gray-100'}`}>
                    <th className={`text-left py-2.5 px-2 font-semibold sticky left-0 z-10 ${isDark ? 'bg-gray-900 text-gray-400' : 'bg-white text-gray-500'}`}>{t('Revenue Line')}</th>
                    {SEASON_MONTHS.map((m, i) => (
                      <th key={m} className={`text-right py-2.5 px-1.5 font-semibold whitespace-nowrap ${i > lastActiveMonth ? 'opacity-30' : ''} ${isDark ? 'text-gray-400' : 'text-gray-500'}`}>{m}</th>
                    ))}
                    <th className={`text-right py-2.5 px-2 font-bold ${isDark ? 'text-white' : 'text-gray-900'}`}>YTD</th>
                  </tr>
                </thead>
                <tbody>
                  {monthlyRevenue.map((item, ri) => (
                    <tr key={ri} className={`border-b ${isDark ? 'border-gray-800/50' : 'border-gray-50'}`}>
                      <td className={`py-2.5 px-2 sticky left-0 z-10 ${isDark ? 'bg-gray-900' : 'bg-white'}`}>
                        <div className="flex items-center gap-2">
                          <div className="w-2.5 h-2.5 rounded-full flex-shrink-0" style={{ backgroundColor: item.color }} />
                          <span className={`font-medium ${isDark ? 'text-gray-200' : 'text-gray-700'}`}>{item.name}</span>
                        </div>
                      </td>
                      {item.values.map((v, mi) => (
                        <td key={mi} className={`text-right py-2.5 px-1.5 tabular-nums ${mi > lastActiveMonth ? 'opacity-30' : ''} ${v !== 0 ? (isDark ? 'text-gray-200 font-medium' : 'text-gray-800 font-medium') : (isDark ? 'text-gray-700' : 'text-gray-300')}`}>
                          {v !== 0 ? formatCompact(v) : '—'}
                        </td>
                      ))}
                      <td className={`text-right py-2.5 px-2 font-bold tabular-nums ${isDark ? 'text-white' : 'text-gray-900'}`}>{formatCurrency(itemYTDs[ri])}</td>
                    </tr>
                  ))}
                  <tr className={`border-t-2 ${isDark ? 'border-gray-700' : 'border-gray-200'}`}>
                    <td className={`py-2.5 px-2 font-bold sticky left-0 z-10 ${isDark ? 'bg-gray-900 text-white' : 'bg-white text-gray-900'}`}>{t('Total')}</td>
                    {monthlyTotals.map((v, mi) => (
                      <td key={mi} className={`text-right py-2.5 px-1.5 font-bold tabular-nums ${mi > lastActiveMonth ? 'opacity-30' : ''} ${isDark ? 'text-white' : 'text-gray-900'}`}>
                        {v !== 0 ? formatCompact(v) : '—'}
                      </td>
                    ))}
                    <td className="text-right py-2.5 px-2 font-bold tabular-nums text-emerald-600">{formatCurrency(ytd)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

      </>}
      <VenueActivity cardClass={cardClass} isDark={isDark}/>
    </div>
  );
};
