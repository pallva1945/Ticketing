import React from 'react';
import { Target, TrendingUp, AlertTriangle } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { compareRevenueForecast } from '../utils/revenueForecast';

interface PacingWidgetProps {
  currentRevenue: number;
  seasonTarget: number;
  gamesPlayed: number;
  totalGamesInSeason: number; // Guaranteed season revenue fixtures, including BCL/friendly where applicable
  projectedRevenue?: number | null; // Explicit summed forecast; null means insufficient data.
  goalUnavailable?: boolean; // 2026/27 goal could not be read from the management books
  goalLoading?: boolean; // 2026/27 goal is still being read from the management books
  /** 2026/27: last closed month in the books ("November 2026"); the figures above cover only those months. */
  cutoffLabel?: string | null;
  /** Live figure including the open month: shown for information, never compared with the goal. */
  liveFigure?: { revenue: number; games: number; openMonth: string } | null;
  /** 2026/27: goal by competition phase (information only; pace uses the closed months). */
  phaseGoals?: React.ReactNode;
  /**
   * 2026/27 books rule (unfiltered page): pace = current ÷ goal to date − 1, projection =
   * in-play target × (1 + pace), compared with the in-play target. Qualification phases
   * not yet reached are shown apart as "If we qualify".
   */
  booksPace?: { goalToDate: number; inPlayTarget: number; ifQualify: number | null } | null;
  /** The figure covers only part of the goal's revenue (e.g. single-game tickets): show it without any goal comparison. */
  goalAppliesToTotalView?: boolean;
}

export const PacingWidget: React.FC<PacingWidgetProps> = ({ 
  currentRevenue, 
  seasonTarget = 4800000, // €4.8M Target
  gamesPlayed,
  totalGamesInSeason = 15,
  projectedRevenue: suppliedProjection,
  goalUnavailable = false,
  goalLoading = false,
  cutoffLabel = null,
  liveFigure = null,
  phaseGoals = null,
  booksPace = null,
  goalAppliesToTotalView = false,
}) => {
  const { t } = useLanguage();
  const currency = (value: number) => `€${value.toLocaleString('en-GB', { maximumFractionDigits: 0 })}`;
  const cutoff = cutoffLabel ? <p className="mt-1 text-[10px] text-slate-500">{t('through')} {cutoffLabel}</p> : null;
  const live = liveFigure ? <p className="mt-1 text-[10px] text-slate-500">{t('Live, includes')} {liveFigure.openMonth} ({t('not closed')}): {currency(liveFigure.revenue)} · {liveFigure.games} {t('games')} — {t('not compared with the goal')}</p> : null;
  if (goalUnavailable) return <div className="h-full rounded-xl border border-slate-700 bg-slate-900 p-5 text-white shadow-lg">
    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">{t('Season Target (Budget)')}</h3>
    {gamesPlayed > 0 && <p className="mt-2 text-2xl font-bold">{currency(currentRevenue)}</p>}
    <p role="alert" className="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/60 bg-amber-500/15 p-2 text-xs text-amber-300">
      <AlertTriangle size={14} className="mt-0.5 shrink-0" />
      {goalLoading ? t('Loading the goal from the management books…') : t('Goal unavailable: the management books could not be read.')}
    </p>
    <p className="mt-2 text-xs text-slate-400">{gamesPlayed} / {totalGamesInSeason} {t('Games Played')}</p>
    {cutoff}{live}{phaseGoals}
  </div>;
  if (goalAppliesToTotalView) return <div className="h-full rounded-xl border border-slate-700 bg-slate-900 p-5 text-white shadow-lg">
    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">{t('Season Target (Budget)')}</h3>
    <p className="mt-2 text-2xl font-bold">{currency(currentRevenue)}</p>
    <p data-testid="goal-total-view" className="mt-2 text-xs text-slate-500">{t('Goal applies to Total view')}</p>
    <p className="mt-2 text-xs text-slate-400">{gamesPlayed} / {totalGamesInSeason} {t('Games Played')}</p>
    {cutoff}{live}
  </div>;
  if (seasonTarget <= 0 || totalGamesInSeason <= 0) return <div className="h-full rounded-xl border border-slate-700 bg-slate-900 p-5 text-white shadow-lg">
    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">{t('Season Target (Budget)')}</h3>
    <p className="mt-3 text-sm text-slate-400">{t('No target configured for the selected competitions.')}</p>
  </div>;
  if (gamesPlayed === 0 || (suppliedProjection === null && !(booksPace && booksPace.goalToDate > 0 && booksPace.inPlayTarget > 0))) return <div className="h-full rounded-xl border border-slate-700 bg-slate-900 p-5 text-white shadow-lg">
    <h3 className="text-xs font-bold uppercase tracking-widest text-slate-400">{t('Season Target (Budget)')}</h3>
    <p className="mt-2 text-2xl font-bold">{gamesPlayed > 0 ? `${currency(currentRevenue)} / ` : ''}{currency(seasonTarget)}</p>
    <p className="mt-3 text-sm text-slate-400">{t(gamesPlayed === 0 ? 'No games played yet. Projection unavailable.' : 'Projection unavailable until every selected competition has completed-game data.')}</p>
    <p className="mt-2 text-xs text-slate-400">{gamesPlayed} / {totalGamesInSeason} {t('Games Played')}</p>
    {cutoff}{live}{phaseGoals}
  </div>;
  const inPlay = booksPace && booksPace.goalToDate > 0 && booksPace.inPlayTarget > 0 ? booksPace : null;
  const pacePct = inPlay ? (currentRevenue / inPlay.goalToDate - 1) * 100 : null;
  if (inPlay) seasonTarget = inPlay.inPlayTarget;
  const progress = Math.min((currentRevenue / seasonTarget) * 100, 100);
  const projectedRevenue = inPlay && pacePct !== null
    ? Math.round(inPlay.inPlayTarget * (1 + pacePct / 100) * 100) / 100
    : suppliedProjection ?? (currentRevenue / gamesPlayed) * totalGamesInSeason;
  const qualifyText = inPlay?.ifQualify ? <span data-testid="if-qualify" className="text-slate-500">{t('If we qualify')}: + {currency(inPlay.ifQualify)}</span> : null;
  // The phase list and the qualification upside sit behind one closed line, to keep the card short.
  const breakdown = phaseGoals
    ? <details className="mt-2 text-[10px] text-slate-500">
        <summary className="cursor-pointer select-none hover:text-slate-300">{t('Goal by phase')}{qualifyText && <> · {qualifyText}</>}</summary>
        {phaseGoals}
      </details>
    : qualifyText && <p className="mt-1 text-[10px]">{qualifyText}</p>;
  const projectedProgress = Math.min((projectedRevenue / seasonTarget) * 100, 100);
  
  const isOnTrack = projectedRevenue >= seasonTarget;
  const variance = projectedRevenue - seasonTarget;
  const forecast = compareRevenueForecast(projectedRevenue, seasonTarget);

  return (
    <div className="bg-slate-900 rounded-xl p-5 text-white shadow-lg border border-slate-700 relative overflow-hidden h-full flex flex-col justify-center">
      {/* Background Pulse for urgency if off track */}
      {!isOnTrack && <div className="absolute top-0 right-0 w-20 h-20 bg-red-600/20 blur-3xl rounded-full"></div>}
      
      <div className="flex flex-wrap justify-between items-start gap-3 mb-4 z-10">
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2">
            <Target size={14} /> Season Target (Budget)
          </h3>
          <div className="flex items-baseline gap-2 mt-1">
             <span className="text-2xl font-bold text-white">{currency(currentRevenue)}</span>
             <span className="text-sm text-slate-400">/ {currency(seasonTarget)}</span>
          </div>
          {pacePct !== null && Math.abs(pacePct - (forecast.percent ?? Number.NaN)) >= 0.05 && <p className={`mt-0.5 text-[10px] font-semibold ${pacePct >= 0 ? 'text-green-400' : 'text-red-400'}`}>{t('YTD Pace')}: {pacePct >= 0 ? '+' : ''}{pacePct.toFixed(1)}%</p>}
        </div>
        <div className={`ml-auto px-2 py-1 rounded text-right border ${isOnTrack ? 'bg-green-500/20 border-green-500 text-green-400' : 'bg-red-500/20 border-red-500 text-red-400'}`}>
            <p className="text-[9px] font-bold uppercase">{t('Forecast vs Target')}</p>
            <p className="text-lg font-bold">{forecast.percent === null ? '—' : `${forecast.percent >= 0 ? '+' : ''}${forecast.percent.toFixed(1)}%`}</p>
            <p className="text-[9px] text-slate-400">{t('Projected Revenue')}</p>
            <p className="text-sm font-semibold">{currency(projectedRevenue)}</p>
        </div>
      </div>

      <div className="relative h-3 bg-slate-800 rounded-full overflow-hidden mb-2">
        {/* Current Progress */}
        <div 
            className="absolute top-0 left-0 h-full bg-blue-600 transition-all duration-1000 ease-out z-20"
            style={{ width: `${progress}%` }}
        ></div>
        
        {/* Projected Ghost Bar */}
        <div 
            className={`absolute top-0 left-0 h-full transition-all duration-1000 ease-out z-10 opacity-30 ${isOnTrack ? 'bg-green-400' : 'bg-red-500'}`}
            style={{ width: `${projectedProgress}%` }}
        ></div>
      </div>

      <div className="flex justify-between items-center text-[10px] font-medium z-10">
         <span className="text-slate-400">{gamesPlayed} / {totalGamesInSeason} {t('Games Played')}{cutoffLabel ? <span className="text-slate-500"> · {t('through')} {cutoffLabel}</span> : null}</span>
         <span className={`${isOnTrack ? 'text-green-400' : 'text-red-400'} flex items-center gap-1`}>
            {isOnTrack ? <TrendingUp size={12} /> : <AlertTriangle size={12} />}
            {variance >= 0 ? '+' : '-'}€{(Math.abs(variance)/1000).toFixed(0)}k {t('vs season target')}
         </span>
      </div>
      {live}{breakdown}
    </div>
  );
};