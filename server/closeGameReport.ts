import {byFixture, withCapacity} from '../src/config/arenaSeats';
import type {seatCapacity} from './seatCapacity';
import { readFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import os from 'node:os';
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
 * never loads Inter, so office browsers print in Helvetica/Arial. The server must not depend on
 * system fonts (the published app's container has none usable) nor on the network: the report
 * font is Arimo (metric-compatible with Arial, SIL OFL, bundled in server/assets/fonts) embedded
 * as base64 data URLs, regular and bold, Latin + Latin Extended + Greek (Δ), generic fallback last.
 * Chromium itself also sees only the bundled Arimo TTF (see reportFontConfig).
 */
export const REPORT_FONT_FAMILY = 'PV Report Sans';
const FONT_DIR = fileURLToPath(new URL('./assets/fonts/', import.meta.url));
const FONT_SUBSETS: Array<{ subset: string; range: string }> = [
  { subset: 'latin', range: 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD' },
  { subset: 'latin-ext', range: 'U+0100-02BA,U+02BD-02C5,U+02C7-02CC,U+02CE-02D7,U+02DD-02FF,U+0304,U+0308,U+0329,U+1D00-1DBF,U+1E00-1E9F,U+1EF2-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF' },
  { subset: 'greek', range: 'U+0370-0377,U+037A-037F,U+0384-038A,U+038C,U+038E-03A1,U+03A3-03FF' },
];
let fontCss: string | null = null;
export const embeddedFonts = () => (fontCss ??= FONT_SUBSETS.flatMap(({ subset, range }) => [400, 700].map(w => {
  const data = readFileSync(path.join(FONT_DIR, `arimo-${subset}-${w}-normal.woff2`)).toString('base64');
  return `@font-face{font-family:'${REPORT_FONT_FAMILY}';font-style:normal;font-weight:${w === 700 ? '600 900' : '100 500'};font-display:block;src:url(data:font/woff2;base64,${data}) format('woff2');unicode-range:${range};}`;
})).join('') + `body,body *{font-family:'${REPORT_FONT_FAMILY}',Arial,'Helvetica Neue',sans-serif !important;}`);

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
  registry?: Awaited<ReturnType<typeof seatCapacity>>;
  gameId: string; finalRows: any[]; liveRows: any[]; phases: CorpPhaseSummary[] | null; today: string;
}): ClosedGameReport {
  const liveGames = rowsToGames(input.liveRows);
  if (!liveGames.length) throw new CloseGameError(422, 'game_unreadable', 'The game row in the sheet could not be read (missing date or opponent).');
  const liveGame = gameFigures(liveGames[0]);
  if (!liveGame.day) throw new CloseGameError(422, 'game_unreadable', 'The game row in the sheet has no readable date.');
  const merged = input.finalRows.filter(r => (r?.Game_ID ?? '') !== input.gameId);
  for (const r of input.liveRows) merged.push(r);
  const capacities = byFixture(input.registry?.games ?? []);
  const games = rowsToGames(merged).map(g => {
    if (!input.registry) return g;
    const enriched = withCapacity(g,capacities);
    if (!enriched.capacityMissing) return enriched;
    // A newly closed fixture may not yet be present in either warehouse feed.
    const cap = input.registry.forGame({
      gm: g.opponent, date: gameFigures(g).day, gameId: g.id === liveGame.id ? input.gameId : null,
    });
    return withCapacity(g,byFixture([cap]));
  });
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

/**
 * Chromium's own font configuration: only the bundled Arimo TTF (server/assets/fonts/chromium),
 * never the machine's fonts. Chromium cannot apply web fonts at all when the system has no usable
 * font (the published container), so it gets this one; the report text itself uses the embedded faces.
 */
const CHROMIUM_FONT_DIR = fileURLToPath(new URL('./assets/fonts/chromium/', import.meta.url));
let fontConfigFile: string | null = null;
export function reportFontConfig(): string {
  if (fontConfigFile && existsSync(fontConfigFile)) return fontConfigFile;
  const dir = path.join(os.tmpdir(), 'pv-report-fontconfig');
  mkdirSync(path.join(dir, 'cache'), { recursive: true });
  const file = path.join(dir, 'fonts.conf');
  const xml = (v: string) => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  writeFileSync(file, `<?xml version="1.0"?>\n<!DOCTYPE fontconfig SYSTEM "fonts.dtd">\n<fontconfig><dir>${xml(CHROMIUM_FONT_DIR)}</dir><cachedir>${xml(path.join(dir, 'cache'))}</cachedir></fontconfig>\n`);
  return (fontConfigFile = file);
}

export async function renderPdf(html: string): Promise<Buffer> {
  const executablePath = chromiumPath();
  if (!executablePath) throw new CloseGameError(500, 'chromium_missing', 'Chromium is not available on this server.');
  const { chromium } = await import('playwright-core');
  const env = { ...process.env, FONTCONFIG_FILE: reportFontConfig() } as Record<string, string>;
  const browser = await chromium.launch({ executablePath, env, args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'], timeout: 30_000 });
  try {
    const page = await browser.newPage();
    await page.setContent(html, { waitUntil: 'load', timeout: 30_000 });
    // Never print before the embedded report font is ready: a PDF without it can lose all letters.
    // Plain-string script: the TypeScript loader would otherwise inject helpers the page does not have.
    const fonts: { regular: boolean; bold: boolean; statuses: string[] } = await page.evaluate(`(async (family) => {
      await Promise.all([document.fonts.load("400 12px '" + family + "'", 'Ab'), document.fonts.load("700 12px '" + family + "'", 'Ab')]).catch(() => null);
      await document.fonts.ready;
      const faces = [...document.fonts].filter(f => f.family.replace(/["']/g, '') === family);
      const loaded = first => faces.some(f => f.status === 'loaded' && f.weight.split(' ')[0] === first);
      return { regular: loaded('100'), bold: loaded('600'), statuses: faces.map(f => f.weight + ':' + f.status) };
    })(${JSON.stringify(REPORT_FONT_FAMILY)})`);
    if (!fonts.regular || !fonts.bold) {
      console.error('[close-game] report font did not load:', JSON.stringify(fonts.statuses));
      throw new CloseGameError(500, 'report_font_missing', 'The report font could not be loaded; no PDF was produced.');
    }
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
