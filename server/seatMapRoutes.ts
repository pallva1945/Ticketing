import type { Request, RequestHandler } from 'express';
import { getBigQueryClient } from '../src/services/bigQueryService';

const queries = {
  games: `WITH fixtures AS (
            SELECT gm, Gm_Date_time AS date, season, competition,
                   COUNT(competition) OVER (PARTITION BY season, gm, competition) AS votes
            FROM \`ticketing-migration.ticketing_migration.CRM_2526\`
            WHERE season = @season AND gm IS NOT NULL
          )
          SELECT DISTINCT gm, date, season,
                 FIRST_VALUE(competition) OVER (
                   PARTITION BY season, gm ORDER BY votes DESC, competition
                 ) AS competition
          FROM fixtures`,
  seats: `SELECT CAST(uid AS STRING) AS uid, game_id, seat_old, user_name, user_last_name, name, last_name, sell,
                 discount_type, giveawaytype, comercial_value, buy_date, Gm_Date_time
          FROM \`ticketing-migration.ticketing_migration.CRM_2526\`
          WHERE season = @season AND LOWER(TRIM(gm)) = LOWER(TRIM(@gm))`,
};
const ttl = 10 * 60 * 1000;
type Access = (req: Request) => Promise<true | 401 | 403>;

export function seatMapHandler(kind: keyof typeof queries, access: Access): RequestHandler {
  // Each route owns a bounded cache. Share concurrent reads, never authorization.
  const cache = new Map<string, { expires: number; rows: Promise<unknown[]> }>();
  return async (req, res) => {
    res.set('Cache-Control', 'private, no-store');
    try {
      const allowed = await access(req);
      if (allowed !== true) {
        res.status(allowed).json({ code: allowed === 401 ? 'not_authenticated' : 'crm_access_required' });
        return;
      }
      const season = typeof req.query.season === 'string' ? req.query.season.trim() : '';
      const gm = typeof req.query.gm === 'string' ? req.query.gm.trim() : '';
      if (!/^\d{2}-\d{2}$/.test(season) || (kind === 'seats' && (!gm || gm.length > 200))) {
        res.status(400).json({ code: 'invalid_fixture' });
        return;
      }
      const params = kind === 'games' ? { season } : { season, gm };
      const key = JSON.stringify(params);
      const now = Date.now();
      for (const [id, entry] of cache) if (entry.expires <= now) cache.delete(id);
      let entry = cache.get(key);
      if (!entry) {
        const rows = getBigQueryClient().query({ query: queries[kind], location: 'EU', params })
          .then(([results]) => results);
        if (cache.size >= 24) cache.delete(cache.keys().next().value!);
        entry = { expires: now + ttl, rows };
        cache.set(key, entry);
        rows.catch(() => { if (cache.get(key)?.rows === rows) cache.delete(key); });
      }
      res.json(await entry.rows);
    } catch {
      res.status(503).json({ code: 'seat_map_unavailable' });
    }
  };
}
