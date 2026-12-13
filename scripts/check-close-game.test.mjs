// POST /api/ticketing/close-game: closed-game check, privileges, rate limit, channels and repeats
// (fakes), then real reads (Partite chiuse, live extended_db) and a real localhost dry run for Bamberg.
// Never prints tokens or row contents.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { registerCloseGameRoutes, defaultCloseGameDeps, reportChannels, DEFAULT_REPORT_CHANNELS, CLOSE_GAME_RATE } from '../server/closeGameRoutes.ts';
import { rowsToGames, pdfPageCount, slackLabels, buildClosedGameReport } from '../server/closeGameReport.ts';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { isGameClosedInSheet, fetchExtendedDbLiveRows } from '../src/services/bigQueryService.ts';
import { reportableGames } from '../src/utils/ticketingBoardReport.ts';
import { romeDay } from '../src/utils/fixtureEligibility.ts';

const BAMBERG = '46365,8333Bamberg';

/** Text of a PDF (poppler's pdftotext); fails clearly when the tool is missing. */
function pdfText(pdf) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'close-game-pdf-'));
  const file = path.join(dir, 'report.pdf');
  writeFileSync(file, pdf);
  const out = spawnSync('pdftotext', ['-layout', file, '-'], { encoding: 'utf8' });
  if (out.error) assert.fail(`pdftotext is not available to read the PDF text: ${out.error.message}`);
  assert.equal(out.status, 0, `pdftotext failed: ${out.stderr}`);
  return out.stdout;
}
/** The rendered report must contain real words, not only numbers. */
function assertReportText(pdf, opponent) {
  const text = pdfText(pdf);
  for (const word of [opponent, 'Ticketing Report', 'Stagione']) {
    assert.ok(text.includes(word), `PDF text does not contain "${word}" (letters missing?). Extracted: ${JSON.stringify(text.slice(0, 160))}`);
  }
  return text;
}

async function serve(deps, rate = { windowMs: 60_000, max: 1000 }) {
  const app = express();
  app.use(express.json());
  registerCloseGameRoutes(app, deps, rate);
  const server = await new Promise(resolve => { const s = app.listen(0, '127.0.0.1', () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}/api/ticketing/close-game`;
  return { url, close: () => new Promise(r => server.close(r)) };
}
const call = (url, body, headers = {}) => fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers }, body: JSON.stringify(body) });
/* A request as it arrives through the preview/published proxy (not the server itself). */
const proxied = { 'X-Forwarded-For': '203.0.113.7' };

let finalRows = null;
async function lastPlayed() {
  finalRows ??= await defaultCloseGameDeps.loadFinalRows();
  const { played } = reportableGames(rowsToGames(finalRows), romeDay());
  const game = played[played.length - 1];
  assert.ok(game, 'no played game of the current season in extended_db_final');
  const iso = r => (typeof r.Data === 'object' && r.Data?.value) ? r.Data.value : String(r.Data ?? '');
  const row = finalRows.find(r => r.Contro === game.opponent && iso(r) === game.day && r.Game_ID);
  assert.ok(row, 'last played game has no Game_ID row');
  return { game, gameId: row.Game_ID, row };
}

function fakeDeps({ row, gameId }, over = {}) {
  const posts = [];
  const channelStore = new Map();
  const games = new Map();
  const failing = new Set();
  const deps = {
    ...defaultCloseGameDeps,
    slackToken: () => 'xoxb-test',
    channels: () => ['CTICKET01', 'CELT00001'],
    isClosed: async id => id === gameId,
    isPrivileged: async req => !req.headers['x-forwarded-for'],
    loadLiveRows: async id => (id === gameId ? [row] : []),
    loadFinalRows: async () => finalRows,
    loadPhases: async () => null,
    renderPdf: async () => Buffer.from('%PDF-fake'),
    postToSlack: async opts => {
      if (failing.has(opts.channel)) throw new Error('boom');
      posts.push(opts); return `17000000${posts.length}.0001`;
    },
    getPostedChannels: async id => new Map([...channelStore].filter(([k]) => k.startsWith(id + '|')).map(([k, v]) => [k.split('|')[1], v])),
    recordChannel: async (id, ch, ts) => { channelStore.set(`${id}|${ch}`, ts); },
    recordGame: async (id, ts) => { games.set(id, ts); },
    ...over,
  };
  return { deps, posts, channelStore, games, failing };
}

test('channel list: env override, else #ticketing and #elt', () => {
  assert.deepEqual(reportChannels(''), DEFAULT_REPORT_CHANNELS);
  assert.deepEqual(DEFAULT_REPORT_CHANNELS, ['C089ABRL5BK', 'C086MT5UB6X']);
  assert.deepEqual(reportChannels(' C1111111, C2222222 ,C1111111'), ['C1111111', 'C2222222']);
});

test('closed check, privileges, channels and repeats (fakes, nothing posted to Slack)', async () => {
  const target = await lastPlayed();
  const f = fakeDeps(target);
  const { url, close } = await serve(f.deps);
  const logged = [];
  const realLog = console.log;
  console.log = (...a) => { logged.push(a.join(' ')); };
  try {
    assert.equal((await call(url, {})).status, 400);
    // Not in "Partite chiuse" → 403, nothing done.
    const notClosed = await call(url, { game_id: 'not-closed' }, proxied);
    assert.equal(notClosed.status, 403);
    assert.equal((await notClosed.json()).error, 'game_not_closed');
    // One log line per call with the game_id and the answer code.
    assert.ok(logged.includes('[close-game] game_id="not-closed" -> 403 game_not_closed'), `missing call log line: ${JSON.stringify(logged)}`);
    assert.ok(logged.includes('[close-game] game_id="" -> 400 game_id_required'));
    // dry_run and test_channel need an admin session or the server itself.
    assert.equal((await (await call(url, { game_id: target.gameId, dry_run: true }, proxied)).json()).error, 'dry_run_not_allowed');
    assert.equal((await call(url, { game_id: target.gameId, test_channel: 'U0TEST001' }, proxied)).status, 403);
    assert.equal((await call(url, { game_id: target.gameId, test_channel: 'not a channel' })).status, 400);
    const dry = await call(url, { game_id: target.gameId, dry_run: true });
    assert.equal(dry.status, 200);
    assert.equal(dry.headers.get('content-type'), 'application/pdf');
    assert.equal(f.posts.length, 0);

    // test_channel replaces the list and is never recorded.
    const t = await (await call(url, { game_id: target.gameId, test_channel: 'U0TEST001' })).json();
    assert.equal(t.ok, true); assert.equal(t.recorded, false);
    assert.deepEqual(f.posts.map(p => p.channel), ['U0TEST001']);
    assert.equal(f.channelStore.size, 0); assert.equal(f.games.size, 0);

    // One channel fails: 502 with per-channel results; the game is not sent yet.
    f.failing.add('CELT00001');
    const partial = await call(url, { game_id: target.gameId }, proxied);
    assert.equal(partial.status, 502);
    const pj = await partial.json();
    assert.deepEqual(pj.channels.map(c => [c.channel, c.ok]), [['CTICKET01', true], ['CELT00001', false]]);
    assert.equal(f.games.size, 0);
    assert.match(f.posts.at(-1).text, /^Report partita: .+ \(.+, \d{2}\/\d{2}\/\d{4}\)$/);
    assert.match(f.posts.at(-1).fileName, /^Pallacanestro_Varese_Report_ticketing_.+_\d{4}-\d{2}-\d{2}\.pdf$/);

    // Retry posts only the failed channel; then the game counts as sent.
    f.failing.clear();
    const before = f.posts.length;
    const retry = await (await call(url, { game_id: target.gameId }, proxied)).json();
    assert.equal(retry.ok, true);
    assert.deepEqual(f.posts.slice(before).map(p => p.channel), ['CELT00001']);
    assert.ok(retry.channels.find(c => c.channel === 'CTICKET01').already_posted);
    assert.equal(f.games.size, 1);

    const again = await (await call(url, { game_id: target.gameId }, proxied)).json();
    assert.deepEqual([again.ok, again.posted, again.already_posted], [true, false, true]);
    const n = f.posts.length;
    const forced = await (await call(url, { game_id: target.gameId, force: true }, proxied)).json();
    assert.equal(forced.posted, true);
    assert.deepEqual(f.posts.slice(n).map(p => p.channel), ['CTICKET01', 'CELT00001']);

    // Unreadable tab → 502; no Slack token → 503.
    const broken = await serve({ ...f.deps, isClosed: async () => { const e = new Error('x'); e.code = 'closed_read_failed'; throw e; } });
    assert.equal((await call(broken.url, { game_id: target.gameId }, proxied)).status, 502);
    await broken.close();
    const noToken = await serve({ ...f.deps, slackToken: () => undefined, getPostedChannels: async () => new Map() });
    const nt = await call(noToken.url, { game_id: target.gameId }, proxied);
    assert.equal(nt.status, 503);
    assert.deepEqual(await nt.json(), { ok: false, error: 'slack_not_configured' });
    await noToken.close();
  } finally { console.log = realLog; await close(); }
});

test(`rate limit: ${CLOSE_GAME_RATE.max} calls per minute per IP`, async () => {
  const f = fakeDeps(await lastPlayed(), { isClosed: async () => false });
  const { url, close } = await serve(f.deps, CLOSE_GAME_RATE);
  try {
    const codes = [];
    for (let i = 0; i < CLOSE_GAME_RATE.max + 1; i++) codes.push((await call(url, { game_id: 'x' })).status);
    assert.equal(codes.at(-1), 429);
    assert.ok(codes.slice(0, -1).every(c => c === 403));
  } finally { await close(); }
});

test('concurrent calls get 429 while a report is rendering', async () => {
  const target = await lastPlayed();
  let release;
  const gate = new Promise(r => { release = r; });
  const f = fakeDeps(target, { renderPdf: async () => { await gate; return Buffer.from('%PDF'); } });
  const { url, close } = await serve(f.deps);
  try {
    const first = call(url, { game_id: target.gameId, dry_run: true });
    await new Promise(r => setTimeout(r, 300));
    assert.equal((await call(url, { game_id: target.gameId, dry_run: true })).status, 429);
    release();
    assert.equal((await first).status, 200);
  } finally { await close(); }
});

test('same-evening close: the game counts as played the day after', async () => {
  const { game, row } = await lastPlayed();
  const built = buildClosedGameReport({ gameId: row.Game_ID, finalRows, liveRows: [row], phases: null, today: game.day });
  assert.ok(built.asOf > game.day);
  assert.ok(!built.html.includes('src="/pv-logo.png"'), 'crest must be embedded');
  assert.ok(slackLabels(built.game).fileName.endsWith(`_${game.day}.pdf`));
});

test('live reads: "Partite chiuse" tab and extended_db', async () => {
  const closed = await isGameClosedInSheet(BAMBERG);
  console.log(`Partite chiuse: ${BAMBERG} closed = ${closed}`);
  const live = await fetchExtendedDbLiveRows(BAMBERG);
  assert.equal(live.length, 1, 'Bamberg must be in the live sheet');
  console.log(`extended_db live: ${live.length} row`);
});

test('localhost dry run for Bamberg: live sheet row, real report, two-page A4 PDF (closed check bypassed here only)', async () => {
  // Real dependencies; only the "Partite chiuse" check is bypassed so the dry run works before the tab lists Bamberg.
  const { url, close } = await serve({ ...defaultCloseGameDeps, isClosed: async () => true });
  try {
    const res = await call(url, { game_id: BAMBERG, dry_run: true });
    if (res.status !== 200) { const b = await res.json(); assert.fail(`dry run answered ${res.status} ${b.error}: ${b.message}`); }
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    const pdf = Buffer.from(await res.arrayBuffer());
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(pdfPageCount(pdf), 2, 'Game report must be two pages');
    const box = pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
    assert.ok(box && Math.abs(+box[1] - 595.92) < 2 && Math.abs(+box[2] - 842.88) < 2, 'pages must be A4 portrait');
    assertReportText(pdf, 'Bamberg');
    if (process.env.CLOSE_GAME_PDF_OUT) writeFileSync(process.env.CLOSE_GAME_PDF_OUT, pdf);
    console.log(`Bamberg dry run OK: ${pdf.length} bytes, 2 A4 pages, text includes "Bamberg"`);
  } finally { await close(); }
});

test('no system fonts: the PDF still has its text (system font folders hidden, as in the published container)', async t => {
  // Hide the machine's fonts in a private mount namespace and render the real Bamberg report there.
  const probe = spawnSync('unshare', ['-rm', 'true']);
  if (probe.error || probe.status !== 0) return t.skip('unshare not available: cannot hide system fonts here');
  finalRows ??= await defaultCloseGameDeps.loadFinalRows();
  const live = await fetchExtendedDbLiveRows(BAMBERG);
  const built = buildClosedGameReport({ gameId: BAMBERG, finalRows, liveRows: live, phases: null, today: romeDay() });
  const dir = mkdtempSync(path.join(os.tmpdir(), 'close-game-nofonts-'));
  const htmlFile = path.join(dir, 'report.html');
  const pdfFile = path.join(dir, 'report.pdf');
  writeFileSync(htmlFile, built.html);
  const hide = ['/usr/share/fonts', '/usr/local/share/fonts', '/etc/fonts', path.join(os.homedir(), '.fonts'), path.join(os.homedir(), '.local/share/fonts')]
    .filter(d => existsSync(d)).map(d => `mount -t tmpfs none '${d}'`).join(' && ');
  const render = `import { renderPdf } from './server/closeGameReport.ts'; import { readFileSync, writeFileSync } from 'node:fs';
    writeFileSync(${JSON.stringify(pdfFile)}, await renderPdf(readFileSync(${JSON.stringify(htmlFile)}, 'utf8')));`;
  const run = spawnSync('unshare', ['-rm', 'sh', '-c', `${hide || 'true'} && fc-list 2>/dev/null | wc -l > '${dir}/fc' ; exec node --import tsx --input-type=module -e "$0"`, render],
    { cwd: process.cwd(), encoding: 'utf8', timeout: 120_000, env: { ...process.env, FONTCONFIG_FILE: '' } });
  assert.equal(run.status, 0, `render without system fonts failed: ${run.stderr.slice(-600)}`);
  const systemFonts = existsSync(path.join(dir, 'fc')) ? readFileSync(path.join(dir, 'fc'), 'utf8').trim() : '?';
  const pdf = readFileSync(pdfFile);
  assert.equal(pdfPageCount(pdf), 2);
  assertReportText(pdf, 'Bamberg');
  console.log(`No system fonts (fc-list sees ${systemFonts}): ${pdf.length} bytes, 2 pages, text includes "Bamberg"`);
});

test('Dev Server route from localhost: real closed check, no Slack post', async () => {
  const base = process.env.CLOSE_GAME_URL || 'http://127.0.0.1:3000';
  const res = await call(`${base}/api/ticketing/close-game`, { game_id: BAMBERG, dry_run: true }).catch(() => null);
  if (!res) return assert.fail('Dev Server not reachable');
  if (res.headers.get('content-type') === 'application/pdf') {
    assert.equal(pdfPageCount(Buffer.from(await res.arrayBuffer())), 2);
    console.log('Dev Server: Bamberg is closed, dry run returned 2 pages');
  } else {
    const body = await res.json();
    assert.equal(res.status, 403, `unexpected ${res.status} ${body.error}`);
    assert.equal(body.error, 'game_not_closed');
    console.log('Dev Server: Bamberg not in "Partite chiuse" → 403 game_not_closed');
  }
});
