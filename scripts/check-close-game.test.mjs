// POST /api/ticketing/close-game: auth, repeats and Slack rules (fakes), then a real dry run
// (real BigQuery data, real report builder, real Chromium) for the last played game.
// Never prints secrets or row contents.
import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import express from 'express';
import { registerCloseGameRoutes, defaultCloseGameDeps } from '../server/closeGameRoutes.ts';
import { rowsToGames, pdfPageCount, slackLabels, buildClosedGameReport } from '../server/closeGameReport.ts';
import { reportableGames } from '../src/utils/ticketingBoardReport.ts';
import { romeDay } from '../src/utils/fixtureEligibility.ts';

async function serve(deps) {
  const app = express();
  app.use(express.json());
  registerCloseGameRoutes(app, deps);
  const server = await new Promise(resolve => { const s = app.listen(0, () => resolve(s)); });
  const url = `http://127.0.0.1:${server.address().port}/api/ticketing/close-game`;
  return { url, close: () => new Promise(r => server.close(r)) };
}
const call = (url, secret, body) => fetch(url, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', ...(secret === undefined ? {} : { 'X-Close-Game-Secret': secret }) },
  body: JSON.stringify(body),
});

/* Real data shared by the tests below (read-only BigQuery). */
let finalRows = null;
async function lastPlayed() {
  finalRows ??= await defaultCloseGameDeps.loadFinalRows();
  const today = romeDay();
  const { played } = reportableGames(rowsToGames(finalRows), today);
  const game = played[played.length - 1];
  assert.ok(game, 'no played game of the current season in extended_db_final');
  const iso = r => (typeof r.Data === 'object' && r.Data?.value) ? r.Data.value : String(r.Data ?? '');
  const row = finalRows.find(r => r.Contro === game.opponent && iso(r) === game.day && r.Game_ID);
  assert.ok(row, 'last played game has no Game_ID row');
  return { game, gameId: row.Game_ID, row };
}

test('secret, body and Slack configuration rules (fake data, nothing posted)', async () => {
  const posted = [];
  const store = new Map();
  const secret = crypto.randomBytes(16).toString('hex');
  let slack = { token: undefined, channel: undefined };
  const { gameId, row } = await lastPlayed();
  const deps = {
    ...defaultCloseGameDeps,
    secret: () => secret,
    slack: () => slack,
    loadLiveRows: async id => (id === gameId ? [row] : []),
    loadFinalRows: async () => finalRows,
    loadPhases: async () => null,
    renderPdf: async () => Buffer.from('%PDF-fake'),
    postToSlack: async opts => { posted.push(opts); return '1700000000.000100'; },
    getPosted: async id => store.get(id) ?? null,
    recordPosted: async (id, ts) => { store.set(id, { slack_ts: ts }); },
  };
  const { url, close } = await serve(deps);
  try {
    const noSecret = await serve({ ...deps, secret: () => undefined });
    assert.equal((await call(noSecret.url, secret, { game_id: gameId })).status, 503);
    await noSecret.close();
    assert.equal((await call(url, undefined, { game_id: gameId })).status, 401);
    assert.equal((await call(url, 'wrong', { game_id: gameId })).status, 401);
    assert.equal((await call(url, secret, {})).status, 400);
    assert.equal((await call(url, secret, { game_id: 'no-such-game' , dry_run: true })).status, 404);

    const unconfigured = await call(url, secret, { game_id: gameId });
    assert.equal(unconfigured.status, 503);
    assert.deepEqual(await unconfigured.json(), { ok: false, error: 'slack_not_configured' });
    assert.equal(posted.length, 0);

    const dry = await call(url, secret, { game_id: gameId, dry_run: true });
    assert.equal(dry.status, 200);
    assert.equal(dry.headers.get('content-type'), 'application/pdf');
    assert.equal(store.size, 0, 'dry runs are never recorded');

    slack = { token: 'xoxb-test', channel: 'C123' };
    const first = await (await call(url, secret, { game_id: gameId })).json();
    assert.deepEqual(first, { ok: true, game_id: gameId, posted: true, slack_ts: '1700000000.000100' });
    assert.equal(posted.length, 1);
    assert.match(posted[0].text, /^Report partita: .+ \(.+, \d{2}\/\d{2}\/\d{4}\)$/);
    assert.match(posted[0].fileName, /^Pallacanestro_Varese_Report_ticketing_.+_\d{4}-\d{2}-\d{2}\.pdf$/);

    const again = await (await call(url, secret, { game_id: gameId })).json();
    assert.equal(again.posted, false);
    assert.equal(again.already_posted, true);
    assert.equal(posted.length, 1);
    const forced = await (await call(url, secret, { game_id: gameId, force: true })).json();
    assert.equal(forced.posted, true);
    assert.equal(posted.length, 2);
  } finally { await close(); }
});

test('concurrent calls get 429 while a report is rendering', async () => {
  const secret = 's3cret-' + crypto.randomBytes(4).toString('hex');
  const { gameId, row } = await lastPlayed();
  let release;
  const gate = new Promise(r => { release = r; });
  const { url, close } = await serve({
    ...defaultCloseGameDeps, secret: () => secret, loadLiveRows: async () => [row], loadFinalRows: async () => finalRows,
    loadPhases: async () => null, renderPdf: async () => { await gate; return Buffer.from('%PDF'); },
  });
  try {
    const first = call(url, secret, { game_id: gameId, dry_run: true });
    await new Promise(r => setTimeout(r, 300));
    assert.equal((await call(url, secret, { game_id: gameId, dry_run: true })).status, 429);
    release();
    assert.equal((await first).status, 200);
  } finally { await close(); }
});

test('same-evening close: the game counts as played the day after', async () => {
  const { game, row } = await lastPlayed();
  const built = buildClosedGameReport({ gameId: row.Game_ID, finalRows, liveRows: [row], phases: null, today: game.day });
  assert.equal(built.game.day, game.day);
  assert.ok(built.asOf > game.day);
  assert.ok(!built.html.includes('src="/pv-logo.png"'), 'crest must be embedded');
  assert.match(built.html, /src="data:image\/png;base64,/);
  const labels = slackLabels(built.game);
  assert.ok(labels.fileName.endsWith(`_${game.day}.pdf`));
});

test('render path with the stored row: two-page A4 PDF from Chromium (not the live path)', async () => {
  // Proves report build + Chromium render while the sheet may not be shared yet. The route itself never does this.
  const { gameId, row } = await lastPlayed();
  const secret = crypto.randomBytes(16).toString('hex');
  const { url, close } = await serve({ ...defaultCloseGameDeps, secret: () => secret, loadLiveRows: async () => [row] });
  try {
    const res = await call(url, secret, { game_id: gameId, dry_run: true });
    assert.equal(res.status, 200, `answered ${res.status}`);
    const pdf = Buffer.from(await res.arrayBuffer());
    assert.equal(pdfPageCount(pdf), 2, 'Game report must be two pages');
    const box = pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
    assert.ok(box && Math.abs(+box[1] - 595.92) < 2 && Math.abs(+box[2] - 842.88) < 2, 'pages must be A4 portrait');
    if (process.env.CLOSE_GAME_PDF_OUT) (await import('node:fs')).writeFileSync(process.env.CLOSE_GAME_PDF_OUT, pdf);
    console.log(`stored-row render OK: ${pdf.length} bytes, 2 A4 pages`);
  } finally { await close(); }
});

test('real dry run: live sheet row, real report, two-page A4 PDF from Chromium', async () => {
  const { gameId } = await lastPlayed();
  const secret = crypto.randomBytes(16).toString('hex');
  // Real dependencies (live sheet read, books phases, Chromium); only the secret is local to this test.
  const { url, close } = await serve({ ...defaultCloseGameDeps, secret: () => secret });
  try {
    const res = await call(url, secret, { game_id: gameId, dry_run: true });
    if (res.status !== 200) {
      const body = await res.json();
      assert.fail(`dry run answered ${res.status} ${body.error}: ${body.message}`);
    }
    assert.equal(res.headers.get('content-type'), 'application/pdf');
    const pdf = Buffer.from(await res.arrayBuffer());
    assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
    assert.equal(pdfPageCount(pdf), 2, 'Game report must be two pages');
    const box = pdf.toString('latin1').match(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/);
    assert.ok(box && Math.abs(+box[1] - 595.92) < 2 && Math.abs(+box[2] - 842.88) < 2, 'pages must be A4 portrait');
    console.log(`dry run OK: ${pdf.length} bytes, 2 A4 pages`);
  } finally { await close(); }
});

/* Also the running Dev Server's route, when CLOSE_GAME_SECRET is set in this shell. */
test('Dev Server route (dry run), when CLOSE_GAME_SECRET is set', { skip: !process.env.CLOSE_GAME_SECRET && 'CLOSE_GAME_SECRET not set' }, async () => {
  const { gameId } = await lastPlayed();
  const base = process.env.CLOSE_GAME_URL || 'http://127.0.0.1:3000';
  const res = await call(`${base}/api/ticketing/close-game`, process.env.CLOSE_GAME_SECRET, { game_id: gameId, dry_run: true });
  if (res.status !== 200) { const b = await res.json(); assert.fail(`Dev Server answered ${res.status} ${b.error}: ${b.message}`); }
  const pdf = Buffer.from(await res.arrayBuffer());
  assert.equal(pdfPageCount(pdf), 2);
});
