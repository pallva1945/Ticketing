import React,{useEffect,useRef,useState} from 'react';
import {Download,X,ArrowRight} from 'lucide-react';
import {summarizeEvents} from '../utils/venueEvents';
import {useLanguage} from '../contexts/LanguageContext';
import {openGameMonths,prepareReport,type Options,type ReportInputs,type RevenueSource} from '../utils/verticalReport';
import type {RevenuePage,SeasonReport} from '../utils/revenueCenter';
import {printWithArena,exportVertical} from './verticalReportOutput';
import {parseVenueOpsSheetData} from './VenueOpsDashboard';
import {parseBopsSheetData} from './BOpsDashboard';
import {parseVbPnlSheetData} from './VareseBasketballDashboard';

export default function VerticalReportDialog({page,report,inputs,close,detail}:{page:RevenuePage;report:SeasonReport;inputs:ReportInputs;close:()=>void;detail?:()=>void}){
  const {language}=useLanguage();
  const l=(en:string,it:string)=>language==='it'?it:en;
  const [options,setOptions]=useState<Options>({month:'',monthly:true,costs:false,yoy:true,insights:true});
  const openMonths=openGameMonths(page,report,inputs);
  const [maps,setMaps]=useState(true);
  const [pdf,setPdf]=useState(true);
  const [error,setError]=useState(false);
  const ledger=['sg','bops','venue_ops'].includes(page);
  const [lines,setLines]=useState<RevenueSource[]|null>(ledger?null:[]);
  const [arena,setArena]=useState<ReportInputs['arena']>();
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{
    const el=dialog.current!;el.showModal();return ()=>el.close();
  },[]);
  useEffect(()=>{
    if(!ledger)return;
    const controller=new AbortController();
    const venues=page!=='venue_ops'?Promise.resolve():fetch('/api/venue/events',{signal:controller.signal})
      .then(r=>r.json()).then(({events})=>{
        setArena(summarizeEvents(events).months.map(m=>({key:m.key,used:m.used,games:m.rows.filter(e=>e.type==='Game').length})));
      }).catch(()=>{if(!controller.signal.aborted)setArena([]);});
    const revenue=fetch(`/api/revenue/sheet-data/${page==='sg'?'vb_pnl':page}`,{signal:controller.signal}).then(r=>r.json()).then(({data})=>{
      const source=page==='sg'?parseVbPnlSheetData(data)?.revenueSections.map(s=>({name:s.label,values:s.values})):
        (page==='bops'?parseBopsSheetData(data):parseVenueOpsSheetData(data))?.monthlyRevenue;
      return source??[];
    }).catch(()=>[]);
    void Promise.all([revenue,venues]).then(([data])=>{if(!controller.signal.aborted)setLines(data);});
    return ()=>controller.abort();
  },[ledger,page]);
  const result=prepareReport(page,report,{...inputs,arena},options,lines??[]);
  const choices:[Exclude<keyof Options,'month'>,string,boolean,string][]=[
    ['monthly',l('Monthly breakdown','Dettaglio mensile'),!options.month&&report.months.length>0,l('YTD only','Solo YTD')],
    ['yoy',page==='sponsorship'?l('YoY · full-season contracts','YoY · contratti stagionali'):l('YoY · same period','YoY · stesso periodo'),result.hasYoY,l('No comparable period','Periodo non confrontabile')],
    ['costs',l('Costs and contribution','Costi e contributo'),result.hasCost,['ticketing','gameday'].includes(page)?l('No separate cost allocation','Costi non separati'):l('Cost data unavailable','Costi non disponibili')],
    ['insights',l('Key metrics','Indicatori chiave'),result.hasMetrics,l('No activity data','Nessuna attività')],
  ];
  const field='border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 rounded-lg p-2.5 text-sm w-full';
  return <dialog ref={dialog} onCancel={close} aria-labelledby="area-title" className="rounded-2xl p-0 w-[min(460px,94vw)] backdrop:bg-black/50 shadow-xl bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100">
    <div className="p-6 space-y-5">
      <div className="flex justify-between gap-2"><div><p className="text-xs font-semibold uppercase tracking-wider text-gray-500">Revenue Center · {report.season}</p><h2 id="area-title" className="text-xl font-bold mt-1">{report.name}</h2></div>
        <button className="self-start p-1" aria-label={l('Close','Chiudi')} onClick={close}><X size={18}/></button></div>
      <div className="grid grid-cols-2 gap-3"><label className="text-xs font-semibold">{l('Period','Periodo')}
        <select value={options.month} onChange={e=>setOptions({...options,month:e.target.value})} className={field+' mt-1'}>
          <option value="">{report.months.length?'YTD':l('Season','Stagione')}</option>
          {report.months.map(m=><option key={m.period} value={m.period}>{new Date(m.period+'T12:00Z').toLocaleDateString(language,{month:'long',year:'numeric'})}</option>)}
          {openMonths.map(m=><option key={m.period} value={m.period} disabled={!m.complete}>{new Date(m.period+'T12:00Z').toLocaleDateString(language,{month:'long',year:'numeric'})} · {m.complete?l('Operational','Operativo'):l('Incomplete','Incompleto')}</option>)}
        </select></label>
        <label className="text-xs font-semibold">{l('Format','Formato')}<select className={field+' mt-1'} value={pdf?'PDF':'CSV'} onChange={e=>setPdf(e.target.value==='PDF')}><option>PDF</option><option>CSV</option></select></label>
      </div>
      <div className="rounded-xl border border-gray-200 dark:border-gray-700 bg-slate-50 dark:bg-gray-800 p-3"><div className="text-xs text-gray-500">{result.period} · {l('Revenue','Ricavi')}</div><strong className="text-xl">{result.actual.toLocaleString(language,{style:'currency',currency:'EUR'})}</strong></div>
      <fieldset><legend className="font-semibold text-sm mb-1">{l('Include in report','Includi nel report')}</legend>
        {choices.map(([key,label,enabled,hint])=><label key={key} className={`flex items-center gap-3 py-2 text-sm ${enabled?'cursor-pointer':'text-gray-500'}`}>
          <input type="checkbox" className="w-4 h-4 accent-red-600" checked={enabled&&options[key]} disabled={!enabled} onChange={()=>setOptions({...options,[key]:!options[key]})}/>{label}{!enabled&&<small className="ml-auto text-right">{hint}</small>}
        </label>)}
        {pdf && result.heatGames.length>0 && <label className="flex items-center gap-3 py-2 text-sm cursor-pointer"><input type="checkbox" className="w-4 h-4 accent-red-600" checked={maps} onChange={()=>setMaps(!maps)}/>{l('Arena maps · occupancy, revenue, purchase timing','Mappe · occupazione, ricavi, anticipo di acquisto')}</label>}
      </fieldset>
      {arena?.length===0&&<p className="text-xs text-amber-700">{l('Arena usage unavailable.','Utilizzo arena non disponibile.')}</p>}
      {ledger&&lines?.length===0&&<p role="status" className="text-xs text-amber-700">{l('Revenue lines unavailable.','Voci di ricavo non disponibili.')}</p>}
      {detail&&<button className="flex items-center gap-2 text-sm font-semibold" onClick={()=>{close();detail();}}>{page==='merchandising'?l('Detailed sales report','Report vendite dettagliato'):l('Detailed game report','Report partite dettagliato')}<ArrowRight size={15}/></button>}
      {error&&<p role="alert">{l('Allow pop-ups to print.','Consenti i popup per stampare.')}</p>}
      <div><button disabled={lines===null&&options.insights} onClick={()=>{if(pdf&&maps&&result.heatGames.length?printWithArena(result):exportVertical(result,pdf))close();else setError(true);}} className="w-full rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-sm font-semibold text-white py-3 flex items-center justify-center gap-2"><Download size={16}/>{pdf?l('Print / Save PDF','Stampa / Salva PDF'):l('Download CSV','Scarica CSV')}</button>
      <p className="text-xs text-gray-500 mt-2 text-center">{l('Report in Italian','Report in italiano')}{openMonths.length?l(' · YTD: closed months. Operational: played games only.',' · YTD: mesi chiusi. Operativo: solo gare disputate.'):report.through&&l(' · Closed months only',' · Solo mesi chiusi')}</p></div>
    </div>
  </dialog>;
}
