import {seatCapacity} from './seatCapacity';
import type express from 'express';
import { fetchTicketingFromBigQuery, fetchExtendedDbLiveRows, fetchCorpPhaseGoals, isGameClosedInSheet } from '../src/services/bigQueryService';
import { summarisePhaseGoals, type CorpPhaseSummary } from '../src/utils/corpVerticals';
import { romeDay } from '../src/utils/fixtureEligibility';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getPostedChannels, recordChannelPost, recordClosedGame } from './db.js';
import { createRateLimit } from './xshopWebhook.js';
import { buildClosedGameReport, CloseGameError, postPdfToSlack, renderPdf, slackLabels } from './closeGameReport.js';

/**
 * POST /api/ticketing/close-game — called by the Ticketing DataBase sheet when a game is closed.
 * No password: the game must be recorded in the sheet's "Partite chiuse" tab (read live), calls are
 * rate-limited per IP, and each game is posted to Slack at most once per channel.
 * dry_run (returns the PDF) and test_channel are only for a logged-in admin or the server itself.
 * Reads the game live from the sheet (extended_db), builds the Game report, renders the PDF and
 * posts it to every destination channel, all inside the request. Never logs tokens or row contents.
 */

/** #ticketing and #elt. */
export const DEFAULT_REPORT_CHANNELS = ['C089ABRL5BK', 'C086MT5UB6X'];
export const CLOSE_GAME_RATE = { windowMs: 60_000, max: 10 };
const SLACK_ID = /^[CDGUW][A-Z0-9]{6,20}$/;

export function reportChannels(env: string | undefined = process.env.SLACK_REPORT_CHANNELS): string[] {
  const list = (env || '').split(',').map(s => s.trim()).filter(Boolean);
  return [...new Set(list.length ? list : DEFAULT_REPORT_CHANNELS)];
}

export interface CloseGameDeps {
  capacity?: typeof seatCapacity;
  slackToken: () => string | undefined;
  channels: () => string[];
  isClosed: (gameId: string) => Promise<boolean>;
  isPrivileged: (req: express.Request) => Promise<boolean>;
  loadLiveRows: (gameId: string) => Promise<any[]>;
  loadFinalRows: () => Promise<any[]>;
  loadPhases: () => Promise<CorpPhaseSummary[] | null>;
  renderPdf: (html: string) => Promise<Buffer>;
  postToSlack: typeof postPdfToSlack;
  getPostedChannels: (gameId: string) => Promise<Map<string, string | null>>;
  recordChannel: (gameId: string, channel: string, slackTs: string | null) => Promise<void>;
  recordGame: (gameId: string, slackTs: string | null) => Promise<void>;
  today: () => string;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
/** A request from this server itself: loopback socket and no proxy headers (the preview and the
 *  published app always arrive through a proxy that adds them). */
export function isLocalRequest(req: express.Request): boolean {
  const h = req.headers;
  if (h['x-forwarded-for'] || h['x-forwarded-host'] || h['x-forwarded-proto'] || h['x-real-ip'] || h['forwarded']) return false;
  return LOOPBACK.has(req.socket?.remoteAddress || '');
}

/** Logged-in admin (role checked in the database on every request). */
async function isAdminSession(req: express.Request): Promise<boolean> {
  const session = authenticateUser(req);
  if (!session?.email) return false;
  const user = await getUserByEmail(String(session.email)).catch(() => null);
  if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date())) return false;
  return user.role === 'admin';
}

export const defaultCloseGameDeps: CloseGameDeps = {
  capacity: seatCapacity,
  slackToken: () => process.env.SLACK_BOT_TOKEN || undefined,
  channels: () => reportChannels(),
  isClosed: isGameClosedInSheet,
  isPrivileged: async req => isLocalRequest(req) || isAdminSession(req),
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
  getPostedChannels,
  recordChannel: recordChannelPost,
  recordGame: recordClosedGame,
  today: () => romeDay(),
};

type ChannelResult = { channel: string; ok: boolean; slack_ts?: string | null; error?: string; already_posted?: boolean };

export function registerCloseGameRoutes(app: express.Application, deps: CloseGameDeps = defaultCloseGameDeps, rate = CLOSE_GAME_RATE) {
  let busy = false;
  const limit = createRateLimit(rate);

  // One line per call (also for 429 from the rate limit): game_id and answer code only, no personal data.
  const logCall: express.RequestHandler = (req, res, next) => {
    const rawId = req.body && typeof req.body === 'object' ? req.body.game_id : undefined;
    const gameId = typeof rawId === 'string' ? rawId.trim().slice(0, 200) : '';
    let answer = '';
    const json = res.json.bind(res);
    res.json = (body: any) => {
      if (body && typeof body === 'object') {
        answer = body.error || (body.already_posted ? 'already_posted' : body.ok === true ? 'posted' : Array.isArray(body.channels) ? 'slack_failed' : '');
        if (Array.isArray(body.channels)) answer += ` channels=${body.channels.map((c: any) => `${c.channel}:${c.ok ? 'ok' : 'failed'}`).join(',')}`;
        if (body.test_channel) answer += ' (test_channel, not recorded)';
      }
      return json(body);
    };
    res.on('finish', () => {
      const code = answer || (res.statusCode === 429 ? 'rate_limited' : String(res.getHeader('content-type') || '').startsWith('application/pdf') ? 'dry_run_pdf' : '');
      console.log(`[close-game] game_id=${JSON.stringify(gameId)} -> ${res.statusCode}${code ? ' ' + code : ''}`);
    });
    next();
  };

  app.post('/api/ticketing/close-game', logCall, limit, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const gameId = typeof body.game_id === 'string' ? body.game_id.trim() : '';
    if (!gameId || gameId.length > 200) return res.status(400).json({ ok: false, error: 'game_id_required' });
    const dryRun = body.dry_run === true;
    const force = body.force === true;
    const testChannel = typeof body.test_channel === 'string' && body.test_channel.trim() ? body.test_channel.trim() : null;
    if (testChannel && !SLACK_ID.test(testChannel)) return res.status(400).json({ ok: false, error: 'bad_test_channel' });
    if ((dryRun || testChannel) && !(await deps.isPrivileged(req).catch(() => false))) {
      return res.status(403).json({ ok: false, error: dryRun ? 'dry_run_not_allowed' : 'test_channel_not_allowed' });
    }

    if (busy) return res.status(429).json({ ok: false, error: 'busy', message: 'Another report is being built. Retry in a minute.' });
    busy = true;
    try {
      // The sheet decides: only games recorded in "Partite chiuse" are reported.
      let closed: boolean;
      try {
        closed = await deps.isClosed(gameId);
      } catch (error: any) {
        console.error('[close-game] closed-games read failed:', error?.code || error?.name || 'error');
        return res.status(502).json({ ok: false, game_id: gameId, error: 'closed_read_failed', message: error?.message || 'The "Partite chiuse" tab could not be read.' });
      }
      if (!closed) return res.status(403).json({ ok: false, game_id: gameId, error: 'game_not_closed' });

      // Destinations: test_channel replaces the list and is never recorded.
      const targets = testChannel ? [testChannel] : deps.channels();
      let toPost = targets;
      let done = new Map<string, string | null>();
      if (!dryRun && !testChannel) {
        done = await deps.getPostedChannels(gameId);
        const pending = targets.filter(c => !done.has(c));
        if (!pending.length && !force) {
          return res.json({ ok: true, game_id: gameId, posted: false, already_posted: true,
            channels: targets.map(c => ({ channel: c, ok: true, already_posted: true, slack_ts: done.get(c) ?? null })) });
        }
        // A partial send retries only the channels that failed; force on a complete send reposts everywhere.
        toPost = pending.length ? pending : targets;
      }
      const token = deps.slackToken();
      if (!dryRun && !token) return res.status(503).json({ ok: false, error: 'slack_not_configured' });

      // The closed game must come from the live sheet: never fall back to the stale copy.
      let liveRows: any[];
      try {
        liveRows = await deps.loadLiveRows(gameId);
      } catch (error: any) {
        console.error('[close-game] live sheet read failed:', error?.code || error?.name || 'error');
        return res.status(502).json({ ok: false, game_id: gameId, error: error?.code === 'sheet_not_shared' ? 'sheet_not_shared' : 'live_read_failed', message: error?.message || 'The live sheet could not be read.' });
      }
      if (!liveRows.length) return res.status(404).json({ ok: false, game_id: gameId, error: 'game_not_found', message: 'No row with this Game_ID in the Ticketing DataBase sheet.' });

      const [finalRows, phases, registry] = await Promise.all([deps.loadFinalRows(), deps.loadPhases(), deps.capacity?.()]);
      const built = buildClosedGameReport({ gameId, finalRows, liveRows, phases, registry, today: deps.today() });
      const pdf = await deps.renderPdf(built.html);
      const labels = slackLabels(built.game);

      if (dryRun) {
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `inline; filename="${labels.fileName}"`);
        return res.send(pdf);
      }

      const results: ChannelResult[] = [];
      for (const channel of toPost) {
        try {
          const ts = await deps.postToSlack({ token: token!, channel, pdf, fileName: labels.fileName, text: labels.text });
          results.push({ channel, ok: true, slack_ts: ts });
          if (!testChannel) {
            done.set(channel, ts);
            await deps.recordChannel(gameId, channel, ts).catch((error: any) => {
              console.error('[close-game] could not record the channel post:', error?.code || error?.name || 'error');
            });
          }
        } catch (error: any) {
          console.error('[close-game] Slack post failed:', error instanceof CloseGameError ? error.message : (error?.code || error?.name || 'error'));
          results.push({ channel, ok: false, error: error instanceof CloseGameError ? error.message : 'slack_failed' });
        }
      }
      // Channels already sent earlier (partial retry) are reported too.
      for (const channel of targets) {
        if (!results.some(r => r.channel === channel)) results.push({ channel, ok: true, already_posted: true, slack_ts: done.get(channel) ?? null });
      }
      const allOk = results.every(r => r.ok);
      const firstTs = results.find(r => r.ok && r.slack_ts)?.slack_ts ?? null;
      if (allOk && !testChannel) {
        await deps.recordGame(gameId, firstTs).catch((error: any) => {
          console.error('[close-game] could not record the posted game:', error?.code || error?.name || 'error');
        });
      }
      return res.status(allOk ? 200 : 502).json({
        ok: allOk, game_id: gameId, posted: results.some(r => r.ok && !r.already_posted), slack_ts: firstTs,
        ...(testChannel ? { test_channel: testChannel, recorded: false } : {}), channels: results,
      });
    } catch (error: any) {
      const status = error instanceof CloseGameError ? error.status : 500;
      console.error('[close-game] failed:', error instanceof CloseGameError ? error.code : (error?.code || error?.name || 'error'));
      return res.status(status).json({ ok: false, game_id: gameId, error: error instanceof CloseGameError ? error.code : 'report_failed', message: error instanceof CloseGameError ? error.message : 'The report could not be built.' });
    } finally {
      busy = false;
    }
  });
}
