import React, { useMemo, useState } from 'react';
import { Download, X } from 'lucide-react';
import type { CorpPhaseSummary, CorpVerticalsState } from '../utils/corpVerticals';
import { useLanguage } from '../contexts/LanguageContext';
import { isPreSeason, monthLabelIt, seasonLabel, shortDay, type ReportScope } from '../utils/ticketingBoardReport';

/** A fixture as the dialog lists it. */
export interface ReportFixture { id: string; season: string; league: string; opponent: string; day: string }

interface Props {
  /** Played fixtures of the current season (pre-season excluded), oldest first. */
  played: ReportFixture[];
  season: string | null;
  /** Every fixture with a day; earlier-season played ones are offered for exclusion. */
  all: ReportFixture[];
  asOf: string;
  corpVerticals: CorpVerticalsState;
  /** Builds and prints the report; returns false when the pop-up was blocked. Throws with a message on bad scope. */
  print: (scope: ReportScope, excluded: string[], phases: CorpPhaseSummary[] | null) => boolean;
  onClose: () => void;
}

type Kind = ReportScope['kind'];

/** Asks YTD / month / game and which earlier games to leave out, then prints a two-page board report. */
export default function BoardReportDialog({ played, season, all, asOf, corpVerticals, print, onClose }: Props) {
  const { t, language } = useLanguage();
  const months = useMemo(() => [...new Set(played.map(g => g.day.slice(0, 7)))], [played]);
  const [kind, setKind] = useState<Kind>('ytd');
  const [month, setMonth] = useState(months[months.length - 1] ?? '');
  const [gameId, setGameId] = useState(played[played.length - 1]?.id ?? '');
  const [excluded, setExcluded] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Earlier-season games that feed the comparison averages (newest season first).
  const earlier = useMemo(() => all
    .filter(g => g.day && g.day < asOf && g.season !== season && !isPreSeason(g.league))
    .sort((a, b) => b.season.localeCompare(a.season) || a.day.localeCompare(b.day)), [all, asOf, season]);
  const earlierSeasons = [...new Set(earlier.map(g => g.season))];

  const goalsLoading = corpVerticals.status === 'loading';
  const phases = corpVerticals.status === 'ok' ? corpVerticals.data.phases : null;

  const download = () => {
    setError(null);
    const scope: ReportScope = kind === 'ytd' ? { kind } : kind === 'month' ? { kind, month } : { kind, gameId };
    try {
      if (!print(scope, excluded, phases)) {
        setError(t('Please allow pop-ups to save the report as a PDF.'));
        return;
      }
      onClose();
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const tab = (value: Kind, label: string) => (
    <button type="button" onClick={() => setKind(value)}
      className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold transition-colors ${kind === value ? 'bg-red-600 text-white' : 'bg-gray-100 text-gray-700 hover:bg-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:hover:bg-gray-700'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-labelledby="ticketing-report-title" onClick={e => e.stopPropagation()}
        className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl border border-gray-200 bg-white shadow-xl dark:border-gray-700 dark:bg-gray-900">
        <div className="flex items-center justify-between border-b border-gray-200 px-5 py-4 dark:border-gray-700">
          <h2 id="ticketing-report-title" className="text-lg font-bold text-gray-900 dark:text-white">{t('Download report')}</h2>
          <button type="button" onClick={onClose} aria-label={t('Close')} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-200"><X size={18} /></button>
        </div>

        <div className="space-y-5 overflow-y-auto px-5 py-4">
          {!played.length ? (
            <p className="text-sm text-gray-600 dark:text-gray-400">{t('No games played yet this season.')}</p>
          ) : (
            <>
              <div>
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-gray-500">{t('Period')}</p>
                <div className="flex gap-2">{tab('ytd', 'YTD')}{tab('month', t('Monthly'))}{tab('game', t('Game'))}</div>
                {kind === 'month' && (
                  <select value={month} onChange={e => setMonth(e.target.value)}
                    className="mt-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
                    {months.map(m => <option key={m} value={m}>{monthLabelIt(m)}</option>)}
                  </select>
                )}
                {kind === 'game' && (
                  <select value={gameId} onChange={e => setGameId(e.target.value)}
                    className="mt-3 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm dark:border-gray-600 dark:bg-gray-800 dark:text-white">
                    {played.map(g => <option key={g.id} value={g.id}>{shortDay(g.day)} · {g.opponent} · {g.league}</option>)}
                  </select>
                )}
                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                  {t('Played games of')} {season ? seasonLabel(season) : ''} · {language==='it'?'Anche per i mesi non chiusi. Seleziona “Salva come PDF” nella finestra di stampa.':'Includes open months. Choose “Save as PDF” in the print window.'}
                </p>
              </div>

              <div>
                <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500">{t('Leave out of comparisons')}</p>
                <p className="mb-2 text-xs text-gray-500 dark:text-gray-400">{t('Ticked earlier-season games are left out of every average they would enter.')}</p>
                <div className="max-h-56 space-y-3 overflow-y-auto rounded-lg border border-gray-200 p-3 dark:border-gray-700">
                  {earlierSeasons.map(s => (
                    <div key={s}>
                      <p className="mb-1 text-xs font-bold text-gray-700 dark:text-gray-300">{seasonLabel(s)}</p>
                      <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                        {earlier.filter(g => g.season === s).map(g => (
                          <label key={g.id} className="flex items-center gap-2 text-xs text-gray-700 dark:text-gray-300">
                            <input type="checkbox" checked={excluded.includes(g.id)} className="accent-red-600"
                              onChange={e => setExcluded(prev => e.target.checked ? [...prev, g.id] : prev.filter(id => id !== g.id))} />
                            {shortDay(g.day)} · {g.opponent} <span className="text-gray-400">{g.league}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {corpVerticals.status === 'error' && (
                <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-900/30 dark:text-amber-300">
                  {t('Goals could not be read from the books; the report will show them as unavailable.')}
                </p>
              )}
              {error && <p className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 dark:bg-red-900/30 dark:text-red-300">{error}</p>}
            </>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-gray-200 px-5 py-3 dark:border-gray-700">
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-medium text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800">{t('Cancel')}</button>
          <button type="button" onClick={download} disabled={!played.length || goalsLoading}
            className="flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-50">
            <Download size={16} /> {goalsLoading ? t('Loading goals…') : t('Download')}
          </button>
        </div>
      </div>
    </div>
  );
}
