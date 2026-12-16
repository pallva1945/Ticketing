import React, { useEffect, useState } from 'react';
import { ArrowUpDown, X } from 'lucide-react';
import type { sponsorIndex, sponsorPeople } from '../../crm/sponsors';
import { formatEuroCents } from './api';
import { usePanel } from './ProgramPanels';

type List = ReturnType<typeof sponsorIndex>['list'];
type Row = List['rows'][number];
type Open = {open:(id:string)=>void};
const panel = 'rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 shadow-sm';
const input = 'rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 py-2 text-sm max-w-full';
const muted = 'text-xs text-gray-500 dark:text-gray-400';
const money = (n:number|null)=> n == null ? '—' : formatEuroCents(n);
const columns: [keyof Row,string][] = [
  ['sponsor_name','Sponsor'],['sector','Sector'],['level','Level'],['seasons','Seasons'],['active_2627','Active 26/27'],
  ['value_2627','Value 26/27'],['value_to_date','Value to date'],['has_cambio_merce','Cambio merce'],['linkedCount','Ticketing companies'],
  ['contacts','Contacts'],['employees','Employees'],['buyers','Buy tickets'],['members','Members'],['shoppers','Buy merch'],['users','Seat users'],
];
function cell(row:Row,k:keyof Row) {
  if (k==='value_2627'||k==='value_to_date') return money(row[k]);
  if (k==='linkedCount') return row.links.length ? row.links.map(c=><div key={c.company_key}>{c.company_name}<div className={muted}>{money(c.net_total)} net · {c.ticket_rows} seats</div></div>) : row.linkedCount;
  if (k==='seasons') return <span title={row.season_list}>{row.seasons}</span>;
  const value=row[k];
  if (typeof value==='boolean') return value ? <span className="text-teal-700 dark:text-teal-300 font-semibold">Yes</span> : 'No';
  return value == null || value==='' ? '—' : String(value);
}
export default function SponsorsTab({open}:Open) {
  const {data,failed}=usePanel<List>('/api/crm/unified/sponsors');
  const [selected,select]=useState<Row>();
  const [q,search]=useState(''),[sector,setSector]=useState(''),[season,setSeason]=useState('');
  const [order,setOrder]=useState<keyof Row>('value_2627');
  const [direction,setDirection]=useState(-1);
  if (failed) return <p role="alert" className="text-amber-700">Sponsorship data unavailable.</p>;
  if (!data) return <p className={muted}>Loading sponsors…</p>;
  const seasons=[...new Set(data.rows.flatMap(a=>(a.season_list||'').split(/,\s*/)).filter(Boolean))].sort().reverse();
  const sectors=[...new Set(data.rows.map(a=>a.sector).filter(Boolean))].sort();
  const rows=data.rows.filter(r=>(!sector||r.sector===sector) && (!season || (season==='26/27' ? r.active_2627 : (r.season_list||'').split(/,\s*/).includes(season))) &&
    [r.sponsor_name,r.sector,r.level,...r.links.map(c=>c.company_name)].join(' ').toLowerCase().includes(q.toLowerCase().trim()))
    .sort((a,b)=>direction*String(a[order]??'').localeCompare(String(b[order]??''),'it',{numeric:true}));
  return <div className="space-y-4 text-sm text-gray-800 dark:text-gray-100">
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {[["Sponsor companies",data.rows.length],['Active 2026/27',data.rows.filter(a=>a.active_2627).length],['Linked ticketing companies',data.linkedCompanies],
        data.ticketing ? ['Ticket net · unique companies',money(data.ticketNet)] : ['Matches to review',data.reviewCount]].map(([label,value])=>
        <div key={label} className={`${panel} p-4`}><div className={muted}>{label}</div><b className="text-lg">{value}</b></div>)}
    </div>
    <div className={`${panel} p-4 space-y-3`}>
      <div className="flex flex-wrap gap-2 items-center">
        <input aria-label="Search sponsors" className={input} placeholder="Search sponsors or companies" value={q} onChange={e=>search(e.target.value)}/>
        <select aria-label="Sector" className={input} value={sector} onChange={e=>setSector(e.target.value)}><option value="">All sectors</option>{sectors.map(s=><option key={s}>{s}</option>)}</select>
        <select aria-label="Active season" className={input} value={season} onChange={e=>setSeason(e.target.value)}><option value="">All seasons</option>{seasons.map(s=><option key={s} value={s}>Active 20{s}</option>)}</select>
        <span className={muted}>{rows.length} of {data.rows.length} sponsors</span>
      </div>
      {data.reference && <div className="text-xs leading-5 text-gray-600 dark:text-gray-300">
        {data.resolved && <p><strong>Portal identities:</strong> {data.resolved.contacts} sponsor contacts · {data.resolved.employees} employees · {data.resolved.users} seat users</p>}
        <p><strong>Source contact IDs:</strong> {data.reference.contacts} sponsor contacts · {data.reference.employees} employees · {data.reference.users} seat users</p>
        <p>{data.resolved ? 'People and company drawers use portal matching, including contacts without email. Counts can differ from source IDs.' : 'Restricted sources show aggregate counts only. Lists include only people you can access.'}</p>
      </div>}
      <p className={muted}>Contract values are not customer spend. Buyer, member and merchandise counts refer to employees. Seats are ticket rows across all seasons.</p>
      <div className="overflow-auto max-h-[60vh]"><table className="w-full text-left whitespace-nowrap text-xs tabular-nums">
        <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-800"><tr>{columns.map(([k,label])=><th key={k} className="p-3" aria-sort={order===k?direction===1?'ascending':'descending':'none'}>
          <button className="flex items-center gap-1" onClick={()=>{setDirection(order===k?-direction:1);setOrder(k)}}>{label}<ArrowUpDown size={12} className={order===k?'text-teal-600':'opacity-40'}/></button></th>)}</tr></thead>
        <tbody>{rows.map(r=><tr key={r.sponsor_key} className="cursor-pointer border-t border-gray-100 dark:border-gray-800 hover:bg-teal-50 dark:hover:bg-teal-950" onClick={()=>select(r)}>
          {columns.map(([k])=><td className={k==='sponsor_name'?'sticky left-0 bg-white dark:bg-gray-900 px-3 py-2 font-semibold text-teal-700 dark:text-teal-300':'p-3'} key={k}>{k==='sponsor_name'?<button onClick={()=>select(r)}>{r.sponsor_name}</button>:cell(r,k)}</td>)}
        </tr>)}</tbody>
      </table>{!rows.length && <p className="p-4">No sponsors match these filters.</p>}</div>
    </div>
    <section className={`${panel} p-5`}><h3 className="font-semibold">Matches to review · {data.reviewCount}</h3>
      <p className="text-amber-700 dark:text-amber-300 my-2 text-xs">Not linked. These matches do not assign seats or ticket revenue to a sponsor.</p>
      {data.reviews.map((r,i)=><div key={i} className="grid grid-cols-3 gap-2 border-t dark:border-gray-800 py-2 text-xs"><span>{r.sponsor}</span><span>{r.company}</span><span>{r.method} · Not linked</span></div>)}
    </section>
    {selected && <CompanyDrawer row={selected} open={open} close={()=>select(undefined)}/>}
  </div>;
}

function CompanyDrawer({row,open,close}:Open & {row:Row;close:()=>void}) {
  const {data,failed}=usePanel<NonNullable<ReturnType<typeof sponsorPeople>>>(`/api/crm/unified/sponsors?company=${encodeURIComponent(row.sponsor_key)}`);
  useEffect(()=>{const esc=(e:KeyboardEvent)=>{if(e.key==='Escape')close()};window.addEventListener('keydown',esc);return()=>window.removeEventListener('keydown',esc)},[close]);
  return <div className="fixed inset-0 z-[90] bg-black/40 flex justify-end" onClick={close}>
    <aside role="dialog" aria-modal="true" aria-label={row.sponsor_name} className="bg-white dark:bg-gray-950 w-full max-w-2xl overflow-auto p-6 space-y-5" onClick={e=>e.stopPropagation()}>
      <button className="float-right p-2" aria-label="Close" onClick={close}><X size={18}/></button>
      <h2 className="text-xl font-bold">{row.sponsor_name}</h2>
      <p>{[row.sector,row.level,row.size,row.season_list].filter(Boolean).join(' · ')}</p>
      <p>2026/27: {money(row.value_2627)} · To date: {money(row.value_to_date)}</p>
      {row.links.length > 0 && <div>{cell(row,'linkedCount')}</div>}
      {failed ? <p role="alert">Data unavailable</p> : !data ? 'Loading…' : (['contacts','employees','users'] as const).map(k=><section key={k}>
        <h3 className="font-bold mb-2">{{contacts:'Sponsor contacts',employees:'Employees',users:'Seat users'}[k]} · {row[k]}</h3>
        {data[k].length<row[k] && <p className={muted}>Only people from your visible sources are listed.</p>}
        {data[k].map(p=><button key={p.id} className="w-full text-left py-2 border-t dark:border-gray-800 hover:text-teal-600" onClick={()=>{close();open(p.id)}}>
          {p.name} <span className="text-xs break-all">{p.email}</span><div className={muted}>{[p.tickets?'Ticket buyer':'',p.member?'Member':'',p.shop?'Shop buyer':''].filter(Boolean).join(' · ')}</div>
        </button>)}
      </section>)}
    </aside>
  </div>;
}
