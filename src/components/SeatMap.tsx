import React, { useMemo } from 'react';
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
  const dropdown = season && season !== 'All' ? normalizeCRMSeason(season) : '26-27';
  const names = useMemo(() => crmOpponents(crmData), [crmData]);
  const joined = useMemo(() => {
    if (useNextGame || games.length > 25) return '';
    const keys = new Map<string, string>();
    for (const game of games) {
      const year = normalizeCRMSeason(game.season);
      const opponent = game.opponent.trim().toLowerCase();
      if (!opponent) continue;
      const candidates = [...(names.get(`${year}|${fixtureDay(game.date)}`) ?? [])];
      const gm = candidates.find(name => name.toLowerCase() === opponent)
        ?? candidates.find(name => name.toLowerCase().includes(opponent) || opponent.includes(name.toLowerCase()))
        ?? game.opponent.trim(); // Upcoming games can precede CRM ticket rows.
      keys.set(`${year}|${gm.toLowerCase()}`, `${year}|${gm}`);
    }
    return [...keys.values()].sort().join('\n');
  }, [games, names, useNextGame]);

  const src = useMemo(() => {
    const params = new URLSearchParams({ season: dropdown, embed: '1' });
    if (joined) for (const key of joined.split('\n')) params.append('g', key);
    return `/seatmap/index.html?${params}`;
  }, [dropdown, joined]);

  return (
    <iframe
      title="Seat map"
      src={src}
      className="block w-full h-[640px] lg:h-[780px] border-0 rounded-xl overflow-hidden bg-[#0b0c0f]"
    />
  );
});
