import React, { useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, CartesianGrid, XAxis, YAxis, Tooltip, ResponsiveContainer, Legend, PieChart, Pie, Cell } from 'recharts';
import { ChevronDown } from 'lucide-react';
import { useLanguage } from '../contexts/LanguageContext';
import { summarizeEvents, type VenueEvent } from '../utils/venueEvents';

const colors = ['#3b82f6','#a855f7','#f59e0b','#14b8a6','#ec4899','#6366f1'];
const eur = (v:number) => v.toLocaleString('it-IT',{style:'currency',currency:'EUR'});

export function VenueActivity({cardClass,isDark}:{cardClass:string;isDark:boolean}) {
  const {t,language} = useLanguage();
  const it = language === 'it';
  const [snapshot,setSnapshot] = useState<{events:VenueEvent[];at:number}>();
  const [error,setError] = useState(false);
  const [open,setOpen] = useState<string|null>();
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      try {
        const response = await fetch('/api/venue/events',{signal:controller.signal});
        if (response.status === 401 || response.status === 403) setSnapshot(undefined);
        if (!response.ok) throw Error();
        setSnapshot(await response.json());
        setError(false);
      } catch { if (!controller.signal.aborted) setError(true); }
      finally { if (!controller.signal.aborted) timer = setTimeout(refresh,60_000); }
    }
    void refresh();
    return () => { controller.abort(); clearTimeout(timer); };
  },[]);
  const {months,types,venues,total,usage} = useMemo(()=>summarizeEvents(snapshot?.events ?? []),[snapshot]);
  const unavailable = it ? 'Dati eventi non disponibili.' : 'Event data unavailable.';
  if (!snapshot) return <p role="status" className={cardClass}>{error ? unavailable : t('Loading...')}</p>;
  const events = snapshot.events;
  const active = open === undefined ? months.filter(m=>m.rows.length).slice(-1)[0]?.key : open;
  const chart = months.map(m=>({...m, name:new Date(m.key+'-01T12:00Z').toLocaleDateString(language,{month:'short',year:'2-digit'})}));
  const tick = {fontSize:11,fill:isDark?'#cbd5e1':'#64748b'};
  const grid = isDark?'#374151':'#e5e7eb';
  const title = 'text-sm font-bold uppercase tracking-wider mb-4';
  const days = it?'giorni':'days';
  return <section className="space-y-5 text-gray-800 dark:text-gray-100">
    <div className="flex flex-wrap justify-between items-baseline gap-2">
      <h2 className="text-lg font-bold">{it?'Attività delle strutture':'Venue activity'}</h2>
      <span className="text-xs text-gray-500 dark:text-gray-400">{it?'Aggiornato':'Updated'} · {new Date(snapshot.at).toLocaleTimeString('it-IT',{timeZone:'Europe/Rome'})}</span>
    </div>
    {error && <p role="alert" className="text-amber-600">{unavailable} {it?'Ultimi dati disponibili.':'Showing last available figures.'}</p>}
    {!events.length ? <p>{it?'Nessun evento.':'No events.'}</p> : <>
      <div className="grid lg:grid-cols-2 gap-5">
        <div className={cardClass}>
          <h3 className={title}>{t('Monthly Revenue Trend')}</h3>
          <ResponsiveContainer width="100%" height={225}>
            <BarChart data={chart}>
              <CartesianGrid vertical={false} stroke={grid} strokeDasharray="3 3"/>
              <XAxis dataKey="name" tick={tick}/><YAxis tick={tick} tickFormatter={n=>`€${n/1000}k`}/>
              <Tooltip contentStyle={{color:'#111827'}} formatter={(n:number)=>[eur(n),t('Revenue')]}/>
              <Bar dataKey="total" fill={colors[0]} maxBarSize={38} radius={[5,5,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className={cardClass}>
          <h3 className={title}>{t('Summary')}</h3>
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-4">
            <strong className="text-2xl tabular-nums">{eur(total)}</strong>
            <span className="text-xs">{events.filter(e=>e.revenue!==null).length} {it?'voci':'entries'} · {it?'Ricavi netti':'Net revenue'}</span>
          </div>
          {venues.map(venue=><div key={venue} className="flex justify-between border-t border-gray-100 dark:border-gray-800 py-2.5 text-sm">
            <span>{venue}</span><strong>{eur(events.reduce((s,e)=>s+(e.venue===venue?e.revenue??0:0),0))}</strong>
          </div>)}
          <p className="text-xs text-gray-500 dark:text-gray-400 mt-3">{it?'Dati operativi, incluse stime e voci da verificare.':'Operational figures, including estimates and entries to verify.'}</p>
        </div>
        <div className={`${cardClass} lg:col-span-2`}>
          <h3 className={title}>{it?'Utilizzo Arena · Stagione 26/27':'Arena usage · Season 26/27'}</h3>
          <dl className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              [it?'Giorni di attività':'Activity days',usage.activityDays],
              [it?'Giorni di partita':'Game days',usage.gameDays],
              [it?'Altri eventi e affitti':'Other event & rental days',usage.otherDays],
              [it?'Picco mensile':'Monthly peak',usage.peakDays ? `${usage.peakMonths.map(key=>new Date(key+'-01T12:00Z').toLocaleDateString(language,{month:'short'})).join(', ')} · ${usage.peakDays.toLocaleString(language)} ${days}` : '—'],
            ].map(([label,value],index)=><div key={label} className="border-l-2 border-blue-400 pl-3">
              <dt className="text-xs text-gray-500 dark:text-gray-400">{label}</dt>
              <dd className={`mt-1 text-xl font-bold tabular-nums ${index===0?'text-blue-600 dark:text-blue-400':''}`}>{value.toLocaleString(language)}</dd>
            </div>)}
          </dl>
          <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">{it?'Le attività nella stessa data si sommano.':'Activities on the same date count separately.'}</p>
        </div>
        <div className={cardClass}>
          <h3 className={title}>{t('Monthly Arena Usage')} · {days}</h3>
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={chart}>
              <CartesianGrid vertical={false} stroke={grid} strokeDasharray="3 3"/>
              <XAxis dataKey="name" tick={tick}/><YAxis width={34} tick={tick}/>
              <Tooltip contentStyle={{color:'#111827'}} formatter={(n:number)=>`${n.toLocaleString(language)} ${days}`}/>
              <Legend wrapperStyle={{fontSize:12}}/>
              <Bar stackId="usage" name={t('Used')} dataKey="used" fill={colors[0]}/>
              <Bar stackId="usage" name={t('Available')} dataKey="available" fill={isDark?'#475569':'#cbd5e1'} radius={[4,4,0,0]}/>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div className={cardClass}>
          <h3 className={title}>{t('Event Type Breakdown')}</h3>
          <div className="flex items-center flex-wrap gap-3">
            <div className="flex-1 min-w-[145px]"><ResponsiveContainer width="100%" height={225}>
              <PieChart><Pie data={types} dataKey="value" innerRadius="55%" outerRadius="85%" paddingAngle={2}>
                {types.map((type,i)=><Cell key={type.name} fill={colors[i%colors.length]}/>)}
              </Pie><Tooltip/></PieChart>
            </ResponsiveContainer></div>
            <div className="flex-1 min-w-[125px]">{types.map((type,i)=><div key={type.name} className="flex items-center gap-2 text-sm py-2">
              <span className="w-2 h-2 rounded-full" style={{backgroundColor:colors[i%colors.length]}}/>{type.name}<strong className="ml-auto">{type.value}</strong>
            </div>)}</div>
          </div>
        </div>
      </div>
      <div className={cardClass}>
        <h3 className={title}>{t('Monthly Event Detail')}</h3>
        {chart.filter(m=>m.rows.length).map(m=><div key={m.key} className="border-t border-gray-100 dark:border-gray-800">
          <button className="flex items-center gap-3 w-full py-3 text-sm font-semibold" aria-expanded={active===m.key} onClick={()=>setOpen(active===m.key?null:m.key)}>
            <ChevronDown size={16} className={active===m.key?'rotate-180':''}/>{m.name} ({m.rows.length})<span className="ml-auto">{m.rows.some(e=>e.revenue!==null)?eur(m.eventRevenue):'—'}</span>
          </button>
          {active===m.key && <div className="overflow-x-auto pb-4"><table className="w-full text-left text-xs min-w-[720px]">
            <thead className="bg-gray-50 dark:bg-gray-800"><tr>{(it?['Data','Evento','Struttura','Tipo','Giorni','Stato','Ricavi netti']:['Date','Event','Venue','Type','Days','Status','Net revenue']).map(h=><th className="p-2 last:text-right" key={h}>{h}</th>)}</tr></thead>
            <tbody>{m.rows.map((e,i)=><tr key={i} className="border-b border-gray-100 dark:border-gray-800">
              <td className="p-2">{e.date.split('-').reverse().join('/')}</td><td className="p-2">{e.name}</td><td className="p-2">{e.venue}</td><td className="p-2">{e.type}</td>
              <td className="p-2">{e.days?.toLocaleString(language)??'—'}</td><td className="p-2">{e.status}</td><td className="p-2 text-right whitespace-nowrap">{e.revenue===null?'—':eur(e.revenue)}</td>
            </tr>)}</tbody>
          </table></div>}
        </div>)}
      </div>
    </>}
  </section>;
}
