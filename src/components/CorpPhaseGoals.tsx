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
  const muted = dark ? 'text-slate-500' : 'text-gray-400 dark:text-gray-500';
  const strong = dark ? 'text-slate-300' : 'text-gray-600 dark:text-gray-300';
  if (phases === null) return <p data-testid="phase-goals" className={`mt-2 text-[10px] ${dark ? 'text-amber-300' : 'text-amber-700 dark:text-amber-300'}`} role="alert">{t('Goal by phase unavailable')}</p>;
  if (!phases?.length) return null;
  const group = (contingent: boolean) => phases.filter(p => p.contingent === contingent);
  const line = (p: CorpPhaseSummary, first: boolean) => (
    <span key={p.phase} className="whitespace-nowrap">
      {first ? '' : ' · '}{t(p.phase)}: {p.home_games}{first && !p.contingent ? ` ${t('home games')}` : ''} · {formatPhaseEuro(p.goal * share)}
    </span>
  );
  return (
    <div data-testid="phase-goals" className="mt-2 space-y-0.5 text-[10px] leading-tight">
      {group(false).length > 0 && <p className={strong}><span className="font-semibold">{t('In play')}:</span> {group(false).map((p, i) => line(p, i === 0))}</p>}
      {group(true).length > 0 && <p className={muted}><span className="font-semibold">{t('If we qualify')}:</span> {group(true).map((p, i) => line(p, i === 0))}</p>}
    </div>
  );
};
