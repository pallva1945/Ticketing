import React from 'react';
import { AlertTriangle, Target, TrendingUp } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { formatEuro } from '../utils/currency';
import { formatCutoffMonth } from '../utils/corpVerticals';
import type { BopsPace } from '../utils/bopsPace';

const pct = (v: number | null) => (v === null ? '—' : `${(v * 100).toFixed(1)}%`);
const MONTH = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/**
 * BOps pace from the books, in the Revenue Center pace-card style: closed months only,
 * green at or above the goal to date, red only when behind.
 */
export function BOpsPaceCard({ pace, closedThrough }: { pace: BopsPace; closedThrough: string | null }) {
  const { t } = useLanguage();
  const good = pace.ahead;
  const tone = good ? 'text-green-400' : 'text-red-400';
  const seasonFill = Math.min((pace.pctOfSeason ?? 0) * 100, 100);
  const paceTick = Math.min((pace.paceOfSeason ?? 0) * 100, 100);
  const maxMonth = Math.max(1, ...pace.months.flatMap(m => [m.goal, m.earned]));

  return (
    <div data-testid="bops-pace" className="bg-slate-900 rounded-xl p-5 text-white shadow-lg border border-slate-700 relative overflow-hidden">
      {!good && <div className="absolute top-0 right-0 w-20 h-20 bg-red-600/20 blur-3xl rounded-full" />}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 relative">
        {/* Year to date vs goal to date (same closed months) */}
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-2"><Target size={14} /> {t('Year to date vs budget')}</h3>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold">{formatEuro(pace.earnedToDate)}</span>
            <span className="text-sm text-slate-400">/ {formatEuro(pace.goalToDate)} {t('goal to date')}</span>
          </div>
          <div className={`mt-3 inline-flex items-center gap-2 px-2 py-1 rounded border ${good ? 'bg-green-500/20 border-green-500' : 'bg-red-500/20 border-red-500'} ${tone}`}>
            {good ? <TrendingUp size={14} /> : <AlertTriangle size={14} />}
            <span className="text-xs font-bold uppercase">{good ? t('Ahead of budget') : t('Behind budget')}</span>
          </div>
          <p className={`mt-2 text-sm font-semibold ${tone}`}>
            {pace.diff >= 0 ? '+' : '−'}{formatEuro(Math.abs(pace.diff))} · {pct(pace.pctOfGoal)} {t('of goal to date')}
          </p>
          {closedThrough && <p className="mt-1 text-[10px] text-slate-500">{t('Books, closed months')} · {t('through')} {formatCutoffMonth(closedThrough)}</p>}
        </div>

        {/* Season progress with the pace tick */}
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">{t('Season goal')}</h3>
          <div className="flex items-baseline gap-2 mt-1">
            <span className="text-2xl font-bold">{pct(pace.pctOfSeason)}</span>
            <span className="text-sm text-slate-400">{t('of')} {formatEuro(pace.seasonGoal)}</span>
          </div>
          <div className="relative h-3 bg-slate-800 rounded-full mt-3">
            <div className={`absolute top-0 left-0 h-full rounded-full ${good ? 'bg-green-500' : 'bg-red-500'}`} style={{ width: `${seasonFill}%` }} />
            <div className="absolute -top-1 h-5 w-0.5 bg-white" style={{ left: `${paceTick}%` }} title={t('Pace')} />
          </div>
          <div className="flex justify-between mt-1.5 text-[10px] text-slate-400">
            <span>{t('Earned')} {formatEuro(pace.earnedToDate)}</span>
            <span>{t('Pace')} {formatEuro(pace.goalToDate)} ({pct(pace.paceOfSeason)})</span>
          </div>
          <p className="mt-1 text-[10px] text-slate-500">{t('Still to earn')}: {formatEuro(Math.max(0, pace.seasonGoal - pace.earnedToDate))}</p>
        </div>

        {/* Month by month: earned vs monthly goal */}
        <div>
          <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">{t('Month vs monthly goal')}</h3>
          <div className="mt-2 space-y-2">
            {pace.months.map(m => (
              <div key={m.period}>
                <div className="flex justify-between text-[11px]">
                  <span className="text-slate-300">{t(MONTH[Number(m.period.slice(5, 7)) - 1])}</span>
                  <span className={m.ahead ? 'text-green-400' : 'text-red-400'}>{formatEuro(m.earned)} <span className="text-slate-500">/ {formatEuro(m.goal)}</span></span>
                </div>
                <div className="relative h-2 bg-slate-800 rounded-full mt-0.5">
                  <div className={`absolute top-0 left-0 h-full rounded-full ${m.ahead ? 'bg-green-500' : 'bg-red-500'}`} style={{ width: `${(m.earned / maxMonth) * 100}%` }} />
                  <div className="absolute -top-0.5 h-3 w-0.5 bg-slate-300" style={{ left: `${Math.min((m.goal / maxMonth) * 100, 99.5)}%` }} />
                </div>
              </div>
            ))}
            {!pace.months.length && <p className="text-xs text-slate-500">{t('No closed months yet')}</p>}
          </div>
        </div>
      </div>
    </div>
  );
}
