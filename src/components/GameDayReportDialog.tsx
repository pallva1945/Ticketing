import React, { useMemo } from 'react';
import type { GameDayData } from '../types';
import type { CorpVerticalsState } from '../utils/corpVerticals';
import { buildGameDayReport, gameDayFigures, reportableGameDayGames } from '../utils/gameDayBoardReport';
import { printGameDayReport } from './gameDayReportHtml';
import BoardReportDialog from './BoardReportDialog';

interface Props { games: GameDayData[]; asOf: string; corpVerticals: CorpVerticalsState; onClose: () => void }

/** GameDay board report (GameDay Report + Flussi GameDay). */
export default function GameDayReportDialog({ games, asOf, corpVerticals, onClose }: Props) {
  const { season, played } = useMemo(() => reportableGameDayGames(games, asOf), [games, asOf]);
  const all = useMemo(() => games.map(gameDayFigures).filter(g => g.day), [games]);
  return <BoardReportDialog played={played} season={season} all={all} asOf={asOf} corpVerticals={corpVerticals} onClose={onClose}
    print={(scope, excluded, phases) => printGameDayReport(buildGameDayReport({ games, asOf, scope, excluded, phases }))} />;
}
