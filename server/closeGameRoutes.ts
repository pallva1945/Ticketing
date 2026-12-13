import type express from 'express';
import crypto from 'node:crypto';
import { fetchTicketingFromBigQuery, fetchExtendedDbLiveRows, fetchCorpPhaseGoals } from '../src/services/bigQueryService';
import { summarisePhaseGoals, type CorpPhaseSummary } from '../src/utils/corpVerticals';
import { romeDay } from '../src/utils/fixtureEligibility';
import { getClosedGame, recordClosedGame } from './db.js';
import { buildClosedGameReport, CloseGameError, postPdfToSlack, renderPdf, slackLabels } from './closeGameReport.js';

/**
 * POST /api/ticketing/close-game — called by the Ticketing DataBase sheet when a game is closed.
 * Shared secret (header X-Close-Game-Secret = Secret CLOSE_GAME_SECRET), no user session.
 * Reads the game live from the sheet (extended_db), builds the Game report, renders the PDF and
 * posts it to Slack, all inside the request. Never logs the secret or row contents.
 */
export interface CloseGameDeps {
  secret: () => string | undefined;
  slack: () => { token?: string; channel?: string };
  loadLiveRows: (gameId: string) => Promise<any[]>;
  loadFinalRows: () => Promise<any[]>;
  loadPhases: () => Promise<CorpPhaseSummary[] | null>;
  renderPdf: (html: string) => Promise<Buffer>;
  postToSlack: typeof postPdfToSlack;
  getPosted: (gameId: string) => Promise<{ slack_ts: string | null } | null>;
  recordPosted: (gameId: string, slackTs: string | null) => Promise<void>;
  today: () => string;
}

export const defaultCloseGameDeps: CloseGameDeps = {
  secret: () => process.env.CLOSE_GAME_SECRET || undefined,
  slack: () => ({ token: process.env.SLACK_BOT_TOKEN || undefined, channel: process.env.SLACK_TICKETING_CHANNEL || undefined }),
  loadLiveRows: fetchExtendedDbLiveRows,
  loadFinalRows: async () => {
    const result = await fetchTicketingFromBigQuery();
    if (!result.success) throw new CloseGameError(502, 'final_read_failed', 'The ticketing history (extended_db_final) could not be read.');
    return result.rawRows || [];
  },
  // Same reader and summary as /api/corp/verticals; unavailable goals print as unavailable, as in the browser.
  loadPhases: async () => {
    try { return summarisePhaseGoals(await fetchCorpPhaseGoals()); } catch (error: any) {
      console.error('[close-game] phase goals unavailable:', error?.code || error?.name || 'error');
      return null;
    }
  },
  renderPdf,
  postToSlack: postPdfToSlack,
  getPosted: getClosedGame,
  recordPosted: recordClosedGame,
  today: () => romeDay(),
};

const sameSecret = (given: string, expected: string) => {
  const a = crypto.createHash('sha256').update(given).digest();
  const b = crypto.createHash('sha256').update(expected).digest();
  return crypto.timingSafeEqual(a, b);
};

export function registerCloseGameRoutes(app: express.Application, deps: CloseGameDeps = defaultCloseGameDeps) {
  let busy = false;

  app.post('/api/ticketing/close-game', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const expected = deps.secret();
    if (!expected) return res.status(503).json({ ok: false, error: 'close_game_not_configured' });
    const given = req.get('x-close-game-secret');
    if (!given || !sameSecret(given, expected)) return res.status(401).json({ ok: false, error: 'unauthorized' });

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const gameId = typeof body.game_id === 'string' ? body.game_id.trim() : '';
    if (!gameId || gameId.length > 200) return res.status(400).json({ ok: false, error: 'game_id_required' });
    const dryRun = body.dry_run === true;
    const force = body.force === true;

    if (busy) return res.status(429).json({ ok: false, error: 'busy', message: 'Another report is being built. Retry in a minute.' });
    busy = true;
    try {
      if (!dryRun && !force) {
        const previous = await deps.getPosted(gameId);
        if (previous) return res.json({ ok: true, game_id: gameId, posted: false, already_posted: true, slack_ts: previous.slack_ts });
      }
      const slack = deps.slack();
      if (!dryRun && (!slack.token || !slack.channel)) return res.status(503).json({ ok: false, error: 'slack_not_configured' });

      // The closed game must come from the live sheet: never fall back to the stale copy.
      let liveRows: any[];
      try {
        liveRows = await deps.loadLiveRows(gameId);
      } catch (error: any) {
        console.error('[close-game] live sheet read failed:', error?.code || error?.name || 'error');
        return res.status(502).json({ ok: false, game_id: gameId, error: error?.code === 'sheet_not_shared' ? 'sheet_not_shared' : 'live_read_failed', message: error?.message || 'The live sheet could not be read.' });
      }
      if (!liveRows.length) return res.status(404).json({ ok: false, game_id: gameId, error: 'game_not_found', message: 'No row with this Game_ID in the Ticketing DataBase sheet.' });

      const [finalRows, phases] = await Promise.all([deps.loadFinalRows(), deps.loadPhases()]);
      const built = buildClosedGameReport({ gameId, finalRows, liveRows, phases, today: deps.today() });
      const pdf = await deps.renderPdf(built.html);
      const labels = slackLabels(built.game);

      if (dryRun) {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${labels.fileName}"`);
        return res.send(pdf);
      }
      const slackTs = await deps.postToSlack({ token: slack.token!, channel: slack.channel!, pdf, fileName: labels.fileName, text: labels.text });
      try {
        await deps.recordPosted(gameId, slackTs);
      } catch (error: any) {
        // Posted but not remembered: say so, so a repeat is a conscious choice.
        console.error('[close-game] could not record the posted game:', error?.code || error?.name || 'error');
        return res.json({ ok: true, game_id: gameId, posted: true, slack_ts: slackTs, recorded: false });
      }
      return res.json({ ok: true, game_id: gameId, posted: true, slack_ts: slackTs });
    } catch (error: any) {
      const status = error instanceof CloseGameError ? error.status : 500;
      console.error('[close-game] failed:', error instanceof CloseGameError ? error.code : (error?.code || error?.name || 'error'));
      return res.status(status).json({ ok: false, game_id: gameId, error: error instanceof CloseGameError ? error.code : 'report_failed', message: error instanceof CloseGameError ? error.message : 'The report could not be built.' });
    } finally {
      busy = false;
    }
  });
}
