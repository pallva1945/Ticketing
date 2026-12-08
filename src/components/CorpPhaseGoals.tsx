import React from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import type { CorpPhaseSummary } from '../utils/corpVerticals';

interface CorpPhaseGoalsProps {
  /** Phases from /api/corp/verticals; null when the phase table could not be read. */
  phases: CorpPhaseSummary[] | null | undefined;
  /** Share of the combined Ticketing + GameDay phase goal (1 = combined). */
  share: number;
  tone?: 'dark' | 'light';
}

/** Whole euros, e.g. "€ 2,875,811". */
export const formatPhaseEuro = (value: number) => `€ ${Math.round(value).toLocaleString('en-US')}`;

/**
 * Goal by competition phase (2026/27). Phases not yet reached are shown muted
 * as "If we qualify"; pace still uses goal_to_date from the closed months only.
 */
export const CorpPhaseGoals: React.FC<CorpPhaseGoalsProps> = ({ phases, share, tone = 'light' }) => {
  const { t } = useLanguage();
  const dark = tone === 'dark';
  const heading = dark ? 'text-slate-400' : 'text-gray-500 dark:text-gray-400';
  const strong = dark ? 'text-slate-200' : 'text-gray-700 dark:text-gray-200';
  const muted = dark ? 'text-slate-500' : 'text-gray-400 dark:text-gray-500';
  if (phases === null) return <p data-testid="phase-goals" className={`mt-2 text-[10px] ${dark ? 'text-amber-300' : 'text-amber-700 dark:text-amber-300'}`} role="alert">{t('Goal by phase unavailable')}</p>;
  if (!phases?.length) return null;
  // One phase per row: name · home games on the left (wraps), amount right-aligned (never wraps).
  const group = (contingent: boolean, label: string) => {
    const rows = phases.filter(p => p.contingent === contingent);
    if (!rows.length) return null;
    const tone = contingent ? muted : strong;
    return (
      <div className="min-w-0">
        <p className={`text-[9px] font-semibold uppercase tracking-wide ${contingent ? muted : heading}`}>{t(label)}</p>
        <ul className="mt-0.5 space-y-0.5">
          {rows.map(p => (
            <li key={p.phase} data-phase={p.phase} className={`flex min-w-0 items-baseline justify-between gap-3 text-[10px] leading-tight ${tone}`}>
              <span className="min-w-0 break-words">{t(p.phase)} · {p.home_games} {t(p.home_games === 1 ? 'home game' : 'home games')}</span>
              <span className="shrink-0 whitespace-nowrap text-right tabular-nums">{formatPhaseEuro(p.goal * share)}</span>
            </li>
          ))}
        </ul>
      </div>
    );
  };
  return (
    <div data-testid="phase-goals" className="mt-3 w-full min-w-0 space-y-1.5 overflow-hidden">
      {group(false, 'In play')}
      {group(true, 'If we qualify')}
    </div>
  );
};
