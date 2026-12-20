import { SalesChannel, TicketZone, type GameData } from '../types';

export const seatTiers = ['Premium', 'Select', 'Standard', 'Popular'] as const;
export interface TierFilters {
  zones: string[];
  channels: string[];
  ignoreOspiti: boolean;
  gameday: boolean;
}
const day = new Set<string>([SalesChannel.TIX, SalesChannel.MP, SalesChannel.VB, SalesChannel.GIVEAWAY]);
export function ticketFilter({ zones, channels, ignoreOspiti, gameday }: TierFilters) {
  const zoneOK = (zone: string) => !(ignoreOspiti && zone === TicketZone.OSPITI) &&
    (zones.includes('All') || zones.includes(zone));
  const channelOK = (channel: string) => (!gameday || day.has(channel)) &&
    (channels.includes('All') || channels.includes(channel));
  return { zoneOK, channelOK, saleOK: (s: {zone: string; channel: string}) => zoneOK(s.zone) && channelOK(s.channel) };
}

const ratio = (n: number, d: number) => d ? n / d : null;
export function tierSummary(games: GameData[], filters: TierFilters) {
  const { zoneOK, channelOK, saleOK } = ticketFilter(filters);
  const cards = seatTiers.map(name => ({name, seats: 0, occupied: 0, tickets: 0, comps: 0, revenue: 0}));
  const missing = { tickets: 0, revenue: 0 };
  const noRecords = { tickets: 0, revenue: 0, games: 0 };
  let totalSeats = 0, totalRevenue = 0;
  for (const game of games) {
    if (!game.occupancyZones || !game.tierSales) return null;
    const page = game.salesBreakdown.filter(saleOK);
    if (!game.tierSales.length) {
      // An aggregate-only fixture has no basis for allocating sales or occupancy.
      noRecords.games++;
      noRecords.tickets += game.salesBreakdown.length ? page.reduce((n,s) => n+s.quantity,0) : game.attendance;
      const revenue = game.salesBreakdown.length ? page.reduce((n,s) => n+s.revenue,0) :
        filters.zones.includes('All') && filters.channels.includes('All') && !filters.ignoreOspiti ? game.totalRevenue : 0;
      noRecords.revenue += revenue;
      totalRevenue += revenue;
      continue;
    }
    for (const z of game.occupancyZones) {
      if (!zoneOK(z.name)) continue;
      totalSeats += z.sellable;
      if (Object.values(z.tiers ?? {}).reduce((n,t) => n+t.sellable,0) !== z.sellable) return null;
      for (const card of cards) {
        const tier = z.tiers?.[card.name];
        if (!tier) continue;
        card.seats += tier.sellable;
        for (const [channel,count] of Object.entries(tier.channels)) if (channelOK(channel)) card.occupied += count;
      }
    }
    const rows = game.tierSales.filter(saleOK);
    totalRevenue += game.salesBreakdown.length ? page.reduce((n,s) => n+s.revenue,0) : rows.reduce((n,s) => n+s.revenue,0);
    for (const row of rows) {
      const card = cards.find(c => c.name === row.fascia);
      if (!card) {
        missing.tickets += row.tickets;
        missing.revenue += row.revenue;
        continue;
      }
      card.tickets += row.tickets;
      card.comps += row.comps;
      // Use the actual KPI line for a wholly assigned zone/channel (Extended DB can
      // round pass revenue). Never spread a difference across mixed or missing tiers.
      const line = page.find(s => s.zone === row.zone && s.channel === row.channel);
      card.revenue += line && line.quantity === row.tickets &&
        !rows.some(s => s !== row && s.zone === row.zone && s.channel === row.channel)
        ? line.revenue : row.revenue;
    }
  }
  return { missing, noRecords, totalSeats, totalRevenue, cards: cards.map(c => ({...c,
    seatShare: ratio(c.seats,totalSeats), revenueShare: ratio(c.revenue,totalRevenue),
    occupancy: ratio(c.occupied,c.seats), perPaid: ratio(c.revenue,c.tickets-c.comps),
    revpas: ratio(c.revenue,c.seats), compShare: ratio(c.comps,c.tickets),
  })) };
}
