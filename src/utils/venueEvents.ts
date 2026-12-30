export interface VenueEvent {
  date: string; name: string; type: string; venue: string; status: string;
  revenue: number | null; days: number | null;
}

export function summarizeEvents(events: VenueEvent[]) {
  const venues = [...new Set(events.map(e => e.venue).filter(Boolean))].sort();
  // The sheet also contains monthly accounting entries, not Arena bookings.
  const bookings = events.filter(e => /^arena$/i.test(e.venue) &&
    /^(game|event|birthday|rental)$/i.test(e.type) && !/\b(grant|monthly release)\b/i.test(e.name));
  const types = [...new Set(bookings.map(e => e.type))].map(name => ({
    name, value: bookings.filter(e => e.type === name).length,
  }));
  const occupied = new Map<string,number>();
  for (const e of bookings) {
    // Sum activity-days independently, splitting multi-day events at month boundaries.
    const start = Date.parse(e.date);
    for (let left = Math.min(366,e.days ?? 0), day = start; left > 0; left--, day += 86400000) {
      const key = new Date(day).toISOString().slice(0,10);
      occupied.set(key, (occupied.get(key) ?? 0) + Math.min(1,left));
    }
  }
  const monthKeys = [...new Set([...events.map(e=>e.date),...occupied.keys()].map(d=>d.slice(0,7)))].sort();
  const months = monthKeys.filter(key=>key<='2027-06').map(key => {
    const rows = bookings.filter(e=>e.date.startsWith(key)).sort((a,b)=>a.date.localeCompare(b.date));
    const used = [...occupied].reduce((n,[d,v])=>d.startsWith(key)?n+v:n,0);
    const length = new Date(Date.parse(`${key}-01`) + 31*86400000);
    length.setUTCDate(0);
    const total = events.reduce((sum,e)=>sum+(e.date.startsWith(key)?e.revenue??0:0),0);
    return {key, rows, used, available:Math.max(0,length.getUTCDate()-used), total,
      eventRevenue:rows.reduce((sum,e)=>sum+(e.revenue??0),0)};
  });
  const activityDays = months.reduce((sum,m)=>sum+m.used,0);
  const gameDays = bookings.reduce((sum,e)=>sum+(/^game$/i.test(e.type) ? e.days ?? 0 : 0),0);
  const peakDays = Math.max(0,...months.map(m=>m.used));
  const usage = {
    activityDays, gameDays, otherDays:activityDays-gameDays,
    peakDays, peakMonths:months.filter(m=>peakDays>0 && m.used===peakDays).map(m=>m.key),
  };
  return {venues,types,months,usage,total:months.reduce((sum,m)=>sum+m.total,0)};
}
