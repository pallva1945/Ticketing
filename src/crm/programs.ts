import type { UnifiedDB } from './unified';
import { filterPeople } from './unified';

export function membershipRoster(db: UnifiedDB, tier: string, search: string, page: number) {
  const members = filterPeople(db, { type: 'all', sources: ['membership'], sort: 'name:asc', q: search }).filter(r => r.membership);
  const breakdown = new Map<string, number>();
  let overlap = 0, listOnly = 0, multiple = 0;
  const rows = members.filter(r => {
    const m = r.membership!;
    if (m.tier !== undefined) {
      if (m.status === 'List only') listOnly++; else overlap++;
    }
    const tiers = m.tiers?.length ? m.tiers : ['Unspecified'];
    if (tiers.length > 1) multiple++;
    for (const key of tiers) breakdown.set(key, (breakdown.get(key) || 0) + 1);
    return !tier || tiers.includes(tier);
  });
  const pages = Math.max(1, Math.ceil(rows.length / 50));
  page = Math.max(1, Math.min(pages, Math.floor(page) || 1));
  return {
    listRows: db.contacts.filter(c => c.program).length, overlap, listOnly, multiple,
    tiers: [...breakdown].sort((a, b) => b[1] - a[1]), total: rows.length, page, pages,
    rows: rows.slice((page - 1) * 50, page * 50).map(({ id, name, membership, membershipSpend }) => ({ id, name, membership, membershipSpend })),
  };
}

export function schoolCupSummary(db: UnifiedDB) {
  const schools = new Map<string, { name: string; count: number }>();
  let students = 0, yes = 0, no = 0, records = 0, linked = 0;
  const overlaps = new Map(db.visible.filter(s => s !== 'schoolCup' && s !== 'sponsorship').map(s => [s, 0]));
  for (const p of db.people) {
    if (!p.contactSources.includes('schoolCup')) continue;
    const entries = p.contacts.flatMap(i => db.contacts[i].student ?? []);
    records += entries.length;
    students++;
    if (entries.some(e => e.attended === true)) yes++;
    else if (entries.some(e => e.attended === false)) no++;
    const seen = new Set<string>();
    for (const entry of entries) {
      const name = entry.school;
      const key = name.toLocaleLowerCase('it');
      if (!key || seen.has(key)) continue;
      seen.add(key);
      const row = schools.get(key) || { name, count: 0 };
      row.count++;
      schools.set(key, row);
    }
    if (p.contactSources.some(s => s !== 'schoolCup' && s !== 'sponsorship')) linked++;
    for (const [source, count] of overlaps) if (p.contactSources.includes(source)) overlaps.set(source, count + 1);
  }
  return { records, students, yes, no, linked, overlaps: [...overlaps], missing: db.missing,
    schools: [...schools.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 10) };
}
