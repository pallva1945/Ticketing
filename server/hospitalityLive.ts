import {
  rooms,
  type Room,
  type LiveGame,
  type LiveSnapshot,
  type LiveGroup,
} from '../src/utils/hospitalityLive.js';

const rome = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Rome',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});
function day(value: string) {
  const m = value.match(/^(\d{1,4})[.\/-](\d{1,2})[.\/-](\d{2,4})/);
  if (!m) return '';
  const [y, d] = m[1].length === 4 ? [m[1], m[3]] : [m[3], m[1]];
  return `${y.length === 2 ? '20' : ''}${y}-${m[2].padStart(2, '0')}-${d.padStart(2, '0')}`;
}
// Convert a Rome wall-clock time without depending on the server timezone or a fixed UTC offset.
function instant(value: string, date: string) {
  if (!value) return 0;
  if (/^\d{4}-\d\d-\d\dT.*(?:Z|[+-]\d\d:?\d\d)$/i.test(value)) return Date.parse(value);
  const datePart = /[T\s,]/.test(value) ? day(value) : '';
  const time = value
    .slice(datePart ? value.search(/[T\s,]/) : 0)
    .match(/(?:^|[T\s,])(\d{1,2})[:.](\d{2})(?:[:.](\d{2}))?(?:[.,](\d{1,3}))?/);
  if (!time) return NaN;
  const nominal = Date.parse(
    `${datePart || date}T${time[1].padStart(2, '0')}:${time[2]}:${time[3] || '00'}Z`,
  );
  const offset = Date.parse(rome.format(nominal).replace(' ', 'T') + 'Z') - nominal;
  return nominal - offset + Number((time[4] || '').padEnd(3, '0'));
}
const iso = (t: number) => (t ? new Date(t).toISOString() : null);
type Row = Record<string, string>;
function parse([header = [], ...rows]: string[][], required: string[]) {
  const keys = header.map((k) => k.trim().toLowerCase());
  if (!required.every((k) => keys.includes(k))) throw Error('Invalid Live headers');
  return rows
    .filter((r) => r.some((x) => x.trim()))
    .map((r) => Object.fromEntries(keys.map((k, i) => [k, (r[i] || '').trim()])) as Row);
}
export function parseLive(movements: string[][], summary: string[][], liste?: string[][]) {
  const common = ['game_id', 'gm', 'gm_date', 'vip_area', 'wristband', 'company', 'user_full_name'];
  const scans = parse(movements, [...common, 'event', 'scan_time', 'received_at', 'hospitality_id', 'seat']);
  const guests = parse(summary, common);
  const passes = liste ? parse(liste, ['game_id', 'hospitality_id', 'uid', 'seat']) : [];
  const index = new Map<string, LiveGame>();
  for (const r of [...guests, ...scans]) {
    const date = day(r.gm_date);
    if (!date || !r.game_id) throw Error('Missing game identifier');
    if (!index.has(r.game_id)) index.set(r.game_id, { date, id: r.game_id, name: r.gm });
  }
  // A scheduled game can have passes before the first tablet upload.
  for (const r of passes) {
    const date = day(r.gm_date || '');
    if (r.game_id && date && !index.has(r.game_id)) index.set(r.game_id, { date, id: r.game_id, name: r.gm });
  }
  return { scans, guests, passes, games: [...index.values()].sort((a, b) => b.date.localeCompare(a.date)) };
}
type Person = { uid?: string; name: string; company: string; seat: string; at: number };
function group(list: Person[], personal: boolean): LiveGroup {
  if (personal)
    return {
      count: list.length,
      people: list.sort((a, b) => b.at - a.at).map(({ at, ...p }) => ({ ...p, enteredAt: iso(at) })),
    };
  const counts = new Map<string, number>();
  for (const p of list) counts.set(p.company, (counts.get(p.company) || 0) + 1);
  return {
    count: list.length,
    companies: [...counts]
      .map(([company, count]) => ({ company, count }))
      .sort((a, b) => b.count - a.count || a.company.localeCompare(b.company)),
  };
}
function room(v: string) {
  const name = rooms.find((x) => x.toLowerCase() === v.toLowerCase());
  if (!name) throw Error('Unknown room');
  return name;
}
export function liveSnapshot(
  data: ReturnType<typeof parseLive>,
  gameId: string,
  personal: boolean,
  now = new Date(),
): LiveSnapshot {
  const { games } = data;
  const game = gameId
    ? games.find((g) => g.id === gameId)
    : games.find((g) => g.date === rome.format(now).slice(0, 10)) || games[0];
  const passes = data.passes.filter((r) => r.game_id === game?.id && r.hospitality_id);
  const tickets = new Map(passes.map((p) => ['id:' + p.hospitality_id, p]));
  const scans = data.scans.filter((r) => r.game_id === game?.id),
    assigned = data.guests.filter((r) => r.game_id === game?.id);
  // Riepilogo has no hospitality_id. Bridge its wristbands to known movement IDs within this game only.
  const ids = new Map<string, string>();
  for (const r of scans) if (r.hospitality_id && r.wristband) ids.set(r.wristband, r.hospitality_id);
  function key(r: Row) {
    const id = r.hospitality_id || ids.get(r.wristband);
    return id ? 'id:' + id : r.wristband ? 'band:' + r.wristband : '';
  }
  const latest = new Map<
    string,
    { row: Row; at: number; received: number; seat: string; name: string; company: string }
  >();
  const entries = new Map<string, number>();
  const movements = new Set<string>();
  const arrivals = new Map<string, number>();
  let last = 0;
  for (const r of scans) {
    if (r.movement_id && movements.has(r.movement_id)) continue;
    if (r.movement_id) movements.add(r.movement_id);
    const id = key(r),
      at = instant(r.scan_time, game!.date),
      received = instant(r.received_at, game!.date) || at;
    if (!id || !at || !['in', 'out', 'arrivo'].includes(r.event)) throw Error('Invalid scan');
    if (r.event === 'in') entries.set(id, (entries.get(id) || 0) + 1);
    if (r.event === 'arrivo') arrivals.set(id, Math.max(arrivals.get(id) || 0, at));
    last = Math.max(last, at, received);
    const prev = latest.get(id);
    const newer = !prev || at > prev.at || (at === prev.at && received >= prev.received);
    const field = (value: string, old = '') => (newer ? value || old : old || value);
    latest.set(id, {
      ...(newer ? { row: r, at, received } : prev),
      seat: field(r.seat, prev?.seat),
      name: field(r.user_full_name, prev?.name),
      company: field(r.company, prev?.company),
    });
  }
  const inside = new Map<Room, Person[]>(rooms.map((r) => [r, []])),
    expected = new Map<Room, number>();
  const arena: Person[] = [],
    absent: Person[] = [];
  // Before Riepilogo exists use the actual issued passes, not fabricated scans or guest identities.
  if (!assigned.length)
    for (const p of passes)
      if (p.vip_area) assigned.push({ ...p, wristband: '', company: '', user_full_name: '' });
  for (const r of assigned) {
    const area = room(r.vip_area);
    expected.set(area, (expected.get(area) || 0) + 1);
    const scan = latest.get(key(r));
    if (scan) {
      scan.name ||= r.user_full_name;
      scan.company ||= r.company;
    } else absent.push({ name: r.user_full_name, company: r.company, seat: r.seat || '', at: 0 });
  }
  // Include walk-ins and uploads that precede the summary rebuild, without changing expected capacity.
  for (const { row, at, seat, name, company } of latest.values()) {
    const bucket = row.event === 'in' ? inside.get(room(row.vip_area))! : arena;
    const ticket = tickets.get(key(row));
    bucket.push({
      name,
      company,
      seat: ticket?.seat || seat,
      uid: ticket?.uid,
      at: row.event === 'out' ? arrivals.get(key(row)) || 0 : at,
    });
  }
  // Never include per-pass identifiers, seats, or movement times in the aggregate response.
  const positions: LiveSnapshot['seats'] = [];
  if (personal)
    for (const [id, ticket] of tickets) {
      const scan = latest.get(id);
      if ((!ticket.uid && !ticket.seat) || /^(yes|true|si|sì|1)$/i.test(scan?.row.walk_in || '')) continue;
      const current = scan?.row.event === 'in' ? room(scan.row.vip_area) : null;
      positions.push({
        uid: ticket.uid,
        seat: ticket.seat,
        status: current ? 'in' : scan ? 'arena' : 'absent',
        arrival: iso(arrivals.get(id) || 0),
        room: current,
        since: current ? iso(scan!.at) : null,
        entries: entries.get(id) || 0,
      });
    }
  const result = {} as LiveSnapshot['rooms'];
  for (const [area, list] of inside)
    result[area] = { ...group(list, personal), inside: list.length, expected: expected.get(area) || 0 };
  return {
    ...(personal ? { seats: positions } : {}),
    games,
    game: game || null,
    rooms: result,
    arena: group(arena, personal),
    notArrived: group(absent, personal),
    totals: {
      expected: assigned.length,
      inVip: latest.size - arena.length,
      inArena: arena.length,
      notArrived: absent.length,
    },
    lastScanAt: iso(last),
    generatedAt: now.toISOString(),
  };
}
