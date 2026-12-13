import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { toTicketingRows } from '../src/services/bigQueryService';
import { convertBigQueryToGameData, type BigQueryTicketingRow } from '../src/utils/dataProcessor';
import { buildTicketingReport, gameFigures, type TicketingReport } from '../src/utils/ticketingBoardReport';
import { ticketingReportHtml } from '../src/components/ticketingReportHtml';
import type { CorpPhaseSummary } from '../src/utils/corpVerticals';

/**
 * Server-side Ticketing Game report: the same builder and HTML as the browser's
 * "Download report → Game", with the crest embedded so no relative link is needed.
 */

const LOGO_PATH = fileURLToPath(new URL('../public/pv-logo.png', import.meta.url));
let logoDataUri: string | null = null;
const logo = () => (logoDataUri ??= `data:image/png;base64,${readFileSync(LOGO_PATH).toString('base64')}`);

/**
 * The report's font stack is Inter, 'Helvetica Neue', Arial, sans-serif and the print window
 * never loads Inter, so office browsers print in Helvetica/Arial. The server has neither: embed
 * Arimo (metric-compatible with Arial) under the name Arial so line breaks and widths match.
 */
const FONT_DIR = fileURLToPath(new URL('../node_modules/@fontsource/arimo/files/', import.meta.url));
let fontCss: string | null = null;
const embeddedFonts = () => (fontCss ??= [400, 700].map(w => {
  const data = readFileSync(path.join(FONT_DIR, `arimo-latin-${w}-normal.woff2`)).toString('base64');
  return `@font-face{font-family:Arial;font-style:normal;font-weight:${w === 700 ? '600 900' : '100 500'};src:url(data:font/woff2;base64,${data}) format('woff2');}`;
}).join(''));

/** Same conversion the Ticketing page applies to /api/ticketing (aggregate rows + raw rows). */
export function rowsToGames(rawRows: any[]) {
  const data = toTicketingRows(rawRows).filter(r => r.opponent && r.date) as unknown as BigQueryTicketingRow[];
  return convertBigQueryToGameData(data, rawRows);
}

const nextDay = (day: string) => {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
};

export class CloseGameError extends Error {
  constructor(public status: number, public code: string, message: string) { super(message); }
}

export interface ClosedGameReport {
  report: TicketingReport;
  html: string;
  game: { id: string; opponent: string; league: string; day: string };
  asOf: string;
}

/**
 * Builds the Game report for the closed game. `liveRows` (from the live sheet) replace that
 * game's rows from extended_db_final; every other game comes from extended_db_final.
 * The report is "as of" the later of today and the day after the game, so a game closed on
 * the same evening counts as played.
 */
export function buildClosedGameReport(input: {
  gameId: string; finalRows: any[]; liveRows: any[]; phases: CorpPhaseSummary[] | null; today: string;
}): ClosedGameReport {
  const liveGames = rowsToGames(input.liveRows);
  if (!liveGames.length) throw new CloseGameError(422, 'game_unreadable', 'The game row in the sheet could not be read (missing date or opponent).');
  const liveGame = gameFigures(liveGames[0]);
  if (!liveGame.day) throw new CloseGameError(422, 'game_unreadable', 'The game row in the sheet has no readable date.');
  const merged = input.finalRows.filter(r => (r?.Game_ID ?? '') !== input.gameId);
  for (const r of input.liveRows) merged.push(r);
  const games = rowsToGames(merged);
  const asOf = input.today > liveGame.day ? input.today : nextDay(liveGame.day);
  let report: TicketingReport;
  try {
    report = buildTicketingReport({ games, asOf, scope: { kind: 'game', gameId: liveGame.id }, excluded: [], phases: input.phases });
  } catch (error: any) {
    // e.g. a pre-season friendly or a game of an earlier season: the Game report does not cover it.
    throw new CloseGameError(422, 'game_not_reportable', `This game cannot have a Game report: ${error?.message || 'not a played game of the current season'}`);
  }
  const html = ticketingReportHtml(report)
    .replace(/src="\/pv-logo\.png"/g, `src="${logo()}"`)
    .replace('<style>', `<style>${embeddedFonts()}`);
  return { report, html, game: { id: liveGame.id, opponent: liveGame.opponent, league: liveGame.league, day: liveGame.day }, asOf };
}

/** Slack text and file name for the closed game. */
export function slackLabels(game: { opponent: string; league: string; day: string }) {
  const [y, m, d] = game.day.split('-');
  const opponent = game.opponent.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '') || 'partita';
  return {
    text: `Report partita: ${game.opponent} (${game.league}, ${d}/${m}/${y})`,
    fileName: `Pallacanestro_Varese_Report_ticketing_${opponent}_${game.day}.pdf`,
  };
}

/* ───────────────────────── PDF rendering (Chromium via Playwright) ───────────────────────── */

/** Chromium from the project's system packages (PATH), or an explicit override. */
export function chromiumPath(): string | undefined {
  const explicit = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
  if (explicit && existsSync(explicit)) return explicit;
  for (const dir of (process.env.PATH || '').split(path.delimiter)) {
    for (const name of ['chromium', 'chromium-browser']) {
      const candidate = path.join(dir, name);
      if (dir && existsSync(candidate)) return candidate;
    }
  }
  return undefined;
}

export async function renderPdf(html: string): Promise<Buffer> {
  const executablePath = chromiumPath();
  if (!executablePath) throw new CloseGameError(500, 'chromium_missing', 'Chromium is not available on this server.');
  const { chromium } = await import('playwright-core');
  const browser = await chromium.launch({ executablePath, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'], timeout: 30_000 });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
    // Same page setup as the browser's print: the report's own @page A4 rule, backgrounds on.
    return await page.pdf({ format: 'A4', printBackground: true, preferCSSPageSize: true });
  } finally {
    await browser.close();
  }
}

/** Page count of a PDF (counts /Type /Page objects). */
export const pdfPageCount = (pdf: Buffer) => (pdf.toString('latin1').match(/\/Type\s*\/Page(?![s\w])/g) || []).length;

/* ───────────────────────── Slack (bot token, external upload flow) ───────────────────────── */

async function slackApi(token: string, method: string, body: Record<string, unknown>, form = false) {
  const res = await fetch(`https://slack.com/api/${method}`, {
    method: 'POST',
    headers: form
      ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/x-www-form-urlencoded' }
      : { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json; charset=utf-8' },
    body: form ? new URLSearchParams(Object.entries(body).map(([k, v]) => [k, String(v)])).toString() : JSON.stringify(body),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!json.ok) throw new CloseGameError(502, 'slack_failed', `Slack ${method} failed: ${json.error || res.status}`);
  return json;
}

/** Uploads the PDF to the channel with the message; returns the message ts when Slack reports it. */
export async function postPdfToSlack(opts: { token: string; channel: string; pdf: Buffer; fileName: string; text: string }): Promise<string | null> {
  const { token, channel, pdf, fileName, text } = opts;
  const upload = await slackApi(token, 'files.getUploadURLExternal', { filename: fileName, length: pdf.length }, true);
  const put = await fetch(upload.upload_url, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: pdf });
  if (!put.ok) throw new CloseGameError(502, 'slack_failed', `Slack file upload failed: ${put.status}`);
  await slackApi(token, 'files.completeUploadExternal', { files: [{ id: upload.file_id, title: fileName }], channel_id: channel, initial_comment: text });
  // The share (and its ts) appears shortly after; files.info needs files:read, so a missing ts is not an error.
  for (let i = 0; i < 6; i++) {
    await new Promise(r => setTimeout(r, 800));
    try {
      const info = await slackApi(token, 'files.info', { file: upload.file_id }, true);
      const shares = info.file?.shares ?? {};
      const ts = shares.public?.[channel]?.[0]?.ts ?? shares.private?.[channel]?.[0]?.ts;
      if (ts) return String(ts);
    } catch { return null; }
  }
  return null;
}
