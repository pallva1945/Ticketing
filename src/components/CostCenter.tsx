import React, { useState, useEffect } from 'react';
import { Calendar, Flag, Activity, Landmark, ShoppingBag, Users, GraduationCap, Construction, Sun, Moon, PieChart, TrendingUp, Briefcase, Building2, HardHat, Check, Loader2, Settings, X, FileSpreadsheet, FileText } from 'lucide-react';
import { ResponsiveContainer, PieChart as RePieChart, Pie, Cell, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid, Legend } from 'recharts';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { PV_LOGO_URL } from '../constants';
import { BOpsCostDashboard } from './BOpsCostDashboard';
import { GameDayCostDashboard } from './GameDayCostDashboard';
import { SponsorshipCostDashboard } from './SponsorshipCostDashboard';
import { VenueOpsCostDashboard } from './VenueOpsCostDashboard';
import { MerchandisingCostDashboard } from './MerchandisingCostDashboard';
import { LaborCostDashboard } from './LaborCostDashboard';
import { SGACombinedDashboard } from './SGACombinedDashboard';
import { parseVbPnlSheetData, VbPnlData } from './VareseBasketballDashboard';
import { readFinanceLedger, financePeriodLabel } from '../utils/financeLedgerClient';
import { formatEuro } from '../utils/currency';
import MonthlyBoardReportDialog from './MonthlyBoardReportDialog';
import { costCenterTotals, costLineSubtitle, GENERAL_ADMIN_GROUPS, type BopsFinancials, type LaborFinancials } from '../utils/costFinancials';

const SHEET_CONTROLS_ENABLED = false; // These costs now come exclusively from the finance ledger.

export interface CostLine {
  name: string;
  values: number[];
  total: number;
  color: string;
}

export type CostData = Record<string, CostLine[]>;

type CostModule = 'overview' | 'gameday' | 'sponsorship' | 'bops' | 'venue_ops' | 'merchandising' | 'ebp' | 'varese_basketball' | 'sga_labor' | 'sga_other' | 'vb_sga';

const formatCurrency = (value: number) => formatEuro(value);

interface CostCenterProps {
  onBackToLanding: () => void;
  onHome?: () => void;
}

function sectionTotal(lines?: CostLine[]): number {
  if (!lines) return 0;
  return lines.reduce((s, l) => s + l.total, 0);
}

const MONTH_SHORT: Record<number, string> = { 0: 'Jul', 1: 'Aug', 2: 'Sep', 3: 'Oct', 4: 'Nov', 5: 'Dec', 6: 'Jan', 7: 'Feb', 8: 'Mar', 9: 'Apr', 10: 'May', 11: 'Jun' };

function periodLabel(monthCount: number): string {
  if (monthCount <= 6) return 'Jul–Dec 2025';
  const endMonth = MONTH_SHORT[monthCount - 1] || 'Jun';
  return `Jul 2025–${endMonth} 2026`;
}

export const CostCenter: React.FC<CostCenterProps> = ({ onBackToLanding, onHome }) => {
  const { theme, toggleTheme } = useTheme();
  const { language, toggleLanguage, t } = useLanguage();
  const { isAdmin } = useAuth();
  const isDark = theme === 'dark';
  const [activeModule, setActiveModule] = useState<CostModule>('overview');
  const [costData, setCostData] = useState<CostData | null>(null);
  const [isSyncing, setIsSyncing] = useState(false);
  const [syncSuccess, setSyncSuccess] = useState(false);
  const [showSheetConfig, setShowSheetConfig] = useState(false);
  const [showMonthlyReport, setShowMonthlyReport] = useState(false);
  const [sheetId, setSheetId] = useState('');
  const [sheetName, setSheetName] = useState('SG&A (No Labor)');
  const [sheetConfigured, setSheetConfigured] = useState(false);
  const [vbPnl, setVbPnl] = useState<VbPnlData | null>(null);
  const [financeError, setFinanceError] = useState('');
  const [financeLoading, setFinanceLoading] = useState(true);
  const [financeMonths, setFinanceMonths] = useState<string[]>([]);
  const [bopsFinancials, setBopsFinancials] = useState<BopsFinancials | null>(null);
  const [laborFinancials, setLaborFinancials] = useState<LaborFinancials | null>(null);

  useEffect(() => {
    Promise.all([
      readFinanceLedger('/api/costs/data'),
      readFinanceLedger('/api/revenue/sheet-data/vb_pnl'),
      readFinanceLedger('/api/costs/bops/data'),
      readFinanceLedger('/api/costs/labor/data'),
    ]).then(([costs, vb, bops, labor]) => {
      setBopsFinancials(bops);
      setLaborFinancials(labor);
      setCostData(costs.data);
      setFinanceMonths(costs.periods || []);
      setVbPnl(parseVbPnlSheetData(vb.data));
    }).catch(error => {
      setCostData(null);
      setVbPnl(null);
      setFinanceError(error.message);
    }).finally(() => setFinanceLoading(false));
  }, []);

  const handleSyncSheet = async () => {
    setIsSyncing(true);
    setSyncSuccess(false);
    try {
      const res = await fetch('/api/costs/sync-sheet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({}),
      });
      const result = await res.json();
      if (result.success) {
        setCostData(result.data);
        setSyncSuccess(true);
        setTimeout(() => setSyncSuccess(false), 3000);
      } else {
        alert(result.message || 'Sync failed');
      }
    } catch (err) {
      console.error('Sheet sync failed:', err);
    } finally {
      setIsSyncing(false);
    }
  };

  const handleSaveSheetConfig = async () => {
    if (!sheetId.trim()) return;
    try {
      const res = await fetch('/api/costs/sheet-config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: sheetId.trim(), sheetName: sheetName.trim() }),
      });
      const result = await res.json();
      if (result.success) {
        setSheetConfigured(true);
        setShowSheetConfig(false);
      }
    } catch (err) {
      console.error('Config save failed:', err);
    }
  };

  if (financeLoading) return <div className="p-8 text-gray-500">Loading finance ledger…</div>;
  if (financeError) return <div role="alert" className="p-8 text-red-600">Cost financials unavailable: {financeError}</div>;
  if (!costData || !bopsFinancials || !laborFinancials) return <div className="p-8">No cost financials available.</div>;
  const hasDynamic = !!costData;
  const dynGameday = sectionTotal(costData.gameday);
  const dynMerch = sectionTotal(costData.merchandising);
  const dynVenueOps = sectionTotal(costData.venue_ops);
  const dynSponsorship = sectionTotal(costData.sponsorship);
  const currentBops = bopsFinancials.data.find(row => row.season === '26/27');
  const annualBops = bopsFinancials.annualData.find(row => row.season === '26/27');
  if (!currentBops || !annualBops) return <div role="alert" className="p-8">BOps Financial sheet has no 26/27 data.</div>;
  const bopsProrated = currentBops.totalBops;

  const dataMonthCount = hasDynamic ? (Object.values(costData).find(v => v?.[0]))?.[0]?.values.length || 6 : 6;
  const period = financePeriodLabel(financeMonths);

  const totals = costCenterTotals(costData, bopsProrated, laborFinancials.data.totals.total);
  const laborProrated = totals.labor;
  const sgaOtherTotal = totals.generalAdministrative;
  const sgaTotal = totals.sga;
  const generalGroups = GENERAL_ADMIN_GROUPS.map(([key, name]) => ({ name, total: sectionTotal(costData[key]) })).filter(row => row.total !== 0);

  const COS_MODULES: { id: CostModule; label: string; icon: any }[] = [
    { id: 'bops', label: t('BOps'), icon: Activity },
    { id: 'gameday', label: t('GameDay'), icon: Calendar },
    { id: 'sponsorship', label: t('Sponsorship'), icon: Flag },
    { id: 'venue_ops', label: t('Venue Ops'), icon: Landmark },
    { id: 'merchandising', label: t('Merchandising'), icon: ShoppingBag },
    { id: 'ebp', label: t('EBP'), icon: Users },
    { id: 'varese_basketball', label: t('Varese Basketball'), icon: GraduationCap },
  ];

  const SGA_MODULES: { id: CostModule; label: string; icon: any }[] = [
    { id: 'sga_labor', label: t('Labor'), icon: HardHat },
    { id: 'sga_other', label: t('General & Administrative'), icon: Building2 },
    { id: 'vb_sga', label: t('Varese Basketball'), icon: GraduationCap },
  ];

  const MODULES: { id: CostModule; label: string; icon: any }[] = [
    { id: 'overview', label: t('Executive Overview'), icon: PieChart },
    ...COS_MODULES,
    ...SGA_MODULES,
  ];

  const activeModuleInfo = MODULES.find(m => m.id === activeModule);
  const ActiveIcon = activeModuleInfo?.icon || Construction;

  return (
    <div className={`min-h-screen ${isDark ? 'dark bg-gray-950 text-white' : 'bg-gray-50 text-gray-900'}`}>
      {showMonthlyReport && <MonthlyBoardReportDialog onClose={() => setShowMonthlyReport(false)} />}
      <div className="fixed top-0 left-0 w-full bg-white dark:bg-gray-900 border-b border-gray-200 dark:border-gray-800 z-50 px-4 shadow-sm">
        <div className="flex items-center justify-between py-1.5">
          <div className="flex items-center gap-3 min-w-0">
            <button onClick={onBackToLanding} className="w-8 h-8 flex-shrink-0 hover:opacity-70 transition-opacity" title={t('Back to Financial Center')}>
              <img src={PV_LOGO_URL} alt="PV" className="w-full h-full object-contain" />
            </button>

            <div className="h-10 w-px bg-gray-200 dark:bg-gray-700 hidden md:block flex-shrink-0"></div>
            <div className="hidden md:flex items-center gap-2 min-w-0">
                <button
                  onClick={() => setActiveModule('overview')}
                  className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                    activeModule === 'overview'
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-gray-900 shadow-md'
                      : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                  }`}
                >
                  <PieChart size={16} className={activeModule === 'overview' ? 'text-white dark:text-gray-900' : 'text-gray-400'} />
                  {t('Executive Overview')}
                </button>
                <div className={`self-stretch w-px ${isDark ? 'bg-gray-700' : 'bg-gray-200'}`}></div>
                <div className="flex flex-col gap-1 overflow-x-auto min-w-0">
                  <div className="flex items-center gap-1">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-red-500 px-0.5 w-8 flex-shrink-0">COS</span>
                    {COS_MODULES.map((module) => (
                      <button
                        key={module.id}
                        onClick={() => setActiveModule(module.id)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                          activeModule === module.id
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-gray-900 shadow-md'
                            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                        }`}
                      >
                        <module.icon size={16} className={activeModule === module.id ? 'text-white dark:text-gray-900' : 'text-gray-400'} />
                        {module.label}
                      </button>
                    ))}
                  </div>
                  <div className="flex items-center gap-1">
                    <span className="text-[9px] font-bold uppercase tracking-wider text-orange-500 px-0.5 w-8 flex-shrink-0">SG&A</span>
                    {SGA_MODULES.map((module) => (
                      <button
                        key={module.id}
                        onClick={() => setActiveModule(module.id)}
                        className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-all whitespace-nowrap ${
                          activeModule === module.id
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-gray-900 shadow-md'
                            : 'text-gray-600 dark:text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800'
                        }`}
                      >
                        <module.icon size={16} className={activeModule === module.id ? 'text-white dark:text-gray-900' : 'text-gray-400'} />
                        {module.label}
                      </button>
                    ))}
                  </div>
                </div>
            </div>
          </div>

          <div className="hidden md:flex items-center gap-2 flex-shrink-0">
            <button
              onClick={toggleLanguage}
              className="flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-bold transition-all border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-900"
            >
              <span className="text-sm">{language === 'en' ? '\u{1F1EE}\u{1F1F9}' : '\u{1F1EC}\u{1F1E7}'}</span>
              <span className="text-[9px] text-gray-500 dark:text-gray-400 uppercase">{language === 'en' ? 'IT' : 'EN'}</span>
            </button>
            <button
              onClick={toggleTheme}
              className="p-1.5 rounded-lg transition-all border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-900"
            >
              {isDark ? <Sun size={14} className="text-yellow-400" /> : <Moon size={14} className="text-gray-500" />}
            </button>
            {onHome && (
              <button
                onClick={onHome}
                className="p-1.5 rounded-lg transition-all border border-gray-200 dark:border-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 bg-white dark:bg-gray-900"
                title={t('Back to Home')}
              >
                <svg xmlns="http://www.w3.org/2000/svg" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-gray-500 dark:text-gray-400"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>
              </button>
            )}
          </div>
        </div>
      </div>

      <main className="max-w-7xl mx-auto px-4 py-8 pt-28">
        {activeModule === 'overview' ? (
          <div className="space-y-8">
            <div className="flex items-center justify-between">
              <div>
                <h1 className="text-2xl font-bold text-gray-800 dark:text-white flex items-center gap-3">
                  <PieChart size={28} className="text-red-600" />
                  {t('Cost Center')} — {t('Executive Overview')}
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('Season')} 2026/27</p>
              </div>
              <div className="flex items-center gap-2">
                <button onClick={() => setShowMonthlyReport(true)}
                  className="flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-semibold bg-red-600 text-white hover:bg-red-700 transition-all">
                  <FileText size={14} /> {t('Monthly board report')}
                </button>
                {SHEET_CONTROLS_ENABLED && isAdmin && (
                  <button
                    onClick={sheetConfigured ? handleSyncSheet : () => setShowSheetConfig(true)}
                    disabled={isSyncing}
                    className={`flex items-center gap-2 px-3 py-2 rounded-lg text-xs font-medium transition-all border ${
                      syncSuccess
                        ? 'border-emerald-300 dark:border-emerald-700 bg-emerald-50 dark:bg-emerald-900/20 text-emerald-600'
                        : isDark
                          ? 'border-gray-700 bg-gray-800 hover:bg-gray-700 text-gray-300'
                          : 'border-gray-200 bg-white hover:bg-gray-50 text-gray-600'
                    }`}
                    title={sheetConfigured ? t('Sync from Google Sheets') : t('Connect Google Sheet')}
                  >
                    {isSyncing ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : syncSuccess ? (
                      <Check size={14} />
                    ) : (
                      <FileSpreadsheet size={14} className="text-green-600" />
                    )}
                    {isSyncing ? t('Syncing...') : syncSuccess ? t('Synced') : sheetConfigured ? t('Sync Sheet') : t('Connect Sheet')}
                  </button>
                )}
                {SHEET_CONTROLS_ENABLED && isAdmin && sheetConfigured && (
                  <button
                    onClick={() => setShowSheetConfig(true)}
                    className={`p-2 rounded-lg transition-all border ${isDark ? 'border-gray-700 bg-gray-800 hover:bg-gray-700 text-gray-400' : 'border-gray-200 bg-white hover:bg-gray-50 text-gray-400'}`}
                    title={t('Sheet settings')}
                  >
                    <Settings size={14} />
                  </button>
                )}
                {hasDynamic && (
                  <span className="text-[9px] px-1.5 py-0.5 rounded border bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400">
                    {t('Live Data')}
                  </span>
                )}
              </div>
            </div>

            <div>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 bg-red-100 dark:bg-red-900/20 rounded-lg flex items-center justify-center">
                  <Briefcase size={16} className="text-red-600" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-800 dark:text-white">{t('Cost of Sales')}</h2>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500">{t('Direct costs tied to revenue verticals')}</p>
                </div>
                <div className="ml-auto text-right">
                  <div className="text-lg font-bold text-red-600">{formatCurrency(totals.costOfSales)}</div>
                  <div className="text-[10px] text-gray-400">{period} · {t('BOps prorated')}</div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
                {(() => {
                  const COST_CARDS: { id: CostModule; amount: number; detail: string; badge: string; badgeStyle: string }[] = [
                    { id: 'bops', amount: bopsProrated, detail: annualBops.totalBops ? `${t('Players')}: ${(annualBops.players.total / annualBops.totalBops * 100).toFixed(1)}% · ${t('Coaches')}: ${(annualBops.coaches.total / annualBops.totalBops * 100).toFixed(1)}%` : t('No costs recorded YTD'), badge: 'BOps Financial sheet', badgeStyle: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400' },
                    { id: 'gameday', amount: dynGameday, detail: costLineSubtitle(costData.gameday, t), badge: 'Ledger', badgeStyle: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400' },
                    { id: 'merchandising', amount: dynMerch, detail: costLineSubtitle(costData.merchandising, t, 1), badge: 'Ledger', badgeStyle: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400' },
                    { id: 'venue_ops', amount: dynVenueOps, detail: costLineSubtitle(costData.venue_ops, t, 1), badge: 'Ledger', badgeStyle: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400' },
                    { id: 'sponsorship', amount: dynSponsorship, detail: costLineSubtitle(costData.sponsorship, t, 2), badge: 'Ledger', badgeStyle: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400' },
                    { id: 'ebp', amount: 0, detail: t('No costs recorded YTD'), badge: t('Zero Activity'), badgeStyle: 'bg-gray-50 dark:bg-gray-800 border-gray-200 dark:border-gray-700 text-gray-500 dark:text-gray-400' },
                    { id: 'varese_basketball', amount: vbPnl ? Math.round(vbPnl.cosSections.reduce((s, sec) => s + sec.total, 0)) : 0, detail: costLineSubtitle(vbPnl?.cosSections.map(row => ({ name: row.label, total: row.total })), t, 2), badge: 'Ledger', badgeStyle: 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400' },
                  ];
                  const sorted = [...COST_CARDS].sort((a, b) => b.amount - a.amount);
                  const totalCOS = COST_CARDS.filter(c => c.amount >= 0).reduce((s, c) => s + c.amount, 0);
                  return sorted.map(card => {
                    const module = MODULES.find(m => m.id === card.id)!;
                    const Icon = module.icon;
                    const pctOfCOS = totalCOS > 0 && card.amount > 0 ? ((card.amount / totalCOS) * 100).toFixed(1) : null;
                    return (
                      <button
                        key={card.id}
                        onClick={() => setActiveModule(card.id)}
                        className={`text-left p-6 rounded-xl border transition-all hover:shadow-lg cursor-pointer ${
                          isDark ? 'bg-gray-900 border-gray-800 hover:border-gray-700' : 'bg-white border-gray-200 hover:border-gray-300'
                        }`}
                      >
                        <div className="flex items-center gap-3 mb-3">
                          <div className="w-10 h-10 bg-red-100 dark:bg-red-900/20 rounded-lg flex items-center justify-center">
                            <Icon size={20} className="text-red-600" />
                          </div>
                          <h3 className="font-semibold text-gray-800 dark:text-white">{module.label}</h3>
                        </div>
                        {card.amount >= 0 ? (
                          <div className="mt-2 space-y-2">
                            <div className="flex items-baseline gap-2">
                              <div className="text-xl font-bold text-gray-900 dark:text-white">{formatCurrency(card.amount)}</div>
                              {pctOfCOS && <span className="text-xs font-semibold text-red-500">{pctOfCOS}%</span>}
                            </div>
                            <div className="text-[10px] text-gray-400 dark:text-gray-500">
                              {card.detail}
                            </div>
                            <div className="text-[10px] text-gray-400 dark:text-gray-500">{period}{card.id === 'bops' ? ` · ${t('YTD prorated')} · ${t('Open full season')}` : ''}</div>
                            <div className={`mt-1 px-1.5 py-0.5 border rounded text-[9px] inline-block ${card.badgeStyle}`}>
                              {card.badge}
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-2 mt-4">
                            <Construction size={14} className="text-gray-400" />
                            <span className="text-xs text-gray-400">{card.badge}</span>
                          </div>
                        )}
                      </button>
                    );
                  });
                })()}
              </div>
            </div>

            <div className={`border-t ${isDark ? 'border-gray-800' : 'border-gray-200'} pt-8`}>
              <div className="flex items-center gap-3 mb-4">
                <div className="w-8 h-8 bg-orange-100 dark:bg-orange-900/20 rounded-lg flex items-center justify-center">
                  <Building2 size={16} className="text-orange-600" />
                </div>
                <div>
                  <h2 className="text-lg font-bold text-gray-800 dark:text-white">{t('SG&A')}</h2>
                  <p className="text-[11px] text-gray-400 dark:text-gray-500">{t('Selling, General & Administrative')}</p>
                </div>
                <div className="ml-auto text-right">
                  <div className="text-lg font-bold text-orange-600">{formatCurrency(sgaTotal)}</div>
                  <div className="text-[10px] text-gray-400">{period}</div>
                </div>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <button
                  onClick={() => setActiveModule('sga_labor')}
                  className={`text-left p-5 rounded-xl border transition-all hover:shadow-lg cursor-pointer ${
                    isDark ? 'bg-gray-900 border-gray-800 hover:border-gray-700' : 'bg-white border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 bg-orange-100 dark:bg-orange-900/20 rounded-lg flex items-center justify-center">
                      <HardHat size={18} className="text-orange-600" />
                    </div>
                    <h3 className="font-semibold text-sm text-gray-800 dark:text-white">{t('Labor')}</h3>
                  </div>
                  <div className="mt-2 space-y-2">
                    <div className="flex items-baseline gap-2">
                      <div className="text-lg font-bold text-gray-900 dark:text-white">{formatCurrency(laborProrated)}</div>
                      <span className="text-xs font-semibold text-orange-500">{sgaTotal > 0 ? ((laborProrated / sgaTotal) * 100).toFixed(1) : '0'}%</span>
                    </div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{laborFinancials.data.totals.headcount} {t('headcount')}</div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{t('YTD prorated')} · {t('Open full season')}</div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{period}</div>
                    <div className="mt-1 px-1.5 py-0.5 border rounded text-[9px] inline-block bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400">
                      Labor Financials sheet
                    </div>
                  </div>
                </button>
                <button
                  onClick={() => setActiveModule('sga_other')}
                  className={`text-left p-5 rounded-xl border transition-all hover:shadow-lg cursor-pointer ${
                    isDark ? 'bg-gray-900 border-gray-800 hover:border-gray-700' : 'bg-white border-gray-200 hover:border-gray-300'
                  }`}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-9 h-9 bg-orange-100 dark:bg-orange-900/20 rounded-lg flex items-center justify-center">
                      <Building2 size={18} className="text-orange-600" />
                    </div>
                    <h3 className="font-semibold text-sm text-gray-800 dark:text-white">{t('General & Administrative')}</h3>
                  </div>
                  <div className="mt-2 space-y-2">
                    <div className="flex items-baseline gap-2">
                      <div className="text-lg font-bold text-gray-900 dark:text-white">{formatCurrency(sgaOtherTotal)}</div>
                      <span className="text-xs font-semibold text-orange-500">{sgaTotal > 0 ? ((sgaOtherTotal / sgaTotal) * 100).toFixed(1) : '0'}%</span>
                    </div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{generalGroups.length ? generalGroups.map(group => t(group.name)).join(' · ') : t('No costs recorded YTD')}</div>
                    <div className="text-[10px] text-gray-400 dark:text-gray-500">{period}</div>
                    <div className={`mt-1 px-1.5 py-0.5 border rounded text-[9px] inline-block ${
                      hasDynamic ? 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400' : 'bg-emerald-50 dark:bg-emerald-900/20 border-emerald-200 dark:border-emerald-800 text-emerald-600 dark:text-emerald-400'
                    }`}>
                      Ledger
                    </div>
                  </div>
                </button>
                {(
                  <button
                    onClick={() => setActiveModule('vb_sga')}
                    className={`text-left p-5 rounded-xl border transition-all hover:shadow-lg cursor-pointer ${
                      isDark ? 'bg-gray-900 border-gray-800 hover:border-gray-700' : 'bg-white border-gray-200 hover:border-gray-300'
                    }`}
                  >
                    <div className="flex items-center gap-3 mb-3">
                      <div className="w-9 h-9 bg-orange-100 dark:bg-orange-900/20 rounded-lg flex items-center justify-center">
                        <GraduationCap size={18} className="text-orange-600" />
                      </div>
                      <h3 className="font-semibold text-sm text-gray-800 dark:text-white">{t('Varese Basketball')}</h3>
                    </div>
                    <div className="mt-2 space-y-2">
                      <div className="flex items-baseline gap-2">
                        <div className="text-lg font-bold text-gray-900 dark:text-white">{formatCurrency(Math.round(vbPnl?.sgaSections.reduce((s, sec) => s + sec.total, 0) || 0))}</div>
                      </div>
                      <div className="text-[10px] text-gray-400 dark:text-gray-500">{costLineSubtitle(vbPnl?.sgaSections.map(row => ({ name: row.label, total: row.total })), t, 2)}</div>
                      <div className="text-[10px] text-gray-400 dark:text-gray-500">{period}</div>
                      <div className="mt-1 px-1.5 py-0.5 border rounded text-[9px] inline-block bg-blue-50 dark:bg-blue-900/20 border-blue-200 dark:border-blue-800 text-blue-600 dark:text-blue-400">
                        Ledger
                      </div>
                    </div>
                  </button>
                )}
              </div>
            </div>
          </div>
        ) : activeModule === 'bops' ? (
          <BOpsCostDashboard />
        ) : activeModule === 'gameday' ? (
          <GameDayCostDashboard costLines={costData?.gameday} period={period} />
        ) : activeModule === 'sponsorship' ? (
          <SponsorshipCostDashboard costLines={costData?.sponsorship} period={period} />
        ) : activeModule === 'venue_ops' ? (
          <VenueOpsCostDashboard costLines={costData?.venue_ops} period={period} />
        ) : activeModule === 'merchandising' ? (
          <MerchandisingCostDashboard costLines={costData?.merchandising} period={period} />
        ) : activeModule === 'sga_labor' ? (
          <LaborCostDashboard financials={laborFinancials} />
        ) : activeModule === 'sga_other' ? (
          <SGACombinedDashboard costData={costData || undefined} period={period} />
        ) : activeModule === 'ebp' ? (
          <div className="space-y-6 animate-fade-in">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-red-100 dark:bg-red-900/20 rounded-xl">
                <ActiveIcon className="text-red-600" size={22} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">EBP — {t('Cost Structure')}</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('Monthly Actuals')} · {period}</p>
              </div>
            </div>
            <div className={`rounded-xl border p-12 text-center ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
              <div className="text-5xl font-bold text-gray-300 dark:text-gray-600 mb-3">€0</div>
              <h3 className="text-lg font-semibold text-gray-700 dark:text-gray-300 mb-2">{t('No costs recorded YTD')}</h3>
              <p className="text-sm text-gray-400 dark:text-gray-500 max-w-sm mx-auto">
                {t('No EBP expenses have been recorded for the')} {period} {t('period.')}
              </p>
            </div>
          </div>
        ) : activeModule === 'varese_basketball' && vbPnl && vbPnl.cosSections.length > 0 ? (
          (() => {
            const cosGrand = vbPnl.cosSections.reduce((s, sec) => s + sec.total, 0);
            const VB_COS_COLORS: Record<string, string> = { bops: '#ef4444', ebp: '#f97316' };
            const SEASON_MONTHS = ['Jul','Aug','Sep','Oct','Nov','Dec','Jan','Feb','Mar','Apr','May','Jun'];
            const barData = SEASON_MONTHS.slice(0, vbPnl.monthCount).map((m, idx) => {
              const point: Record<string, any> = { month: m };
              vbPnl.cosSections.forEach(sec => { point[sec.label] = Math.round(sec.values[idx]); });
              return point;
            });

            const allLines = vbPnl.cosSections.flatMap(sec => sec.lines.map(l => ({ ...l, source: sec.label })));
            const topDrivers = [...allLines].filter(l => l.total > 0).sort((a, b) => b.total - a.total).slice(0, 8);
            const DRIVER_COLORS = ['#dc2626','#ea580c','#d97706','#ca8a04','#65a30d','#0891b2','#7c3aed','#be185d'];

            const BUCKET_MAP: Record<string, string> = {};
            const BUCKET_KEYWORDS: [string[], string][] = [
              [['salary', 'salari', 'irpef', 'inps', 'enpals', 'tax', 'contribut', 'payroll', 'deduction', 'agent fee'], 'Personnel'],
              [['housing', 'foresteria rental', 'foresteria electricity'], 'Housing'],
              [['food', 'meals'], 'Food & Meals'],
              [['flight', 'transport'], 'Travel'],
              [['utilities', 'electricity', 'heating', 'wi-fi'], 'Utilities'],
              [['insurance', 'medical', 'school'], 'Insurance & Welfare'],
              [['registration', 'tesseramento'], 'Registration'],
              [['analytics', 'research'], 'Analytics'],
              [['ebdp', 'ebp'], 'EBP Program'],
            ];
            allLines.forEach(l => {
              const ll = l.label.toLowerCase();
              for (const [keywords, bucket] of BUCKET_KEYWORDS) {
                if (keywords.some(k => ll.includes(k))) { BUCKET_MAP[l.key] = bucket; return; }
              }
              BUCKET_MAP[l.key] = 'Other';
            });
            const bucketTotals: Record<string, number> = {};
            allLines.forEach(l => {
              const b = BUCKET_MAP[l.key] || 'Other';
              bucketTotals[b] = (bucketTotals[b] || 0) + l.total;
            });
            const compositionData = Object.entries(bucketTotals)
              .filter(([, v]) => v > 0)
              .sort((a, b) => b[1] - a[1])
              .map(([name, value]) => ({ name, value: Math.round(value) }));
            const COMP_COLORS = ['#3b82f6','#ef4444','#f59e0b','#10b981','#8b5cf6','#ec4899','#06b6d4','#64748b','#d946ef','#84cc16'];

            return (
              <div className="space-y-6">
                <div className="flex items-center gap-3">
                  <div className="p-2.5 bg-red-100 dark:bg-red-900/20 rounded-xl">
                    <ActiveIcon className="text-red-600" size={22} />
                  </div>
                  <div>
                    <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('Varese Basketball')} — {t('Cost of Sales')}</h2>
                    <p className="text-xs text-gray-500 dark:text-gray-400">{t('VB P&L Sheet')} · {period}</p>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
                  <div className={`rounded-xl border p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
                    <p className="text-[10px] font-bold text-gray-500 uppercase tracking-wider mb-1">{t('Total CoS')}</p>
                    <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCurrency(Math.round(cosGrand))}</p>
                    <p className="text-xs text-gray-400 mt-1">{period}</p>
                  </div>
                  {vbPnl.cosSections.map(sec => (
                    <div key={sec.key} className={`rounded-xl border p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
                      <p className="text-[10px] font-bold uppercase tracking-wider mb-1" style={{ color: VB_COS_COLORS[sec.key] || '#6b7280' }}>{sec.label}</p>
                      <p className="text-2xl font-bold text-gray-900 dark:text-white">{formatCurrency(Math.round(sec.total))}</p>
                      <p className="text-xs text-gray-400 mt-1">{cosGrand > 0 ? ((sec.total / cosGrand) * 100).toFixed(1) : '0'}% {t('of total')}</p>
                    </div>
                  ))}
                </div>

                <div className={`rounded-xl border p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
                  <p className="text-sm font-bold text-gray-900 dark:text-white mb-1">{t('Top Cost Drivers')}</p>
                  <p className="text-[10px] text-gray-400 mb-4">{t('Highest individual line items across all CoS')}</p>
                  <div className="space-y-2.5">
                    {topDrivers.map((d, i) => {
                      const maxVal = topDrivers[0]?.total || 1;
                      const pct = (d.total / maxVal) * 100;
                      return (
                        <div key={d.key} className="flex items-center gap-3">
                          <div className="w-32 sm:w-44 text-xs font-medium text-gray-700 dark:text-gray-300 truncate" title={d.label}>{d.label}</div>
                          <div className="flex-1 h-5 bg-gray-100 dark:bg-gray-800 rounded-full overflow-hidden relative">
                            <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, backgroundColor: DRIVER_COLORS[i % DRIVER_COLORS.length] }} />
                          </div>
                          <div className="w-20 text-right text-xs font-bold text-gray-900 dark:text-white">{formatCurrency(Math.round(d.total))}</div>
                          <span className={`text-[9px] font-semibold px-1.5 py-0.5 rounded ${d.source === 'BOps' ? 'bg-red-50 dark:bg-red-900/20 text-red-600' : 'bg-orange-50 dark:bg-orange-900/20 text-orange-600'}`}>{d.source}</span>
                        </div>
                      );
                    })}
                  </div>
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                  <div className={`rounded-xl border p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
                    <p className="text-sm font-bold text-gray-900 dark:text-white mb-1">{t('Cost Composition')}</p>
                    <p className="text-[10px] text-gray-400 mb-3">{t('Where the money goes')}</p>
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <RePieChart>
                          <Pie data={compositionData} cx="50%" cy="50%" innerRadius={40} outerRadius={72} paddingAngle={2} dataKey="value">
                            {compositionData.map((_, i) => <Cell key={i} fill={COMP_COLORS[i % COMP_COLORS.length]} />)}
                          </Pie>
                          <Tooltip formatter={(v: number) => formatCurrency(v)} />
                          <Legend wrapperStyle={{ fontSize: '10px' }} />
                        </RePieChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                  <div className={`rounded-xl border p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
                    <p className="text-sm font-bold text-gray-900 dark:text-white mb-1">{t('Monthly Trend')}</p>
                    <p className="text-[10px] text-gray-400 mb-3">BOps vs EBP</p>
                    <div className="h-52">
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart data={barData}>
                          <CartesianGrid strokeDasharray="3 3" stroke={isDark ? '#374151' : '#e5e7eb'} />
                          <XAxis dataKey="month" tick={{ fontSize: 10, fill: isDark ? '#9ca3af' : '#6b7280' }} />
                          <YAxis width={95} tick={{ fontSize: 10, fill: isDark ? '#9ca3af' : '#6b7280' }} tickFormatter={formatCurrency} />
                          <Tooltip formatter={(v: number) => formatCurrency(v)} />
                          {vbPnl.cosSections.map(sec => (
                            <Bar key={sec.key} dataKey={sec.label} stackId="cos" fill={VB_COS_COLORS[sec.key] || '#6b7280'} radius={sec.key === vbPnl.cosSections[vbPnl.cosSections.length - 1].key ? [3,3,0,0] : [0,0,0,0]} />
                          ))}
                          <Legend wrapperStyle={{ fontSize: '11px' }} />
                        </BarChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </div>
              </div>
            );
          })()
        ) : activeModule === 'vb_sga' && vbPnl && vbPnl.sgaSections && vbPnl.sgaSections.length > 0 ? (
          <div className="space-y-6">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-red-100 dark:bg-red-900/20 rounded-xl">
                <ActiveIcon className="text-red-600" size={22} />
              </div>
              <div>
                <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('Varese Basketball')} — SG&A</h2>
                <p className="text-xs text-gray-500 dark:text-gray-400">{t('VB P&L Sheet')} · {period}</p>
              </div>
            </div>
            <div className={`rounded-xl border p-5 ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
              <div className="text-3xl font-bold text-gray-900 dark:text-white mb-1">{formatCurrency(Math.round(vbPnl.sgaSections.reduce((s, sec) => s + sec.total, 0)))}</div>
              <p className="text-xs text-gray-500">{t('Total SG&A')} — {period}</p>
            </div>
            <div className={`rounded-xl border overflow-hidden ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-gray-200 dark:border-gray-700 bg-gray-50 dark:bg-gray-800/50">
                      <th className="text-left py-3 px-5 font-semibold text-gray-500">{t('Category')}</th>
                      <th className="text-right py-3 px-5 font-semibold text-gray-500">{t('Total')}</th>
                      <th className="text-right py-3 px-5 font-semibold text-gray-500">%</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(() => { const sgaGrand = vbPnl.sgaSections.reduce((s, sec) => s + sec.total, 0); return vbPnl.sgaSections.map(section => (
                      <tr key={section.key} className="border-b border-gray-100 dark:border-gray-800">
                        <td className="py-3 px-5 font-medium text-gray-900 dark:text-white">{section.label}</td>
                        <td className="text-right py-3 px-5 font-bold text-red-600">{formatCurrency(Math.round(section.total))}</td>
                        <td className="text-right py-3 px-5 text-gray-500">{sgaGrand > 0 ? ((section.total / sgaGrand) * 100).toFixed(1) : '0'}%</td>
                      </tr>
                    )); })()}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        ) : (
          <div className="space-y-6">
            <div>
              <h1 className="text-2xl font-bold text-gray-800 dark:text-white flex items-center gap-3">
                <ActiveIcon size={28} className="text-red-600" />
                {t('Cost Center')} — {activeModuleInfo?.label}
              </h1>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{t('Season')} 2026/27</p>
            </div>
            <div className={`rounded-xl border p-12 text-center ${isDark ? 'bg-gray-900 border-gray-800' : 'bg-white border-gray-200'}`}>
              <div className="w-16 h-16 bg-red-100 dark:bg-red-900/20 rounded-2xl flex items-center justify-center mx-auto mb-4">
                <Construction size={32} className="text-red-600" />
              </div>
              <h2 className="text-xl font-bold text-gray-800 dark:text-white mb-2">
                {activeModuleInfo?.label} — {t('Cost Center')}
              </h2>
              <p className="text-gray-500 dark:text-gray-400 max-w-md mx-auto">
                {t('Sync the VB P&L Google Sheet to populate this data.')}
              </p>
            </div>
          </div>
        )}
      </main>

      {SHEET_CONTROLS_ENABLED && isAdmin && showSheetConfig && (
        <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[100]" onClick={() => setShowSheetConfig(false)}>
          <div className={`rounded-xl shadow-2xl w-full max-w-md mx-4 ${isDark ? 'bg-gray-900 border border-gray-700' : 'bg-white border border-gray-200'}`} onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-5 border-b border-gray-200 dark:border-gray-700">
              <div className="flex items-center gap-2">
                <FileSpreadsheet size={18} className="text-green-600" />
                <h3 className="font-semibold text-gray-900 dark:text-white">{t('Google Sheet Configuration')}</h3>
              </div>
              <button onClick={() => setShowSheetConfig(false)} className="p-1 rounded hover:bg-gray-100 dark:hover:bg-gray-800">
                <X size={16} className="text-gray-500" />
              </button>
            </div>
            <div className="p-5 space-y-4">
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('Spreadsheet ID')}
                </label>
                <input
                  type="text"
                  value={sheetId}
                  onChange={e => setSheetId(e.target.value)}
                  placeholder="1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms"
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${isDark ? 'bg-gray-800 border-gray-700 text-white placeholder-gray-500' : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'}`}
                />
                <p className="text-[10px] text-gray-400 mt-1">{t('Found in the Google Sheets URL between /d/ and /edit')}</p>
              </div>
              <div>
                <label className="block text-xs font-medium text-gray-700 dark:text-gray-300 mb-1.5">
                  {t('Sheet Tab Name')}
                </label>
                <input
                  type="text"
                  value={sheetName}
                  onChange={e => setSheetName(e.target.value)}
                  placeholder="SG&A (No Labor)"
                  className={`w-full px-3 py-2 rounded-lg border text-sm ${isDark ? 'bg-gray-800 border-gray-700 text-white placeholder-gray-500' : 'bg-white border-gray-300 text-gray-900 placeholder-gray-400'}`}
                />
                <p className="text-[10px] text-gray-400 mt-1">{t('The exact name of the tab/sheet to read from')}</p>
              </div>
            </div>
            <div className="flex justify-end gap-2 p-5 border-t border-gray-200 dark:border-gray-700">
              <button
                onClick={() => setShowSheetConfig(false)}
                className={`px-4 py-2 rounded-lg text-sm font-medium transition-all ${isDark ? 'text-gray-400 hover:bg-gray-800' : 'text-gray-600 hover:bg-gray-100'}`}
              >
                {t('Cancel')}
              </button>
              <button
                onClick={handleSaveSheetConfig}
                disabled={!sheetId.trim()}
                className="px-4 py-2 rounded-lg text-sm font-medium bg-green-600 text-white hover:bg-green-700 disabled:opacity-50 disabled:cursor-not-allowed transition-all"
              >
                {t('Save & Connect')}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
