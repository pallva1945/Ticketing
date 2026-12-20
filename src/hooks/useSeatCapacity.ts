import { useEffect, useMemo, useState } from 'react';
import type { GameData } from '../types';
import { byFixture, withCapacity, type SeatCapacity } from '../config/arenaSeats';

// Only sales are hydrated from browser storage. Rule changes must reach an open dashboard too.
export function useSeatCapacity(raw: GameData[]) {
  const [games, setGames] = useState<SeatCapacity[]>([]);
  const [failed, setFailed] = useState(false);
  const needed = raw.some((g) => /^26[-/]27$/.test(g.season));
  useEffect(() => {
    if (!needed) return;
    const controller = new AbortController();
    const load = async () => {
      try {
        const res = await fetch('/api/seat-capacity?season=26-27', {
          credentials: 'include',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error();
        const data = await res.json();
        if (!Array.isArray(data) || !data.length) throw new Error();
        setGames(data);
        setFailed(false);
      } catch {
        if (!controller.signal.aborted) {
          setGames([]);
          setFailed(true);
        }
      }
    };
    void load();
    const timer = window.setInterval(load, 600000);
    return () => {
      clearInterval(timer);
      controller.abort();
    };
  }, [needed]);
  const data = useMemo(() => {
    const lookup = byFixture(games);
    return raw.map((game) => withCapacity(game, lookup));
  }, [raw, games]);
  return { data, failed, loading: needed && !failed && !games.length };
}
