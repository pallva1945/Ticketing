import React, { useEffect, useState } from 'react';
import { Activity, Euro, TrendingUp, TrendingDown, Users, Briefcase, UserCog, UsersRound, Wrench, Scale, FileSpreadsheet, Settings, RefreshCw, Check, X, AlertCircle } from 'lucide-react';
import { BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, Legend, Area, AreaChart } from 'recharts';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import type { BopsCostSeasonData as SeasonData, BopsCostCategory as CategoryLine } from '../utils/bopsCostSheet';
import { financePeriodLabel } from '../utils/financeLedgerClient';

const formatCurrency = (val: number) => `€${val.toLocaleString('it-IT', { maximumFractionDigits: 0 })}`;
const formatPct = (val: number) => `${val.toFixed(1)}%`;
const share = (value: number, total: number) => total ? value / total * 100 : 0;

type Season = string;

const CATEGORY_COLORS: Record<string, string> = {
  Players: '#ef4444',
  Coaches: '#f97316',
  Management: '#8b5cf6',
  Staff: '#3b82f6',
  'A&R': '#10b981',
  'Luxury Tax': '#f59e0b',
};

const SUB_COLORS = {
  salaries: '#ef4444',
  taxes: '#f97316',
  agents: '#8b5cf6',
  relatedCost: '#3b82f6',
};

export const BOpsCostDashboard: React.FC = () => {
  const { t } = useLanguage();
  const { isAdmin } = useAuth();
  const [selectedSeason, setSelectedSeason] = useState<Season>('26/27');
  const [serverSeasons, setServerSeasons] = useState<SeasonData[] | null>(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [publishedPeriods, setPublishedPeriods] = useState<string[]>([]);
  const [accruedMonths, setAccruedMonths] = useState(0);
  const [sheetId, setSheetId] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [configured, setConfigured] = useState(false);
  const [showConfig, setShowConfig] = useState(false);
  const [formSheetId, setFormSheetId] = useState('');
  const [formSheetName, setFormSheetName] = useState('');
  const [saving, setSaving] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);

  const loadSeasons = async () => {
    setDataLoading(true);
    setDataError('');
    try {
      const response = await fetch('/api/costs/bops/data', { credentials: 'include' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'Could not load BOPs data.');
      setServerSeasons(Array.isArray(result.data) ? result.data : null);
      setUpdatedAt(result.updatedAt || null);
      setPublishedPeriods(result.periods || []);
      setAccruedMonths(result.months ?? 0);
    } catch (error) {
      setServerSeasons([]);
      setDataError(error instanceof Error ? error.message : 'Could not load BOPs data.');
    } finally {
      setDataLoading(false);
    }
  };

  useEffect(() => {
    void loadSeasons();
  }, []);

  useEffect(() => {
    if (!isAdmin) return;
    fetch('/api/costs/bops/sheet-config', { credentials: 'include' })
      .then(async response => {
        const result = await response.json();
        if (!response.ok || !result.success) throw new Error(result.message || 'Could not load sheet configuration.');
        setSheetId(result.sheetId || '');
        setSheetName(result.sheetName || '');
        setConfigured(Boolean(result.sheetId));
      })
      .catch(error => setFeedback({ kind: 'error', text: error instanceof Error ? error.message : 'Could not load sheet configuration.' }));
  }, [isAdmin]);

  const openConfig = () => {
    setFormSheetId(sheetId || '1uS7wP2wT6_GAJ2DqrzELjM2VzAWvFpbtPTdyLor65WI');
    setFormSheetName(sheetName || 'Financial Format');
    setFeedback(null);
    setShowConfig(true);
  };

  const saveConfig = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!formSheetId.trim() || !formSheetName.trim()) {
      setFeedback({ kind: 'error', text: 'Enter a Google Sheet URL or ID and tab name.' });
      return;
    }
    setSaving(true);
    setFeedback(null);
    try {
      const response = await fetch('/api/costs/bops/sheet-config', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sheetId: formSheetId.trim(), sheetName: formSheetName.trim() }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.message || 'Could not save sheet configuration.');
      setSheetId(result.sheetId || formSheetId.trim());
      setSheetName(result.sheetName || formSheetName.trim());
      setConfigured(Boolean(result.sheetId || formSheetId.trim()));
      setShowConfig(false);
      setFeedback({ kind: 'success', text: 'Google Sheet source saved.' });
      await loadSeasons();
    } catch (error) {
      setFeedback({ kind: 'error', text: error instanceof Error ? error.message : 'Could not save sheet configuration.' });
    } finally {
      setSaving(false);
    }
  };

  const seasons = serverSeasons ?? [];
  const seasonOptions = Array.from(new Set([...seasons.map(s => s.season), '26/27']))
    .sort((a, b) => {
      const [ay, am] = a.split('/').map(Number);
      const [by, bm] = b.split('/').map(Number);
      return (ay * 100 + (am || 0)) - (by * 100 + (bm || 0));
    });

  const seasonSelector = (
    <div className="flex gap-1 bg-gray-100 dark:bg-gray-800 rounded-lg p-1">
      {seasonOptions.map(season => (
        <button
          key={season}
          onClick={() => setSelectedSeason(season)}
          className={`px-3 py-1.5 rounded-md text-xs font-medium transition-all ${
            selectedSeason === season
              ? 'bg-red-600 text-white shadow-sm'
              : 'text-gray-600 dark:text-gray-400 hover:text-gray-900 dark:hover:text-white'
          }`}
        >
          {season}
        </button>
      ))}
    </div>
  );

  const currentIdx = seasons.findIndex(s => s.season === selectedSeason);
  const current = currentIdx >= 0 ? seasons[currentIdx] : null;
  const previous = currentIdx > 0 ? seasons[currentIdx - 1] : null;

  // Compare equal accrual windows, rather than partial current YTD against a full prior season.
  const priorYtd = previous ? previous.totalBops * accruedMonths / 10 : 0;
  const yoyChange = current && selectedSeason === '26/27' && priorYtd ? ((current.totalBops - priorYtd) / priorYtd) * 100 : null;

  const pieData = current ? [
    { name: t('Players'), value: current.players.total, color: CATEGORY_COLORS.Players },
    { name: t('Coaches'), value: current.coaches.total, color: CATEGORY_COLORS.Coaches },
    { name: t('Management'), value: current.management.total, color: CATEGORY_COLORS.Management },
    { name: t('Staff'), value: current.staff.total, color: CATEGORY_COLORS.Staff },
    { name: t('A&R'), value: current.anr.total, color: CATEGORY_COLORS['A&R'] },
    ...(current.luxuryTax > 0 ? [{ name: t('Luxury Tax'), value: current.luxuryTax, color: CATEGORY_COLORS['Luxury Tax'] }] : []),
  ] : [];

  const trendData = seasons.map(s => ({
    season: s.season,
    [t('Players')]: s.players.total,
    [t('Coaches')]: s.coaches.total,
    [t('Management')]: s.management.total,
    [t('Staff')]: s.staff.total,
    [t('A&R')]: s.anr.total,
    [t('Luxury Tax')]: s.luxuryTax,
    total: s.totalBops,
  }));

  const ratioData = seasons.map(s => ({
    season: s.season,
    ratio: +(s.netSalaryRatio * 100).toFixed(1),
  }));

  const categories: { key: string; icon: any; data: CategoryLine; pct: number }[] = current ? [
    { key: 'Players', icon: Users, data: current.players, pct: share(current.players.total, current.totalBops) },
    { key: 'Coaches', icon: Briefcase, data: current.coaches, pct: share(current.coaches.total, current.totalBops) },
    { key: 'Management', icon: UserCog, data: current.management, pct: share(current.management.total, current.totalBops) },
    { key: 'Staff', icon: UsersRound, data: current.staff, pct: share(current.staff.total, current.totalBops) },
  ] : [];

  const stackedBarData = seasons.map(s => ({
    season: s.season,
    [t('Salaries')]: s.players.salaries + s.coaches.salaries + s.management.salaries + s.staff.salaries,
    [t('Taxes')]: s.players.taxes + s.coaches.taxes + s.management.taxes + s.staff.taxes,
    [t('Agents')]: s.players.agents + s.coaches.agents + s.management.agents + s.staff.agents,
    [t('Related Costs')]: s.players.relatedCost + s.coaches.relatedCost + s.management.relatedCost + s.staff.relatedCost,
    [t('A&R')]: s.anr.total,
    [t('Luxury Tax')]: s.luxuryTax,
  }));

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 bg-red-100 dark:bg-red-900/20 rounded-xl">
            <Activity className="text-red-600" size={22} />
          </div>
          <div>
            <h2 className="text-xl font-bold text-gray-900 dark:text-white">{t('BOps — Cost Structure')}</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">{t('Basketball Operations')} · {financePeriodLabel(publishedPeriods)} · YTD {accruedMonths}/10 · BOps Financial sheet</p>
          </div>
        </div>
        <div className="flex flex-col sm:items-end gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {isAdmin && <>
              <button type="button" onClick={openConfig} className="inline-flex items-center gap-2 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-xs font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800">
                <Settings size={14} /> Configure Sheet
              </button>
            </>}
            {seasonSelector}
          </div>
          {updatedAt && <span className="text-[10px] text-gray-400">Updated {new Date(updatedAt).toLocaleString()}</span>}
        </div>
      </div>

      {dataError && <div role="alert" className="flex items-center gap-2 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 px-3 py-2 text-xs text-red-700 dark:text-red-300"><AlertCircle size={14} />{dataError}<button onClick={() => void loadSeasons()} className="ml-auto font-semibold underline">Retry</button></div>}
      {feedback && <div role={feedback.kind === 'error' ? 'alert' : 'status'} className={`flex items-center gap-2 rounded-lg border px-3 py-2 text-xs ${feedback.kind === 'error' ? 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/30 text-red-700 dark:text-red-300' : 'border-emerald-200 dark:border-emerald-900 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300'}`}>{feedback.kind === 'success' ? <Check size={14} /> : <AlertCircle size={14} />}{feedback.text}<button aria-label="Dismiss message" onClick={() => setFeedback(null)} className="ml-auto"><X size={14} /></button></div>}

      {showConfig && isAdmin && <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onMouseDown={event => { if (event.target === event.currentTarget && !saving) setShowConfig(false); }}>
        <form onSubmit={saveConfig} className="w-full max-w-lg rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-5 shadow-xl">
          <div className="mb-4 flex items-start justify-between">
            <div><h3 className="text-base font-semibold text-gray-900 dark:text-white">Configure BOPs Sheet</h3><p className="mt-1 text-xs text-gray-500 dark:text-gray-400">This source is separate from Revenue BOPs and overview SG&A.</p></div>
            <button type="button" aria-label="Close configuration" disabled={saving} onClick={() => setShowConfig(false)} className="rounded-md p-1 text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-800"><X size={17} /></button>
          </div>
          <label className="mb-3 block text-xs font-medium text-gray-700 dark:text-gray-300">Google Sheet URL or ID
            <input autoFocus value={formSheetId} onChange={event => setFormSheetId(event.target.value)} placeholder="Paste a Google Sheets URL or ID" className="mt-1.5 w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2.5 text-sm text-gray-900 dark:text-white outline-none focus:border-red-500" />
          </label>
          <label className="mb-5 block text-xs font-medium text-gray-700 dark:text-gray-300">Tab name
            <input value={formSheetName} onChange={event => setFormSheetName(event.target.value)} placeholder="Financial Format" className="mt-1.5 w-full rounded-lg border border-gray-300 dark:border-gray-700 bg-white dark:bg-gray-950 px-3 py-2.5 text-sm text-gray-900 dark:text-white outline-none focus:border-red-500" />
          </label>
          <div className="flex justify-end gap-2">
            <button type="button" disabled={saving} onClick={() => setShowConfig(false)} className="rounded-lg border border-gray-200 dark:border-gray-700 px-3 py-2 text-xs font-medium text-gray-600 dark:text-gray-300 disabled:opacity-50">Cancel</button>
            <button type="submit" disabled={saving} className="inline-flex items-center gap-2 rounded-lg bg-red-600 px-3 py-2 text-xs font-semibold text-white hover:bg-red-700 disabled:opacity-50"><FileSpreadsheet size={14} />{saving ? 'Saving…' : 'Save source'}</button>
          </div>
        </form>
      </div>}

      {dataLoading ? <div className="space-y-4" aria-label="Loading BOPs data">
        <div className="h-24 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" />
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2"><div className="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" /><div className="h-64 animate-pulse rounded-xl bg-gray-100 dark:bg-gray-800" /></div>
      </div> : !current ? <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-8 text-center">
        <div className="mx-auto mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-gray-100 dark:bg-gray-800 text-gray-500"><FileSpreadsheet size={18} /></div>
        <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('No data available')} — {selectedSeason}</h3>
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">The live Financial sheet contains no data for this season.</p>
      </div> : <>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 mb-1">
            <Euro size={13} />
            <span>{t('Total BOps Cost')}</span>
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white">{formatCurrency(current.totalBops)}</div>
          {yoyChange !== null && (
            <div className={`flex items-center gap-1 mt-2 text-xs ${yoyChange > 0 ? 'text-red-500' : 'text-emerald-500'}`}>
              {yoyChange > 0 ? <TrendingUp size={13} /> : <TrendingDown size={13} />}
              <span>{yoyChange > 0 ? '+' : ''}{formatPct(yoyChange)} {t('vs prior season')}</span>
            </div>
          )}
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 mb-1">
            <Users size={13} />
            <span>{t('Player Cost Share')}</span>
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white">{formatPct(share(current.players.total, current.totalBops))}</div>
          <div className="text-xs text-gray-500 dark:text-gray-400 mt-2">{formatCurrency(current.players.total)} {t('of')} {formatCurrency(current.totalBops)}</div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <div className="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400 mb-1">
            <Scale size={13} />
            <span>{t('Net Salary to BOps Ratio')}</span>
          </div>
          <div className="text-2xl font-bold text-gray-900 dark:text-white">{(current.netSalaryRatio * 100).toFixed(0)}%</div>
          <div className="mt-2 w-full bg-gray-100 dark:bg-gray-800 rounded-full h-2">
            <div className="bg-red-500 h-2 rounded-full transition-all" style={{ width: `${current.netSalaryRatio * 100}%` }} />
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Cost Distribution')} — {selectedSeason}</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={pieData} cx="50%" cy="50%" innerRadius={50} outerRadius={85} dataKey="value" paddingAngle={2}>
                  {pieData.map((entry, i) => (
                    <Cell key={i} fill={entry.color} />
                  ))}
                </Pie>
                <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: '8px', fontSize: '12px', border: '1px solid #e5e7eb' }} />
              </PieChart>
            </ResponsiveContainer>
          </div>
          <div className="flex flex-wrap justify-center gap-3 mt-2">
            {pieData.map((item) => (
              <div key={item.name} className="flex items-center gap-1.5 text-[11px] text-gray-600 dark:text-gray-400">
                <div className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: item.color }} />
                {item.name} ({formatPct(share(item.value, current.totalBops))})
              </div>
            ))}
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Total BOps Trend')}</h3>
          <div className="h-56">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={trendData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="season" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `€${(v / 1000000).toFixed(1)}M`} />
                <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: '8px', fontSize: '12px', border: '1px solid #e5e7eb' }} />
                <Area type="monotone" dataKey="total" stroke="#ef4444" fill="#ef444420" strokeWidth={2} name={t('Total BOps')} />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </div>
      </div>

      <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
        <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Cost Type Breakdown by Season')}</h3>
        <div className="h-72">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={stackedBarData}>
              <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
              <XAxis dataKey="season" tick={{ fontSize: 11 }} />
              <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `€${(v / 1000000).toFixed(1)}M`} />
              <Tooltip formatter={(value: number) => formatCurrency(value)} contentStyle={{ borderRadius: '8px', fontSize: '12px', border: '1px solid #e5e7eb' }} />
              <Legend wrapperStyle={{ fontSize: '11px' }} />
              <Bar dataKey={t('Salaries')} stackId="a" fill="#ef4444" />
              <Bar dataKey={t('Taxes')} stackId="a" fill="#f97316" />
              <Bar dataKey={t('Agents')} stackId="a" fill="#8b5cf6" />
              <Bar dataKey={t('Related Costs')} stackId="a" fill="#3b82f6" />
              <Bar dataKey={t('A&R')} stackId="a" fill="#10b981" />
              <Bar dataKey={t('Luxury Tax')} stackId="a" fill="#f59e0b" />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100">{t('Category Breakdown')} — {selectedSeason}</h3>
        {categories.map(({ key, icon: Icon, data, pct }) => (
          <div key={key} className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${CATEGORY_COLORS[key]}15` }}>
                  <Icon size={16} style={{ color: CATEGORY_COLORS[key] }} />
                </div>
                <div>
                  <span className="text-sm font-semibold text-gray-800 dark:text-white">{t(key)}</span>
                  <span className="text-xs text-gray-400 ml-2">{formatPct(pct)} {t('of total')}</span>
                </div>
              </div>
              <span className="text-lg font-bold text-gray-900 dark:text-white">{formatCurrency(data.total)}</span>
            </div>
            <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
              {[
                { label: t('Salaries'), value: data.salaries, color: SUB_COLORS.salaries },
                { label: t('Taxes'), value: data.taxes, color: SUB_COLORS.taxes },
                { label: t('Agents'), value: data.agents, color: SUB_COLORS.agents },
                { label: t(`${key} Related Cost`), value: data.relatedCost, color: SUB_COLORS.relatedCost },
              ].map(sub => (
                <div key={sub.label} className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
                  <div className="flex items-center gap-1.5 mb-1">
                    <div className="w-2 h-2 rounded-full" style={{ backgroundColor: sub.color }} />
                    <span className="text-[10px] text-gray-500 dark:text-gray-400">{sub.label}</span>
                  </div>
                  <div className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(sub.value)}</div>
                  <div className="text-[10px] text-gray-400">{data.total > 0 ? formatPct((sub.value / data.total) * 100) : '0%'} {t('of category')}</div>
                </div>
              ))}
            </div>
          </div>
        ))}

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg flex items-center justify-center" style={{ backgroundColor: `${CATEGORY_COLORS['A&R']}15` }}>
                <Wrench size={16} style={{ color: CATEGORY_COLORS['A&R'] }} />
              </div>
              <div>
                <span className="text-sm font-semibold text-gray-800 dark:text-white">{t('A&R')}</span>
                <span className="text-xs text-gray-400 ml-2">{formatPct(share(current.anr.total, current.totalBops))} {t('of total')}</span>
              </div>
            </div>
            <span className="text-lg font-bold text-gray-900 dark:text-white">{formatCurrency(current.anr.total)}</span>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
              <div className="text-[10px] text-gray-500 dark:text-gray-400 mb-1">{t('Personnel')}</div>
              <div className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(current.anr.personnel)}</div>
            </div>
            <div className="bg-gray-50 dark:bg-gray-800 rounded-lg p-3">
              <div className="text-[10px] text-gray-500 dark:text-gray-400 mb-1">{t('Software & Services')}</div>
              <div className="text-sm font-semibold text-gray-900 dark:text-white">{formatCurrency(current.anr.softServices)}</div>
            </div>
          </div>
        </div>

        {current.luxuryTax > 0 && (
          <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-8 h-8 rounded-lg flex items-center justify-center bg-amber-50 dark:bg-amber-900/20">
                  <Scale size={16} className="text-amber-500" />
                </div>
                <span className="text-sm font-semibold text-gray-800 dark:text-white">{t('Luxury Tax')}</span>
              </div>
              <span className="text-lg font-bold text-gray-900 dark:text-white">{formatCurrency(current.luxuryTax)}</span>
            </div>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Net Salary to BOps Ratio Trend')}</h3>
          <div className="h-48">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={ratioData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e5e7eb" />
                <XAxis dataKey="season" tick={{ fontSize: 11 }} />
                <YAxis tick={{ fontSize: 11 }} tickFormatter={(v: number) => `${v}%`} domain={[25, 40]} />
                <Tooltip formatter={(value: number) => `${value}%`} contentStyle={{ borderRadius: '8px', fontSize: '12px', border: '1px solid #e5e7eb' }} />
                <Line type="monotone" dataKey="ratio" stroke="#ef4444" strokeWidth={2} dot={{ fill: '#ef4444', r: 4 }} name={t('Ratio')} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

        <div className="bg-white dark:bg-gray-900 rounded-xl border border-gray-100 dark:border-gray-800 shadow-sm p-5">
          <h3 className="text-sm font-semibold text-gray-800 dark:text-gray-100 mb-4">{t('Season-over-Season Comparison')}</h3>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-gray-200 dark:border-gray-700">
                  <th className="text-left py-2 text-gray-500 dark:text-gray-400 font-medium">{t('Category')}</th>
                  {seasons.map(s => (
                    <th key={s.season} className={`text-right py-2 font-medium ${s.season === selectedSeason ? 'text-red-600' : 'text-gray-500 dark:text-gray-400'}`}>{s.season}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {[
                  { label: t('Players'), values: seasons.map(s => s.players.total) },
                  { label: t('Coaches'), values: seasons.map(s => s.coaches.total) },
                  { label: t('Management'), values: seasons.map(s => s.management.total) },
                  { label: t('Staff'), values: seasons.map(s => s.staff.total) },
                  { label: t('A&R'), values: seasons.map(s => s.anr.total) },
                  { label: t('Luxury Tax'), values: seasons.map(s => s.luxuryTax) },
                ].map(row => (
                  <tr key={row.label} className="border-b border-gray-100 dark:border-gray-800">
                    <td className="py-2 text-gray-700 dark:text-gray-300">{row.label}</td>
                    {row.values.map((val, i) => (
                      <td key={i} className={`text-right py-2 ${seasons[i].season === selectedSeason ? 'font-semibold text-gray-900 dark:text-white' : 'text-gray-600 dark:text-gray-400'}`}>
                        {formatCurrency(val)}
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t-2 border-gray-300 dark:border-gray-600">
                  <td className="py-2 font-bold text-gray-900 dark:text-white">{t('Total')}</td>
                  {seasons.map((s, i) => (
                    <td key={i} className={`text-right py-2 font-bold ${s.season === selectedSeason ? 'text-red-600' : 'text-gray-900 dark:text-white'}`}>
                      {formatCurrency(s.totalBops)}
                    </td>
                  ))}
                </tr>
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </>}
    </div>
  );
};
