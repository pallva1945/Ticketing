import {
  rooms,
  type Room,
  type LiveGame,
  type LiveSnapshot,
  type LiveGroup,
  type SeatPresence,
  type PresenceStatus,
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
export function parseLive(movements: string[][], summary: string[][], liste?: string[][], listOnly = false) {
  const common = ['game_id', 'gm', 'gm_date', 'vip_area', 'wristband', 'company', 'user_full_name'];
  const scans = listOnly
    ? []
    : parse(movements, [...common, 'event', 'scan_time', 'received_at', 'hospitality_id', 'seat']);
  const guests = listOnly ? [] : parse(summary, common);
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
type Person = {
  extra?: boolean;
  status?: PresenceStatus;
  room?: Room | null;
  uid?: string;
  name: string;
  company: string;
  seat: string;
  at: number;
};
function group(list: Person[], personal: boolean, splitByStatus = false): LiveGroup {
  if (personal)
    return {
      count: list.length,
      people: list.sort((a, b) => b.at - a.at).map(({ at, ...p }) => ({ ...p, enteredAt: iso(at) })),
    };
  const counts = new Map<string, { count: number; extras?: number; byStatus?: Record<PresenceStatus, number> }>();
  for (const p of list) {
    const row = counts.get(p.company) ?? { count: 0 };
    row.count++;
    if (p.extra) row.extras = (row.extras ?? 0) + 1;
    // Only the remaining roster mixes statuses. Never send individual records for this split.
    if (splitByStatus && p.status) {
      row.byStatus ??= { in: 0, arena: 0, absent: 0 };
      row.byStatus[p.status]++;
    }
    counts.set(p.company, row);
  }
  return {
    count: list.length,
    companies: [...counts]
      .map(([company, totals]) => ({ company, ...totals }))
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
  listOnly = false,
  tipOff = '',
  asOf = now,
) {
  const { games } = data;
  const game = gameId
    ? games.find((g) => g.id === gameId)
    : games.find((g) => g.date === rome.format(now).slice(0, 10)) || games[0];
  const passes = data.passes.filter((r) => r.game_id === game?.id && r.hospitality_id);

  // Selector dates include Rome tip-off. Direct API requests can use Liste.gm_time.
  const start = game && !listOnly && ((day(tipOff) === game.date && instant(tipOff, game.date)) ||
    instant(passes.find(p => p.gm_time)?.gm_time || '', game.date));
  const closed = !!game && !listOnly && (game.date < rome.format(now).slice(0, 10) ||
    (!!start && now.getTime() > start + 3 * 3600000));
  const scans = listOnly ? [] : data.scans.filter((r) => r.game_id === game?.id);
  const assigned = passes.some((p) => p.vip_area)
    ? passes
    : data.guests.filter((r) => r.game_id === game?.id);
  const tickets = new Map(passes.map((p) => ['id:' + p.hospitality_id, p]));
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
  const buckets = () => new Map<Room, Person[]>(rooms.map((r) => [r, []]));
  const listed = buckets(),
    inside = buckets(),
    remaining = buckets();
  const arena: Person[] = [],
    absent: Person[] = [];
  // One presence entry per ticket/seat. Keep unseated passes in the same counting pass,
  // but never expose their internal fallback keys to the client.
  const presence = new Map<string, { state: SeatPresence; person: Person; assigned?: Room }>();
  const seen = new Set<string>();
  function add(id: string, pass?: Row) {
    if (seen.has(id)) return;
    seen.add(id);
    const scan = latest.get(id),
      ticket = tickets.get(id) ?? pass;
    const walkIn = /^(yes|true|si|sì|1)$/i.test(scan?.row.walk_in || '');
    const uid = walkIn ? '' : ticket?.uid || '',
      seat = walkIn ? '' : ticket?.seat || '';
    // Do not synthesize an exit or a duration for an unclosed stay.
    const current = !closed && scan?.row.event === 'in' ? room(scan.row.vip_area) : null;
    const status = current ? 'in' : scan ? 'arena' : 'absent';
    const state: SeatPresence = {
      source: 'premium',
      uid,
      seat,
      status,
      room: current,
      arrival: iso(arrivals.get(id) || 0),
      since: current ? iso(scan!.at) : null,
      entries: entries.get(id) || 0,
    };
    const person: Person = {
      ...(!pass && scan && !ticket ? { extra: true } : {}),
      name: ticket?.user_full_name || scan?.name || '',
      company: ticket?.company || scan?.company || '',
      seat: seat || scan?.seat || '',
      uid,
      at: current ? scan!.at : arrivals.get(id) || 0,
      status,
      room: current,
    };
    const area = pass?.vip_area ? room(pass.vip_area) : undefined;
    if (area) listed.get(area)!.push({ ...person, at: 0, status: undefined, room: undefined });
    const positionKey = uid ? 'uid:' + uid : seat ? 'seat:' + seat : 'pass:' + id;
    // Multiple passes may share a printed seat; count the people independently.
    presence.set(presence.has(positionKey) ? 'pass:' + id : positionKey, { state, person, assigned: area });
  }
  assigned.forEach((p, i) => add(key(p) || `unassigned:${i}`, p));
  if (listOnly) {
    const result = Object.fromEntries(
      rooms.map((area) => {
        const roster = group(listed.get(area)!, personal);
        return [area, { expected: roster.count, listed: roster }];
      }),
    );
    return { game: game || null, rooms: result };
  }
  for (const id of latest.keys()) add(id);
  for (const [id, ticket] of tickets) if (!seen.has(id)) add(id, ticket);
  const positions: SeatPresence[] = [];
  let inVip = 0, extras = 0, skyboxScanned = 0;
  for (const { state, person, assigned: area } of presence.values()) {
    if (state.status === 'in') inside.get(state.room!)!.push(person);
    // Room headcounts include every person. Only scanner-equipped rosters
    // participate in the expected-vs-present reconciliation.
    if (person.extra) extras++;
    else if (area === 'Skybox') {
      if (state.status !== 'absent') skyboxScanned++;
    } else if (area) {
      if (state.status === 'in') inVip++;
      else (state.status === 'arena' ? arena : absent).push(person);
    }
    if (area && state.room !== area) remaining.get(area)!.push(person);
    if (personal && (state.uid || state.seat)) positions.push(state);
  }
  const result = {} as LiveSnapshot['rooms'];
  for (const [area, list] of inside) {
    const roster = group(listed.get(area)!, personal);
    result[area] = {
      ...group(list, personal),
      inside: list.length,
      expected: roster.count,
      listed: roster,
      remaining: group(remaining.get(area)!, personal, true),
    };
  }
  return {
    ...(personal ? { seats: positions } : {}),
    games,
    game: game || null,
    rooms: result,
    arena: group(arena, personal),
    notArrived: group(absent, personal),
    closed,
    skyboxScanned,
    totals: {
      expected: rooms.reduce((sum, name) => name === 'Skybox' ? sum : sum + listed.get(name)!.length, 0),
      extras,
      inVip,
      inArena: arena.length,
      notArrived: absent.length,
    },
    lastScanAt: iso(last),
    generatedAt: asOf.toISOString(),
  } satisfies LiveSnapshot;
}
