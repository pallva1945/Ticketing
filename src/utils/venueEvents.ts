export interface VenueEvent {
  date: string; name: string; type: string; venue: string; status: string;
  revenue: number | null; days: number | null;
}

export function summarizeEvents(events: VenueEvent[]) {
  const venues = [...new Set(events.map(e => e.venue).filter(Boolean))].sort();
  const types = [...new Set(events.map(e => e.type))].map(name => ({
    name: name || '—', value: events.filter(e => e.type === name).length,
  }));
  const monthKeys = [...new Set(events.map(e => e.date.slice(0,7)))].sort();
  const months = monthKeys.map(key => {
    const rows = events.filter(e => e.date.startsWith(key));
    // Report fractional days as entered in the activity month, not inferred calendar occupancy.
    const usage = venues.map(venue => rows.reduce((sum,e) => sum + (e.venue === venue ? e.days ?? 0 : 0),0));
    return { key, rows, usage, total: rows.reduce((sum,e) => sum + (e.revenue ?? 0),0) };
  });
  return { venues, types, months, total:months.reduce((sum,m) => sum+m.total,0) };
}
