import React, { useMemo } from 'react';
import type { GameData } from '../types';
import type { CorpVerticalsState } from '../utils/corpVerticals';
import { buildTicketingReport, gameFigures, reportableGames } from '../utils/ticketingBoardReport';
import { printTicketingReport } from './ticketingReportHtml';
import BoardReportDialog from './BoardReportDialog';

interface Props { games: GameData[]; asOf: string; corpVerticals: CorpVerticalsState; onClose: () => void }

/** Ticketing board report (Ticketing Report + Fix Capacity & Gameday). */
export default function TicketingReportDialog({ games, asOf, corpVerticals, onClose }: Props) {
  const { season, played } = useMemo(() => reportableGames(games, asOf), [games, asOf]);
  const all = useMemo(() => games.map(gameFigures).filter(g => g.day), [games]);
  return <BoardReportDialog played={played} season={season} all={all} asOf={asOf} corpVerticals={corpVerticals} onClose={onClose}
    print={(scope, excluded, phases) => printTicketingReport(buildTicketingReport({ games, asOf, scope, excluded, phases }))} />;
}
