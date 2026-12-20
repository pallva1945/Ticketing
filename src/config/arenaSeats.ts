import type { GameData } from '../types';
import { SalesChannel, TicketZone } from '../types';
import { fixtureDay } from '../utils/fixtureEligibility';

export const zoneNames = new Map<string, string>([
  ['Trib G', TicketZone.TRIB_G],
  ['Trib S', TicketZone.TRIB_S],
  ['Par O', TicketZone.PAR_O],
  ['Par E', TicketZone.PAR_E],
  ['Par Ex', TicketZone.PAR_EX],
  ['Courtside', TicketZone.COURTSIDE],
  ['Gall G', TicketZone.GALL_G],
  ['Gall S', TicketZone.GALL_S],
  ['Curva', TicketZone.CURVA],
  ['Ospiti', TicketZone.OSPITI],
  ['Skyboxes', TicketZone.SKYBOX],
  ['Stampa', 'Stampa'],
]);
export interface TierSale {
  zone: string;
  channel: string;
  fascia: string | null;
  tickets: number;
  revenue: number;
  comps: number;
}
export interface ZoneCapacity {
  tiers?: Record<string, { sellable: number; channels: Record<string, number> }>;
  name: string;
  total: number;
  nonSellable: number;
  sellable: number;
  reasons: Record<string, number>;
  occupied: number;
  channels: Record<string, number>;
}
export interface SeatCapacity {
  tierSales?: TierSale[];
  gm: string;
  date: string;
  season: string;
  total: number;
  sellable: number;
  occupied: number | null;
  zones: Record<string, ZoneCapacity>;
  nonSellable: number;
  blocked: { seat_label: string; zone: string; motivo: string }[];
}
export const fixtureKey = (gm: string, date: string) => `${date}|${gm.trim().toLowerCase()}`;
export const byFixture = (list: SeatCapacity[]) => new Map(list.map((c) => [fixtureKey(c.gm, c.date), c]));
export function withCapacity(game: GameData, lookup: Map<string, SeatCapacity>): GameData {
  if (!/^26[-/]27$/.test(game.season)) return game;
  const snapshot = lookup.get(fixtureKey(game.opponent, fixtureDay(game.date)));
  if (!snapshot) return { ...game, capacity: 0, zoneCapacities: {}, occupied: null, capacityMissing: true };
  const zones = Object.values(snapshot.zones);
  return {
    ...game,
    capacity: snapshot.sellable,
    zoneCapacities: Object.fromEntries(zones.map((z) => [z.name, z.sellable])),
    occupied: snapshot.occupied,
    occupancyZones: zones,
    tierSales: snapshot.tierSales,
    occupiedByZone: Object.fromEntries(zones.map((z) => [z.name, z.occupied])),
  };
}
export function occupancySlice(
  game: GameData,
  capacities: Record<string, number>,
  channels: string[],
  gameday: boolean,
) {
  if (!game.occupancyZones || game.occupied == null) return {};
  const dayChannels = new Set<string>([
    SalesChannel.TIX,
    SalesChannel.MP,
    SalesChannel.VB,
    SalesChannel.GIVEAWAY,
  ]);
  const occupiedByZone: Record<string, number> = {};
  let occupied = 0;
  for (const z of game.occupancyZones) {
    if (!(z.name in capacities)) continue;
    const count = Object.entries(z.channels).reduce(
      (sum, [key, n]) =>
        sum +
        ((!gameday || dayChannels.has(key)) && (channels.includes('All') || channels.includes(key)) ? n : 0),
      0,
    );
    occupiedByZone[z.name] = count;
    occupied += count;
  }
  return { occupied, occupiedByZone };
}
// Undefined = historical attendance-based metric; null = no seat records for this fixture.
export function occupancyPercent(games: GameData[]) {
  let numerator = 0,
    denominator = 0;
  for (const g of games)
    if (g.occupied !== null) {
      numerator += g.occupied ?? g.attendance;
      denominator += g.capacity;
    }
  return denominator ? (numerator / denominator) * 100 : 0;
}
