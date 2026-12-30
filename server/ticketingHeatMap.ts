import type { Request, RequestHandler } from 'express';
import { getBigQueryClient } from '../src/services/bigQueryService';
import { fixtureKey } from '../src/config/arenaSeats';
import { romeDay } from '../src/utils/fixtureEligibility';
import { seatCapacity } from './seatCapacity';

interface RegistryRow { seat_label: string; zone: string; fascia: string }
interface Sale { gm: string; day: string; label: string; revenue: number; paid: boolean; tickets: number; ga: number; advanceDays: number; advanceTickets: number }

// Keys come from the selected home fixtures, not opponent names alone (repeat opponents).
export async function ticketingHeatMap(keys: string[]) {
  const { games } = await seatCapacity();
  const today = romeDay();
  const selected = games.filter(g => g.date < today && keys.includes(fixtureKey(g.gm, g.date)));
  if (!keys.length || selected.length !== keys.length || selected.some(g => g.occupied == null))
    throw new Error('Missing played fixture or seat records');
  const bq = getBigQueryClient();
  const [[registry], [sales]] = await Promise.all([
    bq.query({ location: 'EU', query: 'SELECT seat_label, zone, fascia FROM `ticketing-migration.ticketing_migration.seat_registry_raw`' }),
    bq.query({ location: 'EU', params: { keys }, query: `
      WITH tickets AS (
        SELECT TRIM(gm) AS gm,
          CAST(PARSE_DATE('%d/%m/%Y', SPLIT(TRIM(Gm_Date_time),' ')[OFFSET(0)]) AS STRING) AS day,
          TRIM(seat_old) AS label, comercial_value, quantity, sell,
          SAFE.PARSE_DATE('%d/%m/%Y', SPLIT(TRIM(buy_date),' ')[OFFSET(0)]) AS purchased
        FROM \`ticketing-migration.ticketing_migration.CRM_2526\`
        WHERE season='26-27' AND gm IS NOT NULL AND seat_old IS NOT NULL
      )
      , timed AS (
        SELECT *, IF(UPPER(TRIM(sell))='TIX' AND comercial_value>0 AND quantity>0 AND purchased<=DATE(day),
          DATE_DIFF(DATE(day), purchased, DAY), NULL) AS leadDays
        FROM tickets WHERE CONCAT(day,'|',LOWER(gm)) IN UNNEST(@keys)
      )
      SELECT gm,day,label,SUM(comercial_value) AS revenue,LOGICAL_OR(comercial_value>0) AS paid,
        SUM(quantity) AS tickets, SUM(IF(UPPER(TRIM(sell))='GIVEAWAY', quantity, 0)) AS ga,
        SUM(IFNULL(leadDays,0)*quantity) AS advanceDays,
        SUM(IF(leadDays IS NULL,0,quantity)) AS advanceTickets
      FROM timed
      GROUP BY gm,day,label` }),
  ]);
  const perGame = new Map<string, Map<string, Sale>>();
  for (const row of sales as Sale[]) {
    const key = fixtureKey(row.gm,row.day);
    if (!perGame.has(key)) perGame.set(key,new Map());
    perGame.get(key)!.set(row.label,row);
  }
  const seats = (registry as RegistryRow[]).map(({seat_label,zone,fascia}) => ({
    label: seat_label, zone, fascia, available: 0, filled: 0, revenue: 0, paid: false, tickets: 0, ga: 0, advanceDays: 0, advanceTickets: 0,
  }));
  for (const game of selected) {
    const blocked = new Set(game.blocked.map(b => b.seat_label));
    const tickets = perGame.get(fixtureKey(game.gm,game.date));
    let filled = 0, available = 0;
    for (const seat of seats) {
      if (blocked.has(seat.label)) continue;
      available++;
      seat.available++;
      const ticket = tickets?.get(seat.label);
      if (!ticket) continue;
      filled++;
      seat.filled++;
      seat.revenue += Number(ticket.revenue);
      // Occupancy counts each seat once per game; ticket and GA volumes count issued tickets.
      seat.tickets += Number(ticket.tickets);
      seat.ga += Number(ticket.ga);
      seat.advanceDays += Number(ticket.advanceDays);
      seat.advanceTickets += Number(ticket.advanceTickets);
      seat.paid ||= ticket.paid;
    }
    if (available !== game.sellable || filled !== game.occupied)
      throw new Error('Capacity and heat map snapshots differ');
  }
  return seats;
}

export function heatMapHandler(access: (req: Request) => Promise<true | 401 | 403>): RequestHandler {
  return async (req,res) => {
    res.set('Cache-Control','private, no-store');
    try {
      const allowed = await access(req);
      if (allowed !== true) { res.sendStatus(allowed); return; }
      const keys = req.body?.keys;
      if (!Array.isArray(keys) || !keys.length || keys.length > 100 ||
          keys.some(k => typeof k !== 'string' || k.length > 200)) {
        res.sendStatus(400); return;
      }
      res.json(await ticketingHeatMap(keys));
    } catch { res.status(503).json({code:'ticketing_heat_map_unavailable'}); }
  };
}
