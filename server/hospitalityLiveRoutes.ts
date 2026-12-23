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
  if (listOnly) return parseLive([], [], rows, true);
  return parseLive(moves.values || [], summary.values || [], rows);
}
export function registerLive(
  app: express.Application,
  deps = { authenticateUser, getUserByEmail, getUserPermissions, readLive, sheetViewerEmail },
) {
  function reader(listOnly: boolean) {
    let cached: Awaited<ReturnType<typeof readLive>> | undefined,
      expires = 0,
      pending: ReturnType<typeof readLive> | undefined;
    return async () => {
      if (!cached || Date.now() >= expires) {
        const start = Date.now();
        pending ??= deps
          .readLive(listOnly)
          .then((value) => {
            cached = value;
            expires = start + 9000;
            return value;
          })
          .finally(() => {
            pending = undefined;
          });
        await pending;
      }
      return cached!;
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
        cached = await (listOnly ? readList() : readPresence());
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
      if (id && !cached.games.some((g) => g.id === id))
        return res.status(404).json({ success: false, code: 'game_not_found' });
      return res.json({ success: true, ...liveSnapshot(cached, id, personal, new Date(), listOnly) });
    } catch {
      return res.status(503).json({ success: false, code: 'live_unavailable' });
    }
  });
}
