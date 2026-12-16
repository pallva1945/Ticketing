import type { SponsorData, SponsorRelation, Company } from './sources/sponsorship';
import type { UnifiedDB, PersonRecord } from './unified';
import { foldText, normalizeEmail } from './normalize';

const bucket = () => ({sponsor_contact: [] as string[], company_email: [] as string[], seat_user: [] as string[]});
export function sponsorIndex(db: UnifiedDB, data: SponsorData) {
  const ticketing = db.visible.includes('ticketing');
  const accounts = new Map(data.accounts.map(a => [a.sponsor_key,a]));
  const companies = new Map(data.companies.map(c => [c.company_key,c]));
  const counts = new Map(data.counts.map(c => [c.sponsor_key,c]));
  const people = new Map(data.accounts.map(a => [a.sponsor_key,bucket()]));
  const linked = new Map<string,Company[]>();
  const groups = new Map<string,Set<string>>(), domains = new Map<string,Set<string>>();
  const reviews: {sponsor:string; company:string; method:string}[] = [];
  let reviewCount = 0;
  function index(map:Map<string,Set<string>>, key:string, sponsor:string) {
    if (!key) return;
    if (!map.has(key)) map.set(key,new Set());
    map.get(key)!.add(sponsor);
  }
  for (const d of data.domains) index(domains,d.domain.trim().toLowerCase(),d.sponsor_key);
  for (const l of data.links) {
    const company = companies.get(l.company_key), account = accounts.get(l.sponsor_key);
    if (!company || !account) continue;
    if (l.status === 'review') {
      reviewCount++;
      if (ticketing) reviews.push({sponsor:account.sponsor_name,company:company.company_name,method:l.method});
    }
    if (l.status !== 'linked') continue;
    index(groups,l.company_key,l.sponsor_key);
    if (!linked.has(l.sponsor_key)) linked.set(l.sponsor_key,[]);
    linked.get(l.sponsor_key)!.push(company);
  }
  for (const p of db.people) {
    if (p.type === 'company') continue;
    // Mirror the per-company priority in contact_sponsor_links, using portal identities only.
    const relations = new Map<string,SponsorRelation>();
    if (ticketing) for (const i of p.txs) {
      const tx = db.transactions[i];
      if (tx.source === 'ticketing' && tx.companyKey) for (const key of groups.get(tx.companyKey) ?? []) relations.set(key,'seat_user');
    }
    for (const i of p.contacts) {
      const domain = normalizeEmail(db.contacts[i].email).split('@')[1];
      if (domain) for (const key of domains.get(domain) ?? []) relations.set(key,'company_email');
    }
    for (const i of p.contacts) {
      const c = db.contacts[i];
      if (c.source === 'sponsorship' && c.sponsorKey) relations.set(c.sponsorKey,'sponsor_contact');
    }
    for (const [key,relation] of relations) {
      const company = accounts.get(key);
      if (!company) continue;
      (p.sponsors ??= []).push({key,name:company.sponsor_name,relation});
      people.get(key)![relation].push(p.id);
      p.search += ' ' + foldText(company.sponsor_name);
    }
  }
  const complete = db.visible.includes('schoolCup') && ticketing && db.visible.includes('membership') && db.visible.includes('merchandising');
  const rows = data.accounts.map(a => {
    const key = a.sponsor_key, links = linked.get(key) ?? [], ids = people.get(key)!;
    const employees = ids.company_email.map(id => db.byId.get(id)!);
    const aggregate = counts.get(key);
    const tally = (predicate:(p:PersonRecord)=>boolean) => employees.filter(predicate).length;
    const hidden = complete ? undefined : aggregate;
    return {...a, links:ticketing ? links : [], linkedCount:links.length, contacts:ids.sponsor_contact.length,
      employees:hidden?.employees ?? employees.length, buyers:hidden?.buyers ?? tally(p=>p.all.ticketsBought>0),
      members:hidden?.members ?? tally(p=>!!p.all.membership), shoppers:hidden?.shoppers ?? tally(p=>p.all.merchOrders>0),
      users:ticketing ? ids.seat_user.length : links.length ? aggregate?.users ?? 0 : 0};
  });
  const prospects = data.companies.filter(c=>!groups.has(c.company_key) && c.net_total>0).sort((a,b)=>b.net_total-a.net_total).slice(0,20);
  const noCompany = rows.filter(r=>!r.linkedCount);
  const engaged = rows.filter(r=>r.buyers || r.members);
  const overview = {
    unlinked:noCompany.length, active:noCompany.filter(r=>r.active_2627).length,
    unlinkedNames:ticketing ? noCompany.map(r=>({name:r.sponsor_name,active:r.active_2627})) : [],
    engaged:engaged.length, engagedNames:ticketing ? engaged.map(r=>({name:r.sponsor_name,buyers:r.buyers,members:r.members})) : [],
    prospects:ticketing ? prospects : [], prospectCount:prospects.length,
  };
  const distinct = (role:SponsorRelation) => new Set([...people.values()].flatMap(bucket=>bucket[role])).size;
  const resolved = complete ? {contacts:distinct('sponsor_contact'),employees:distinct('company_email'),users:distinct('seat_user')} : null;
  return {people, overview, list:{reference:data.reference, resolved, rows, reviews, reviewCount, ticketing, linkedCompanies:groups.size,
    ticketNet:ticketing ? Math.round([...groups.keys()].reduce((n,k)=>n+companies.get(k)!.net_total,0)*100)/100 : null}};
}
export function sponsorPeople(db:UnifiedDB,key:string) {
  const ids = db.sponsors?.people.get(key);
  if (!ids) return null;
  const list = (role:SponsorRelation) => ids[role].map(id=>{
    const p = db.byId.get(id)!;
    return {id,name:p.name,email:p.email,tickets:p.all.ticketsBought>0,member:!!p.all.membership,shop:p.all.merchOrders>0};
  });
  return {contacts:list('sponsor_contact'), employees:list('company_email'), users:list('seat_user')};
}
