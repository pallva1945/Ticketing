import { sponsorIndex } from './sponsors';
import type { CRMContact, CRMFlag, CRMLiveSourceId, CRMPersonRow, CRMRole, CRMSourceData, CRMTransaction } from './types';
import { LIVE_SOURCE_IDS } from './types';
import { resolveIdentities } from './identity';
import { ageFromIso, foldText, normalizeEmail, titleCase } from './normalize';

/**
 * Unified CRM database (server only): people from the visible sources, linked by identity.ts,
 * with per-season and all-time aggregates. Only paginated views and one profile at a time leave
 * the server.
 */

export interface PersonAgg {
  sources: CRMLiveSourceId[];
  ticketingSpend: number; ticketsBought: number; ticketsUsed: number;
  merchSpend: number; merchOrders: number;
  hospitalitySpend: number;
  membershipSpend: number; membership: CRMPersonRow['membership'];
  totalSpend: number;
  firstSeen: string; lastActivity: string; firstSource: CRMLiveSourceId | null;
  /** Holds an ABB (season ticket) of the season, as buyer or holder. */
  abb: boolean;
}

export interface PersonRecord {
  id: string;
  type: 'person' | 'company';
  name: string; email: string; phone: string; dob: string; age: number | null; gender: 'M' | 'F' | '';
  province: string; city: string;
  roles: CRMRole[]; flags: CRMFlag[];
  /** E-mails this person uses that are shared by more than SHARED_EMAIL_NAMES names in the same role. */
  sharedEmails: string[];
  marketingConsent: boolean | undefined;
  sponsors?: CRMPersonRow['sponsors'];
  school?: string;
  contactSources: CRMLiveSourceId[];
  search: string;
  contacts: number[];
  txs: number[];
  all: PersonAgg;
  bySeason: Map<string, PersonAgg>;
}

export interface UnifiedDB {
  hospitality?: CRMSourceData['hospitality'];
  sponsors?: ReturnType<typeof sponsorIndex>;
  builtAt: string;
  today: string;
  visible: CRMLiveSourceId[];
  missing: { source: CRMLiveSourceId; code: string }[];
  warnings: string[];
  people: PersonRecord[];
  byId: Map<string, PersonRecord>;
  contacts: CRMContact[];
  transactions: CRMTransaction[];
  /** Money not linked to a person or company: anonymous sales and rows with no name or e-mail. */
  anonymous: { source: CRMLiveSourceId; season: string; date: string; amountNet: number }[];
  seasons: string[];
  currentSeason: string;
  previousSeason: string;
  sourceTotals: Record<string, number>;
}

const cents = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
const mostFrequent = (values: string[]) => {
  const counts = new Map<string, number>();
  for (const v of values) if (v) counts.set(v, (counts.get(v) || 0) + 1);
  let best = '', n = 0;
  for (const [v, c] of counts) if (c > n || (c === n && v < best)) { best = v; n = c; }
  return best;
};

const emptyAgg = (): PersonAgg => ({
  sources: [], ticketingSpend: 0, ticketsBought: 0, ticketsUsed: 0, merchSpend: 0, merchOrders: 0,
  hospitalitySpend: 0, membershipSpend: 0, membership: null, totalSpend: 0, firstSeen: '', lastActivity: '', firstSource: null, abb: false,
});

function addTx(agg: PersonAgg, t: CRMTransaction) {
  if (!agg.sources.includes(t.source)) agg.sources.push(t.source);
  if (t.kind === 'ticket_bought') { agg.ticketingSpend += t.amountNet; agg.ticketsBought += t.quantity; }
  if (t.kind === 'ticket_used') agg.ticketsUsed += t.quantity;
  if ((t.kind === 'ticket_bought' || t.kind === 'ticket_used') && t.category === 'ABB') agg.abb = true;
  if (t.kind === 'merch_order') { agg.merchSpend += t.amountNet; agg.merchOrders += 1; }
  if (t.source === 'hospitality') agg.hospitalitySpend += t.amountNet;
  if (t.kind === 'membership') {
    agg.membershipSpend += t.amountNet;
    agg.membership = { package: t.category, status: t.status || '' };
  }
  if (t.date) {
    if (!agg.firstSeen || t.date < agg.firstSeen) { agg.firstSeen = t.date; agg.firstSource = t.source; }
    if (!agg.lastActivity || t.date > agg.lastActivity) agg.lastActivity = t.date;
  }
}
const finish = (agg: PersonAgg) => {
  agg.ticketingSpend = cents(agg.ticketingSpend); agg.merchSpend = cents(agg.merchSpend); agg.membershipSpend = cents(agg.membershipSpend);
  agg.hospitalitySpend = cents(agg.hospitalitySpend);
  agg.totalSpend = cents(agg.hospitalitySpend + agg.ticketingSpend + agg.merchSpend + agg.membershipSpend);
  agg.sources.sort((a, b) => LIVE_SOURCE_IDS.indexOf(a) - LIVE_SOURCE_IDS.indexOf(b));
};

export const seasonLabel = (startYear: number) => `${String(startYear).slice(-2)}/${String(startYear + 1).slice(-2)}`;
export function seasonsAround(today: string) {
  const [y, m] = today.split('-').map(Number);
  const start = m >= 7 ? y : y - 1;
  return { current: seasonLabel(start), previous: seasonLabel(start - 1) };
}

export function buildUnifiedDB(input: {
  sources: CRMSourceData[]; visible: CRMLiveSourceId[]; missing: { source: CRMLiveSourceId; code: string }[]; today: string;
}): UnifiedDB {
  const contacts: CRMContact[] = [];
  const transactions: CRMTransaction[] = [];
  const anonymous: UnifiedDB['anonymous'] = [];
  const warnings: string[] = [];
  const sourceTotals: Record<string, number> = {};
  for (const s of input.sources) {
    // Loops, not push(...spread): sources hold 100k+ rows (call-stack limit).
    for (const c of s.contacts) contacts.push(c);
    for (const t of s.transactions) transactions.push(t);
    s.anonymous.forEach(a => anonymous.push({ source: s.source, ...a }));
    sourceTotals[s.source] = cents(s.totalNet);
    warnings.push(...s.warnings);
  }
  const contactIndex = new Map<string, number>();
  contacts.forEach((c, i) => contactIndex.set(`${c.source}|${c.ref}`, i));
  const txByContact = new Map<number, number[]>();
  transactions.forEach((t, i) => {
    const ci = contactIndex.get(`${t.source}|${t.contactRef}`);
    // A transaction whose record is missing is still money of the source: count it as not linked.
    if (ci === undefined) { anonymous.push({ source: t.source, season: t.season, date: t.date, amountNet: t.amountNet }); return; }
    if (!txByContact.has(ci)) txByContact.set(ci, []);
    txByContact.get(ci)!.push(i);
  });

  // Company accounts are keyed by the database, not fuzzy company names. Only confirmed
  // link rows may connect them with ticketing. People use the existing identity rules.
  const sponsors = input.sources.find(s => s.source === 'sponsorship')?.sponsors;
  const accountKeys = new Set(sponsors?.accounts.map(a => a.sponsor_key));
  const identities = resolveIdentities(sponsors ? contacts.map(c => c.role === 'sponsor company' || (c.hostKey && accountKeys.has(c.hostKey))
    ? {...c, lastName:`Sponsor account ${c.sponsorKey ?? c.hostKey}`} : c) : contacts);
  const accountSeasons = new Map(sponsors?.accounts.map(a => [a.sponsor_key,(a.season_list || '').split(',').map(s=>s.trim()).filter(Boolean)]));
  const people: PersonRecord[] = identities.map(identity => {
    const cs = identity.members.map(i => contacts[i]);
    const txs = identity.members.flatMap(i => txByContact.get(i) || []);
    const weight = (i: number) => 1 + (txByContact.get(i)?.length || 0);
    const weighted = (pick: (c: CRMContact) => string) => mostFrequent(identity.members.flatMap(i => Array(Math.min(weight(i), 50)).fill(pick(contacts[i]))));
    const name = identity.type === 'company'
      ? weighted(c => `${c.firstName} ${c.lastName}`.trim())
      : weighted(c => [c.firstName, c.lastName].map(s => s.trim()).filter(Boolean).join(' '));
    const dob = weighted(c => c.dob);
    const all = emptyAgg();
    const bySeason = new Map<string, PersonAgg>();
    for (const ti of txs) {
      const t = transactions[ti];
      addTx(all, t);
      if (t.season) {
        if (!bySeason.has(t.season)) bySeason.set(t.season, emptyAgg());
        addTx(bySeason.get(t.season)!, t);
      }
    }
    const program = cs.flatMap(c => c.program ? [c.program] : []);
    if (program.length) {
      // Preserve every recorded amount and status. The list is not dated, so it is not a sale in any season.
      const tiers = [...new Set(program.map(r => r.tier).filter(Boolean))].sort();
      const tier = tiers.join(' · ');
      all.membership = { ...(all.membership ?? { package: mostFrequent(program.map(r => r.package)), status: 'List only' }), tier, tiers };
      for (const agg of bySeason.values()) if (agg.membership) agg.membership.tier = tier;
    }
    const students = cs.flatMap(c => c.student ? [c.student] : []);
    const school = [...new Set(students.map(r => r.school).filter(Boolean))].join(' · ');
    for (const { edition } of students) if (edition) {
      const agg = bySeason.get(edition) ?? emptyAgg();
      if (!agg.sources.includes('schoolCup')) agg.sources.push('schoolCup');
      bySeason.set(edition, agg);
    }
    for (const c of cs) if (c.sponsorKey) {
      const seasons = c.isCompany ? accountSeasons.get(c.sponsorKey) ?? [] : c.sponsorSeason ? [c.sponsorSeason] : [];
      for (const season of seasons) {
        const agg = bySeason.get(season) ?? emptyAgg();
        if (!agg.sources.includes('sponsorship')) agg.sources.push('sponsorship');
        bySeason.set(season,agg);
      }
    }
    const contactSources = [...new Set(cs.map(c => c.source))].sort((a, b) => LIVE_SOURCE_IDS.indexOf(a) - LIVE_SOURCE_IDS.indexOf(b));
    // Contacts without transactions (e.g. shop accounts with no sale) still place the person in the source.
    for (const s of contactSources) if (!all.sources.includes(s)) all.sources.push(s);
    finish(all);
    bySeason.forEach(finish);
    const consents = cs.map(c => c.marketingConsent).filter(v => v !== undefined);
    const emails = cs.map(c => normalizeEmail(c.email));
    const displayName = titleCase(name || mostFrequent(emails) || '—');
    return {
      id: identity.id, type: identity.type, name: displayName,
      email: weighted(c => normalizeEmail(c.email)), phone: weighted(c => c.phone), dob,
      age: identity.type === 'person' ? ageFromIso(dob, input.today) : null,
      gender: weighted(c => c.gender) as 'M' | 'F' | '',
      // Sources already normalise these: province = code or '', city = name or '' (placeholders removed).
      province: weighted(c => c.province.trim().toUpperCase()), city: titleCase(weighted(c => c.city.trim())),
      roles: [...new Set(cs.map(c => c.role))], flags: identity.flags, sharedEmails: identity.sharedEmails,
      marketingConsent: consents.length ? consents.includes(true) : undefined,
      contactSources, school: school || undefined,
      search: foldText([school, ...new Set(cs.map(c => `${c.firstName} ${c.lastName}`)), ...new Set(emails), ...new Set(cs.map(c => c.phone))].join(' ')),
      contacts: identity.members, txs, all, bySeason,
    };
  });

  const { current, previous } = seasonsAround(input.today);
  const seasons = [...new Set([current, ...[...accountSeasons.values()].flat(), ...transactions.map(t => t.season).filter(Boolean), ...contacts.flatMap(c => c.student?.edition ? [c.student.edition] : [])])].sort().reverse();
  const db: UnifiedDB = {
    hospitality: input.sources.find(s=>s.source==='hospitality')?.hospitality,
    builtAt: new Date().toISOString(), today: input.today, visible: input.visible, missing: input.missing, warnings: [...new Set(warnings)],
    people, byId: new Map(people.map(p => [p.id, p])), contacts, transactions, anonymous,
    seasons, currentSeason: current, previousSeason: previous, sourceTotals,
  };
  if (sponsors) db.sponsors = sponsorIndex(db,sponsors);
  return db;
}

/* ───────────────────────────── Views ───────────────────────────── */

export const viewOf = (p: PersonRecord, season: string): PersonAgg | null => (season ? p.bySeason.get(season) ?? null : p.all);

export function toRow(p: PersonRecord, season: string): CRMPersonRow {
  const v = viewOf(p, season) ?? emptyAgg();
  return {
    id: p.id, name: p.name, type: p.type, email: p.email, phone: p.phone, age: p.age, province: p.province,
    sources: v.sources, roles: p.roles, sponsors:p.sponsors, school: v.sources.includes('schoolCup') ? p.school : undefined,
    ticketingSpend: v.ticketingSpend, ticketsBought: v.ticketsBought, ticketsUsed: v.ticketsUsed,
    merchSpend: v.merchSpend, merchOrders: v.merchOrders, membership: v.membership, membershipSpend: v.membershipSpend,
    hospitalitySpend: v.hospitalitySpend, totalSpend: v.totalSpend, firstSeen: v.firstSeen, lastActivity: v.lastActivity, flags: p.flags,
  };
}

export const CROSS_SELL = [
  { id: 'tix_no_merch', needs: ['ticketing', 'merchandising'] },
  { id: 'merch_no_tix', needs: ['ticketing', 'merchandising'] },
  { id: 'abb_no_member', needs: ['ticketing', 'membership'] },
  { id: 'member_no_merch', needs: ['membership', 'merchandising'] },
  { id: 'guest_no_tix', needs: ['hospitality','ticketing'] },
  { id: 'buyer_no_hospitality', needs: ['hospitality','ticketing'] },
  { id: 'guest_no_merch', needs: ['hospitality','merchandising'] },
  { id: 'lapsed', needs: [] },
] as const;
export type CrossSellId = typeof CROSS_SELL[number]['id'];

export function inSegment(db: UnifiedDB, p: PersonRecord, segment: CrossSellId, season: string): boolean {
  const v = viewOf(p, season);
  switch (segment) {
    case 'tix_no_merch': return !!v && v.ticketsBought > 0 && !v.sources.includes('merchandising');
    case 'merch_no_tix': return !!v && v.merchOrders > 0 && !v.sources.includes('ticketing');
    case 'abb_no_member': {
      const cur = p.bySeason.get(db.currentSeason);
      return !!cur?.abb && !cur.sources.includes('membership') && p.all.membership?.tier === undefined;
    }
    case 'member_no_merch': return !!v && !!v.membership && !v.sources.includes('merchandising');
    case 'guest_no_tix': return !!v && v.sources.includes('hospitality') && !v.ticketsBought;
    case 'buyer_no_hospitality': return !!v && v.ticketsBought > 0 && !v.sources.includes('hospitality');
    case 'guest_no_merch': return !!v && v.sources.includes('hospitality') && !v.merchOrders;
    case 'lapsed': return p.bySeason.has(db.previousSeason) && !p.bySeason.has(db.currentSeason);
  }
}

export interface PeopleFilters {
  sponsor?: string; relation?: string;
  q?: string; sources?: CRMLiveSourceId[]; combo?: string; season?: string; type?: 'person' | 'company' | 'all';
  hasEmail?: 'yes' | 'no' | ''; province?: string; segment?: CrossSellId | ''; sort?: string;
}

export const SORT_KEYS = ['name', 'type', 'email', 'phone', 'age', 'province', 'ticketingSpend', 'ticketsUsed', 'merchSpend', 'membershipSpend', 'hospitalitySpend', 'totalSpend', 'firstSeen', 'lastActivity'] as const;

export function filterPeople(db: UnifiedDB, f: PeopleFilters): CRMPersonRow[] {
  const season = f.season && db.seasons.includes(f.season) ? f.season : '';
  const type = f.type || 'person';
  const words = foldText(f.q || '').split(' ').filter(Boolean);
  const digits = (f.q || '').replace(/[^\d]/g, '');
  const province = (f.province || '').trim().toUpperCase();
  const segmentDef = CROSS_SELL.find(s => s.id === f.segment);
  const segmentOk = segmentDef && segmentDef.needs.every(s => db.visible.includes(s as CRMLiveSourceId));
  const rows: CRMPersonRow[] = [];
  for (const p of db.people) {
    if (type !== 'all' && p.type !== type) continue;
    const v = viewOf(p, season);
    if (!v || !v.sources.length) continue;
    if ((f.sponsor || f.relation) && !p.sponsors?.some(r => (!f.sponsor || r.key === f.sponsor) && (!f.relation || r.relation === f.relation))) continue;
    if (f.sources?.length && !f.sources.every(s => v.sources.includes(s))) continue;
    if (f.combo && v.sources.join('+') !== f.combo) continue;
    if (f.hasEmail === 'yes' && !p.email) continue;
    if (f.hasEmail === 'no' && p.email) continue;
    if (province && p.province !== province) continue;
    if (words.length && !words.every(w => p.search.includes(w)) && !(digits.length >= 5 && p.search.replace(/[^\d]/g, ' ').includes(digits))) continue;
    if (f.segment && (!segmentOk || !inSegment(db, p, f.segment, season))) continue;
    rows.push(toRow(p, season));
  }
  const [key, dir] = (f.sort || 'totalSpend:desc').split(':');
  const k = (SORT_KEYS as readonly string[]).includes(key) ? key as typeof SORT_KEYS[number] : 'totalSpend';
  const sign = dir === 'asc' ? 1 : -1;
  rows.sort((a, b) => {
    const av = a[k], bv = b[k];
    if (av === bv) return a.name.localeCompare(b.name);
    if (av === null || av === '' || av === undefined) return 1;
    if (bv === null || bv === '' || bv === undefined) return -1;
    return (typeof av === 'number' && typeof bv === 'number' ? av - bv : String(av).localeCompare(String(bv))) * sign;
  });
  return rows;
}

/* ───────────────────────────── Overview ───────────────────────────── */

const AGE_BANDS = ['Under 18', '18-24', '25-34', '35-44', '45-54', '55-64', '65+'];
const ageBand = (age: number | null) => age === null ? 'Unknown'
  : age < 18 ? 'Under 18' : age < 25 ? '18-24' : age < 35 ? '25-34' : age < 45 ? '35-44' : age < 55 ? '45-54' : age < 65 ? '55-64' : '65+';

export function buildSummary(db: UnifiedDB, season: string, sources: CRMLiveSourceId[]) {
  const s = season && db.seasons.includes(season) ? season : '';
  // Chips narrow the overview to people seen in at least one selected source.
  const chosen = sources.length ? sources.filter(x => db.visible.includes(x)) : db.visible;
  const inScope = (v: PersonAgg | null) => !!v && v.sources.some(x => chosen.includes(x));
  let people = 0, companies = 0, reachableEmail = 0, reachablePhone = 0, consentYes = 0, consentKnown = 0;
  const overlap = new Map<string, { people: number; spend: number }>();
  const bySourceCount = new Map<number, { people: number; spend: number }>();
  const age = new Map<string, number>(), gender = new Map<string, number>(), provinces = new Map<string, number>(), cities = new Map<string, number>();
  const newPerMonth = new Map<string, Record<string, number>>();
  const top: { id: string; name: string; ticketing: number; merchandising: number; membership: number; hospitality: number; total: number }[] = [];
  const crossSell = new Map<string, number>();
  let provincesUnknown = 0, citiesUnknown = 0, lowConfidence = 0;
  const sharedEmails = new Set<string>();
  let peopleOnShared = 0;
  const segments = CROSS_SELL.filter(c => c.needs.every(n => db.visible.includes(n as CRMLiveSourceId)));

  for (const p of db.people) {
    const v = viewOf(p, s);
    if (!inScope(v)) continue;
    if (p.type === 'company') { companies++; continue; }
    people++;
    if (p.email) reachableEmail++;
    if (p.phone) reachablePhone++;
    if (p.marketingConsent !== undefined && v!.sources.includes('merchandising')) { consentKnown++; if (p.marketingConsent) consentYes++; }
    const combo = v!.sources.join('+');
    const o = overlap.get(combo) || { people: 0, spend: 0 };
    o.people++; o.spend += v!.totalSpend; overlap.set(combo, o);
    const n = v!.sources.length;
    const b = bySourceCount.get(n) || { people: 0, spend: 0 };
    b.people++; b.spend += v!.totalSpend; bySourceCount.set(n, b);
    age.set(ageBand(p.age), (age.get(ageBand(p.age)) || 0) + 1);
    const g = p.gender || 'Unknown';
    gender.set(g, (gender.get(g) || 0) + 1);
    if (p.province) provinces.set(p.province, (provinces.get(p.province) || 0) + 1); else provincesUnknown++;
    if (p.city) cities.set(p.city, (cities.get(p.city) || 0) + 1); else citiesUnknown++;
    if (p.sharedEmails.length) { peopleOnShared++; p.sharedEmails.forEach(e => sharedEmails.add(e)); }
    if (p.flags.includes('low_confidence')) lowConfidence++;
    if (v!.firstSeen && v!.firstSource) {
      const month = v!.firstSeen.slice(0, 7);
      const row = newPerMonth.get(month) || {};
      row[v!.firstSource] = (row[v!.firstSource] || 0) + 1;
      newPerMonth.set(month, row);
    }
    top.push({ id: p.id, name: p.name, ticketing: v!.ticketingSpend, merchandising: v!.merchSpend, membership: v!.membershipSpend, hospitality:v!.hospitalitySpend, total: v!.totalSpend });
    for (const seg of segments) if (inSegment(db, p, seg.id, s)) crossSell.set(seg.id, (crossSell.get(seg.id) || 0) + 1);
  }
  const anon = db.anonymous.filter(a => a.source === 'merchandising' && (!s || a.season === s));

  // Per source: people + companies + not linked = source total (all visible people, chips ignored).
  const bySource = db.visible.map(source => {
    // Summed from the transactions (unrounded), so rounding each person to the cent cannot open a gap.
    let people = 0, companies = 0;
    for (const p of db.people) {
      for (const ti of p.txs) {
        const t = db.transactions[ti];
        if (t.source !== source || (s && t.season !== s) || !t.amountNet) continue;
        if (p.type === 'company') companies += t.amountNet; else people += t.amountNet;
      }
    }
    const notLinkedRows = db.anonymous.filter(a => a.source === source && (!s || a.season === s));
    const notLinked = notLinkedRows.reduce((a, x) => a + x.amountNet, 0);
    const total = cents(people + companies + notLinked);
    return {
      source, people: cents(people), companies: cents(companies), notLinked: cents(notLinked), notLinkedCount: notLinkedRows.length, total,
      // All seasons: the parts must add up to the source's own total (same figure as its page).
      sourceTotal: s ? total : db.sourceTotals[source] ?? null,
    };
  });
  const sortMap = (m: Map<string, number>, limit: number) => [...m].map(([key, count]) => ({ key, count })).sort((a, b) => b.count - a.count || a.key.localeCompare(b.key)).slice(0, limit);
  const months = [...newPerMonth.keys()].sort().slice(-24);
  return {
    season: s, seasons: db.seasons, currentSeason: db.currentSeason, previousSeason: db.previousSeason,
    visible: db.visible, missing: db.missing, warnings: db.warnings, builtAt: db.builtAt,
    kpis: {
      people, companies, reachableEmail, reachablePhone,
      anonymousMerch: db.visible.includes('merchandising') ? { sales: anon.length, amount: cents(anon.reduce((a, x) => a + x.amountNet, 0)) } : null,
      marketingConsent: db.visible.includes('merchandising') ? { yes: consentYes, known: consentKnown } : null,
    },
    overlap: [...overlap].map(([combo, o]) => ({ combo, sources: combo.split('+'), people: o.people, spend: cents(o.spend) }))
      .sort((a, b) => b.people - a.people),
    sponsorOverview: db.sponsors?.overview,
    crossSell: CROSS_SELL.map(c => ({ id: c.id, available: segments.some(x => x.id === c.id), count: crossSell.get(c.id) || 0 })),
    spendBySourceCount: db.visible.map((_, i) => {
      const n = i + 1;
      const b = bySourceCount.get(n) || { people: 0, spend: 0 };
      return { sources: n, people: b.people, spend: cents(b.spend), avg: b.people ? cents(b.spend / b.people) : 0 };
    }),
    demographics: {
      age: [...AGE_BANDS, 'Unknown'].map(key => ({ key, count: age.get(key) || 0 })),
      gender: ['M', 'F', 'Unknown'].map(key => ({ key, count: gender.get(key) || 0 })),
      provinces: sortMap(provinces, 10), cities: sortMap(cities, 10), provincesUnknown, citiesUnknown,
    },
    dataQuality: { sharedEmails: sharedEmails.size, peopleOnSharedEmails: peopleOnShared, lowConfidencePeople: lowConfidence },
    bySource,
    newPerMonth: months.map(month => ({ month, ...newPerMonth.get(month) })),
    top: top.sort((a, b) => b.total - a.total).slice(0, 20),
    sourceTotals: db.sourceTotals,
  };
}

/* ───────────────────────────── Profile ───────────────────────────── */

export function buildProfile(db: UnifiedDB, id: string) {
  const p = db.byId.get(id);
  if (!p) return null;
  const cs = p.contacts.map(i => db.contacts[i]);
  const uniq = (xs: string[]) => [...new Set(xs.filter(Boolean))];
  const perSource = p.all.sources.map(source => {
    const txs = p.txs.map(i => db.transactions[i]).filter(t => t.source === source);
    const agg = emptyAgg();
    txs.forEach(t => addTx(agg, t));
    finish(agg);
    return {
      source, roles: uniq(cs.filter(c => c.source === source).map(c => c.role)),
      seasons: uniq(source === 'sponsorship' ? [...p.bySeason].filter(([,v])=>v.sources.includes(source)).map(([s])=>s) : source === 'schoolCup' ? cs.map(c => c.student?.edition || '') : txs.map(t => t.season)).sort().reverse(),
      ticketingSpend: agg.ticketingSpend, ticketsBought: agg.ticketsBought, ticketsUsed: agg.ticketsUsed,
      hospitalitySpend: agg.hospitalitySpend, merchSpend: agg.merchSpend, merchOrders: agg.merchOrders, membershipSpend: agg.membershipSpend, membership: source === 'membership' ? p.all.membership : null,
      firstSeen: agg.firstSeen, lastActivity: agg.lastActivity,
    };
  });
  const timeline = p.txs.map(i => db.transactions[i])
    .sort((a, b) => (b.date || '').localeCompare(a.date || ''))
    .map(t => ({ source: t.source, kind: t.kind, date: t.date, season: t.season, description: t.description, category: t.category,
      quantity: t.quantity, passValue:t.passValue, amountNet: cents(t.amountNet), shop:t.shop, items: t.items, status: t.status }));
  return {
    person: toRow(p, ''),
    details: {
      shopAccounts: cs.flatMap(c=>c.shopAccounts||[]),
      addresses: uniq(cs.map(c=>c.address||'')),
      names: uniq(cs.map(c => [c.firstName, c.lastName].filter(Boolean).join(' '))),
      emails: uniq(cs.map(c => normalizeEmail(c.email))), phones: uniq(cs.map(c => c.phone)),
      dob: p.dob, gender: p.gender, province: p.province, city: p.city, marketingConsent: p.marketingConsent ?? null,
    },
    perSource, timeline,
  };
}

/** CSV cell that spreadsheets never run as a formula. */
export const csvCell = (value: unknown) => {
  let s = value === null || value === undefined ? '' : String(value);
  if (typeof value !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
