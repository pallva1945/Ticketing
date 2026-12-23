import React, { useMemo } from 'react';
import { useLanguage } from '../contexts/LanguageContext';
import type { CRMRecord, GameData } from '../types';
import { crmGameDate, getCRMSeason, normalizeCRMSeason } from '../utils/crmGames';
import { fixtureDay } from '../utils/fixtureEligibility';

interface SeatMapProps {
  season: string;
  games: GameData[];
  crmData: CRMRecord[];
  useNextGame: boolean;
}

// Index each distinct fixture once, not once per ticket on every filter change.
function crmOpponents(rows: CRMRecord[]) {
  const names = new Map<string, Set<string>>();
  const seen = new Set<string>();
  for (const row of rows) {
    const gm = row.gm?.trim();
    if (!gm || !row.gmDateTime) continue;
    const fixture = `${row.season}|${row.gmDateTime}|${gm}`;
    if (seen.has(fixture)) continue;
    seen.add(fixture);
    const key = `${getCRMSeason(row)}|${crmGameDate(row.gmDateTime)}`;
    if (!names.has(key)) names.set(key, new Set());
    names.get(key)!.add(gm);
  }
  return names;
}

export const SeatMap = React.memo(function SeatMap({ season, games, crmData, useNextGame }: SeatMapProps) {
  const { language } = useLanguage();
  const dropdown = season && season !== 'All' ? normalizeCRMSeason(season) : '26-27';
  const names = useMemo(() => crmOpponents(crmData), [crmData]);
  const gameKey = useMemo(() => {
    if (useNextGame || games.length !== 1) return '';
    const game = games[0];
    const year = normalizeCRMSeason(game.season);
    const opponent = game.opponent.trim().toLowerCase();
    if (!opponent) return '';
    const candidates = [...(names.get(`${year}|${fixtureDay(game.date)}`) ?? [])];
    const gm = candidates.find(name => name.toLowerCase() === opponent)
      ?? candidates.find(name => name.toLowerCase().includes(opponent) || opponent.includes(name.toLowerCase()))
      ?? game.opponent.trim(); // Upcoming games can precede CRM ticket rows.
    return `${year}|${gm}`;
  }, [games, names, useNextGame]);

  const day = gameKey && games.length === 1 && gameKey.startsWith('26-27|') ? fixtureDay(games[0].date) : '';
  const src = useMemo(() => {
    const params = new URLSearchParams({ season: dropdown, lang: language });
    if (gameKey) params.set('g', gameKey);
    if (day) params.set('date', day);
    return `/seatmap/index.html?${params}`;
  }, [dropdown, gameKey, day, language]);

  return (
    <iframe
      title="Seat map"
      allow="fullscreen; screen-wake-lock"
      allowFullScreen
      src={src}
      className="block w-full h-[640px] lg:h-[780px] border-0 rounded-xl overflow-hidden bg-[#0b0c0f]"
    />
  );
});
