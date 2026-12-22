import type { UnifiedDB, PersonRecord } from './unified';
import { sponsorPeople } from './sponsors';
export const companySources = ['sponsorship', 'ticketing', 'hospitality'] as const;
export function hospitalitySummary(db: UnifiedDB) {
  const guests = db.people.filter((p) => p.type === 'person' && p.contactSources.includes('hospitality'));
  const overlap = (id: (typeof db.visible)[number], predicate: (p: PersonRecord) => boolean) =>
    db.visible.includes(id) ? guests.filter(predicate).length : null;
  const info = db.hospitality!;
  return {
    guests: guests.length,
    referenceGuests: info.referenceGuests,
    passes: info.passes,
    paid: info.paid,
    giveaways: info.passes - info.paid,
    revenue: db.sourceTotals.hospitality,
    buyers: overlap('ticketing', (p) => p.all.ticketsBought > 0),
    members: overlap('membership', (p) => !!p.all.membership),
    shoppers: overlap('merchandising', (p) => p.all.merchOrders > 0),
    companies: info.accounts.map((a) => ({
      key: a.company_key,
      name: a.company_name,
      passes: a.passes,
      guests: a.guests,
      paid: a.paid_passes,
      revenue: a.hospitality_value,
      games: a.games,
      areas: a.areas,
    })),
  };
}
export function servicePeople(db: UnifiedDB, key: string) {
  const sponsor = db.sponsors?.list.rows.find((a) => a.sponsor_key === key);
  const existing = sponsorPeople(db, key);
  const ticketKeys = new Set(sponsor ? sponsor.links.map((c) => c.company_key) : [key]);
  const guests = [],
    tickets = [];
  for (const p of db.people) {
    if (p.type !== 'person') continue;
    const person = {
      id: p.id,
      name: p.name,
      email: p.email,
      tickets: p.all.ticketsBought > 0,
      member: !!p.all.membership,
      shop: p.all.merchOrders > 0,
    };
    if (
      p.txs.some((i) => {
        const t = db.transactions[i];
        return t.source === 'hospitality' && t.companyKey === key;
      })
    )
      guests.push(person);
    if (
      !existing &&
      p.txs.some((i) => {
        const t = db.transactions[i];
        return t.source === 'ticketing' && t.companyKey && ticketKeys.has(t.companyKey);
      })
    )
      tickets.push(person);
  }
  return {
    contacts: existing?.contacts ?? [],
    employees: existing?.employees ?? [],
    users: existing?.users ?? tickets,
    guests,
  };
}
