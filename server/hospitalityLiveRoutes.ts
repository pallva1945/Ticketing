import type express from 'express';
import { authenticateUser } from './adminRoutes.js';
import { getUserByEmail, getUserPermissions } from './db.js';
import { getUncachableGoogleSheetClient, sheetViewerEmail } from './googleSheets.js';
import { liveSnapshot, parseLive } from './hospitalityLive.js';

export async function readLive(listOnly = false) {
  const client = await getUncachableGoogleSheetClient();
  const spreadsheetId = '1wdYzNVgUpcbLoDietrsPYiglzB87wXLM5_teHBLZLvY';
  // Fetch only the Liste columns used for the join, including display names but no contact or financial fields.
  const header =
    (
      await client.spreadsheets.values.get(
        { spreadsheetId, range: 'Liste!1:1' },
        { timeout: 4000, retry: false },
      )
    ).data.values?.[0]?.map((s) => String(s).trim().toLowerCase()) ?? [];
  const columns = [
    'game_id',
    'hospitality_id',
    'uid',
    'seat',
    'gm_date',
    'gm',
    'vip_area',
    'user_full_name',
    'company',
  ];
  if (!listOnly && header.includes('gm_time')) columns.push('gm_time');
  const ranges = columns.map((name) => {
    const n = header.indexOf(name);
    if (n < 0) throw Error('Invalid Liste headers');
    const letter =
      (n >= 26 ? String.fromCharCode(64 + Math.floor(n / 26)) : '') + String.fromCharCode(65 + (n % 26));
    return `Liste!${letter}1:${letter}`;
  });
  const { data } = await client.spreadsheets.values.batchGet(
    {
      spreadsheetId,
      ranges: listOnly ? ranges : ['Movimenti!A:AZ', 'Riepilogo!A:AZ', ...ranges],
      valueRenderOption: 'FORMATTED_VALUE',
    },
    { timeout: 8500, retry: false },
  );
  const [moves, summary] = data.valueRanges || [];
  const list = data.valueRanges?.slice(listOnly ? 0 : 2) ?? [];
  if (!columns.every((name, i) => list[i]?.values?.[0]?.[0]?.trim().toLowerCase() === name))
    throw Error('Liste changed during read');
  const rows = list[0].values!.map((_, i) => list.map((col) => col.values?.[i]?.[0] || ''));
  if (!rows.slice(1).some(row => row[0].trim() && row[1].trim())) throw Error('Empty hospitality roster');
  if (listOnly) return parseLive([], [], rows, true);
  return parseLive(moves.values || [], summary.values || [], rows);
}
export function registerLive(
  app: express.Application,
  deps = { authenticateUser, getUserByEmail, getUserPermissions, readLive, sheetViewerEmail },
) {
  function reader(listOnly: boolean) {
    type Sheet = Awaited<ReturnType<typeof readLive>>;
    type Good = { data: Sheet; at: Date };
    let cached: Good | undefined, expires = 0, pending: Promise<Good> | undefined;
    // Cache raw rows, never the permission-dependent response. A partial read for
    // one fixture must not invalidate other games (including archived games).
    const good = new Map<string, Good>();
    async function read() {
      if (cached && Date.now() < expires) return cached;
      const start = Date.now();
      pending ??= deps.readLive(listOnly).then(data => {
        if (!data.games.length || (!data.passes.length && !data.guests.length)) throw Error('Empty sheet');
        cached = { data, at: new Date() };
        expires = start + 10_000;
        return cached;
      }).finally(() => { pending = undefined; });
      return pending;
    }
    return async (id: string, personal: boolean, res: express.Response, tipOff: string) => {
      let key = id;
      try {
        const batch = await read();
        const data = batch.data;
        const game = id ? data.games.find(g => g.id === id) : liveSnapshot(data, '', false, batch.at, listOnly).game;
        if (!game) {
          if (good.has(key)) throw Error('Missing game');
          return null;
        }
        key = game.id;
        const forGame = (r: { [key:string]: string }) => r.game_id === key;
        const slice = { games: data.games, passes: data.passes.filter(forGame),
          guests: data.guests.filter(forGame), scans: data.scans.filter(forGame) };
        // A valid Liste is authoritative even after a tablet reset or deleted scans.
        // Without a roster, a summary alone cannot confirm a reset.
        if ((!slice.passes.length && !slice.guests.length) ||
          (!data.passes.length && !slice.scans.length && good.has(key)) ||
          slice.passes.some(p => !p.hospitality_id || !p.vip_area))
          throw Error('Incomplete game data');
        const result = liveSnapshot(slice, key, personal, new Date(), listOnly, tipOff, batch.at);
        const entry = { data: slice, at: batch.at };
        good.set(key, entry);
        if (!id) good.set('', entry);
        return result;
      } catch (error) {
        const last = good.get(key);
        if (!last) throw error;
        res.set('X-Live-Stale', '1');
        return liveSnapshot(last.data, key, personal, new Date(), listOnly, tipOff, last.at);
      }
    };
  }
  const readList = reader(true),
    readPresence = reader(false);
  app.get('/api/hospitality/live', async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const session = deps.authenticateUser(req);
      if (!session?.email) return res.status(401).json({ success: false, code: 'not_authenticated' });
      const user = await deps.getUserByEmail(String(session.email));
      if (!user || user.status !== 'active' || (user.expires_at && new Date(user.expires_at) < new Date()))
        return res.sendStatus(403);
      const personal = user.role === 'admin' || user.access_level === 'full';
      if (!personal && !(await deps.getUserPermissions(user.id)).includes('gameday'))
        return res.sendStatus(403);
      const id = req.query.game_id ?? '';
      if (typeof id !== 'string' || id.length > 200) return res.sendStatus(400);
      const listOnly = req.query.mode === 'list';
      let cached;
      try {
        const tipOff = typeof req.query.tipOff === 'string' ? req.query.tipOff.slice(0, 40) : '';
        cached = await (listOnly ? readList : readPresence)(id, personal, res, tipOff);
      } catch (error) {
        if ([403, 404].includes(Number((error as { code?: number }).code))) {
          const email = await deps.sheetViewerEmail().catch(() => null);
          return res.status(503).json({
            success: false,
            code: 'sheet_access_required',
            message: `Grant Viewer access to Hospitality DataBase to ${email || 'the connected Google Sheets account'}.`,
          });
        }
        throw error;
      }
      if (!cached)
        return res.status(404).json({ success: false, code: 'game_not_found' });
      return res.json({ success: true, ...cached });
    } catch {
      return res.status(503).json({ success: false, code: 'live_unavailable' });
    }
  });
}
