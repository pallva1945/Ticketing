
import React from 'react';
import { X, Printer, ShieldCheck, TrendingUp, AlertTriangle, Calendar } from 'lucide-react';
import { DashboardStats, GameData } from '../types';
import { TEAM_NAME, PV_LOGO_URL } from '../constants';
import { useLanguage } from '../contexts/LanguageContext';

interface BoardReportModalProps {
  stats: DashboardStats;
  data: GameData[];
  onClose: () => void;
  seasonTarget: number;
  totalGamesInSeason?: number;
  goalUnavailable?: boolean; // 2026/27 goal could not be read from the management books
  /** 2026/27: projection baseline limited to the books' closed months. */
  closedBase?: { revenue: number; games: number; through: string } | null;
}

export const BoardReportModal: React.FC<BoardReportModalProps> = ({ stats, data, onClose, seasonTarget, totalGamesInSeason = 15, goalUnavailable = false, closedBase = null }) => {
  const { t } = useLanguage();
  const dateStr = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  // Projection uses the closed months only when the books' cut-off is known.
  const projectedRev = closedBase
    ? (closedBase.revenue / (closedBase.games || 1)) * totalGamesInSeason
    : (stats.totalRevenue / (data.length || 1)) * totalGamesInSeason;
  const variance = projectedRev - seasonTarget;
  const variancePct = seasonTarget > 0 ? (variance / seasonTarget) * 100 : 0;

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-[100] flex items-center justify-center p-4 print:p-0 print:bg-white print:static print:block">
      <div className="bg-white dark:bg-gray-900 rounded-xl shadow-2xl max-w-4xl w-full max-h-[90vh] overflow-y-auto print:shadow-none print:max-w-none print:max-h-none print:overflow-visible print:w-full">
        
        {/* Actions Bar (Hidden on Print) */}
        <div className="bg-slate-900 p-4 flex justify-between items-center print:hidden sticky top-0 z-50">
          <h2 className="text-white font-bold flex items-center gap-2">
            <ShieldCheck size={20} className="text-green-400" /> {t('Executive Briefing Generator')}
          </h2>
          <div className="flex gap-3">
            <button onClick={handlePrint} className="flex items-center gap-2 px-4 py-2 bg-white text-slate-900 rounded-lg text-sm font-bold hover:bg-gray-100 transition-colors">
              <Printer size={16} /> {t('Print / Save PDF')}
            </button>
            <button onClick={onClose} className="p-2 text-slate-400 hover:text-white transition-colors">
              <X size={24} />
            </button>
          </div>
        </div>

        {/* Report Content */}
        <div className="p-12 print:p-8">
          {/* Header */}
          <div className="flex justify-between items-start border-b-4 border-red-600 pb-6 mb-8">
            <div className="flex items-center gap-6">
                <img src={PV_LOGO_URL} alt="Logo" className="h-20 w-auto object-contain" />
                <div>
                    <h1 className="text-3xl font-extrabold text-slate-900 dark:text-white uppercase tracking-tight">{TEAM_NAME}</h1>
                    <p className="text-slate-500 dark:text-slate-400 font-medium text-lg">{t('Commercial Performance Report')}</p>
                </div>
            </div>
            <div className="text-right">
                <div className="bg-slate-50 dark:bg-gray-800 border border-slate-200 dark:border-gray-700 px-4 py-2 rounded-lg inline-block">
                    <p className="text-xs font-bold text-slate-500 dark:text-slate-400 uppercase tracking-widest">{t('Report Date')}</p>
                    <p className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2 justify-end">
                        <Calendar size={18} /> {dateStr}
                    </p>
                </div>
            </div>
          </div>

          {/* Executive Summary Box */}
          <div className="bg-slate-50 dark:bg-gray-800 p-8 rounded-xl border-l-4 border-slate-900 dark:border-slate-600 mb-10 shadow-sm print:shadow-none">
            <h3 className="text-sm font-bold text-slate-400 uppercase tracking-wider mb-4 flex items-center gap-2">
                <ShieldCheck size={16} /> {t('Strategic Status')}
            </h3>
            <p className="text-slate-800 dark:text-slate-200 text-xl leading-relaxed font-serif">
                As of <strong>{dateStr}</strong>, {TEAM_NAME} has recognized <strong>€{(stats.totalRevenue/1000).toFixed(1)}k</strong> in revenue across <strong>{data.length}</strong> matches tracked. 
                The current pacing indicates a projected season finish of <strong>€{(projectedRev/1000000).toFixed(2)}M</strong>{closedBase && <span className="text-sm"> ({t('based on')} {closedBase.games} {t('games')}, {t('through')} {closedBase.through})</span>}. 
                {goalUnavailable ? (
                  <span className="text-amber-700 font-bold"> {t('Goal unavailable: the management books could not be read.')}</span>
                ) : (<>
                This represents a variance of <span className={variance >= 0 ? "text-green-700 font-bold" : "text-red-700 font-bold"}>{variance >= 0 ? '+' : ''}{variancePct.toFixed(1)}%</span> against the budget target of <strong>€{seasonTarget.toLocaleString('en-GB')}</strong>.
                </>)}
            </p>
          </div>

          {/* Key Metrics Grid */}
          <div className="grid grid-cols-3 gap-8 mb-10">
             <div className="p-4 border rounded-lg border-gray-200 dark:border-gray-700">
                 <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">{t('Total Revenue (YTD)')}</h4>
                 <div className="flex items-end gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 dark:text-white">€{(stats.totalRevenue/1000).toFixed(1)}k</span>
                 </div>
             </div>
             <div className="p-4 border rounded-lg border-gray-200 dark:border-gray-700">
                 <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">{t('Avg Revenue / Game')}</h4>
                 <div className="flex items-end gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 dark:text-white">€{(stats.totalRevenue/data.length).toFixed(0)}</span>
                 </div>
             </div>
             <div className="p-4 border rounded-lg border-gray-200 dark:border-gray-700">
                 <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">{t('Yield (ATP)')}</h4>
                 <div className="flex items-end gap-2">
                    <span className="text-3xl font-extrabold text-blue-700">€{(stats.totalRevenue/stats.avgAttendance/data.length).toFixed(2)}</span>
                 </div>
             </div>
             <div className="p-4 border rounded-lg border-gray-200 dark:border-gray-700">
                 <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">{t('Avg Attendance')}</h4>
                 <div className="flex items-end gap-2">
                    <span className="text-3xl font-extrabold text-slate-900 dark:text-white">{stats.avgAttendance.toFixed(0)}</span>
                 </div>
             </div>
             <div className="p-4 border rounded-lg border-gray-200 dark:border-gray-700">
                 <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">{t('Load Factor')}</h4>
                 <div className="flex items-end gap-2">
                    <span className={`text-3xl font-extrabold ${stats.occupancyRate < 60 ? 'text-red-600' : 'text-green-600'}`}>{stats.occupancyRate.toFixed(1)}%</span>
                 </div>
             </div>
             <div className="p-4 border rounded-lg border-gray-200 dark:border-gray-700">
                 <h4 className="text-xs font-bold text-slate-400 uppercase mb-2">{t('Giveaway Rate')}</h4>
                 <div className="flex items-end gap-2">
                    <span className="text-3xl font-extrabold text-orange-600">{stats.giveawayRate.toFixed(1)}%</span>
                 </div>
             </div>
          </div>

          {/* Performance Table */}
          <div className="mb-10">
             <h4 className="text-sm font-bold text-slate-900 dark:text-white uppercase border-b-2 border-slate-900 dark:border-slate-600 pb-2 mb-4 flex items-center gap-2">
                <TrendingUp size={16} /> {t('Last 5 Matches Performance')}
             </h4>
             <table className="w-full text-sm text-left border-collapse">
                 <thead className="bg-slate-100 dark:bg-gray-800 text-slate-600 dark:text-slate-400 font-bold uppercase text-xs">
                     <tr>
                         <th className="p-3 rounded-l-lg">{t('Opponent')}</th>
                         <th className="p-3">{t('Date')}</th>
                         <th className="p-3 text-right">{t('Att.')}</th>
                         <th className="p-3 text-right">{t('Revenue')}</th>
                         <th className="p-3 rounded-r-lg text-right">{t('Yield')}</th>
                     </tr>
                 </thead>
                 <tbody className="divide-y divide-slate-100 dark:divide-gray-700">
                     {[...data].reverse().slice(0, 5).map((game) => (
                         <tr key={game.id}>
                             <td className="p-3 font-bold text-slate-800 dark:text-white">{game.opponent}</td>
                             <td className="p-3 text-slate-500 dark:text-slate-400">{game.date}</td>
                             <td className="p-3 text-right text-slate-600 dark:text-slate-400">{game.attendance}</td>
                             <td className="p-3 text-right font-mono font-bold text-slate-900 dark:text-white">€{(game.totalRevenue/1000).toFixed(1)}k</td>
                             <td className="p-3 text-right text-blue-600 font-bold">€{(game.attendance > 0 ? game.totalRevenue/game.attendance : 0).toFixed(1)}</td>
                         </tr>
                     ))}
                 </tbody>
             </table>
          </div>

          {/* Warning Footer */}
          <div className="bg-yellow-50 dark:bg-yellow-900/30 border border-yellow-100 dark:border-yellow-800 p-4 rounded-lg flex items-start gap-3 mb-8">
             <AlertTriangle className="text-yellow-600 flex-shrink-0" size={20} />
             <div>
                 <h5 className="text-xs font-bold text-yellow-800 dark:text-yellow-300 uppercase mb-1">{t('Confidentiality Notice')}</h5>
                 <p className="text-xs text-yellow-700 dark:text-yellow-400">
                     {t('This document contains proprietary financial data of')} {TEAM_NAME}. {t('Unauthorized distribution is strictly prohibited.')}
                     {t('Data generated via PV Strategy AI Module.')}
                 </p>
             </div>
          </div>

          {/* Signature Block */}
          <div className="border-t border-slate-200 dark:border-gray-700 pt-6 flex justify-between items-center text-xs text-slate-400">
              <p>{t('Generated by')} {TEAM_NAME} {t('Revenue Intelligence')}</p>
              <p>{t('Page 1 of 1')}</p>
          </div>

        </div>
      </div>
    </div>
  );
};
