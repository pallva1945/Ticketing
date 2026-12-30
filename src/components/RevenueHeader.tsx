import React from 'react';
import {Download,FileText,MessageSquare,ArrowUpRight,Target} from 'lucide-react';
import {useLanguage} from '../contexts/LanguageContext';
import {formatCutoffMonth} from '../utils/corpVerticals';
import {revenueCsv,type SeasonReport,type RevenuePage} from '../utils/revenueCenter';

const topics:Record<RevenuePage,[string,string]>={
  home:['the biggest drivers across verticals','le aree che incidono di più sul risultato'],
  ticketing:['ticket yield, occupancy and pricing','ricavo per biglietto, occupazione e prezzi'],
  gameday:['spending per fan and arena sales','spesa per tifoso e vendite in arena'],
  sponsorship:['sponsorship and CSR contracts','contratti di sponsorizzazione e CSR'],
  merchandising:['store revenue outside game days','vendite dello store fuori dai giorni di gara'],
  venue_ops:['arena rentals and event revenue','affitti ed eventi in arena'],
  bops:['BOps monthly revenue and recurring income','ricavi mensili e ricorrenti di BOps'],
  sg:['youth basketball revenue and seasonality','ricavi del settore giovanile e stagionalità'],
};
export function RevenueHeader({page,label,season,options,change,report,ask,loading}:{
  page:RevenuePage;label:string;season:string;options:string[];change:(s:string)=>void;report:SeasonReport|null;
  ask:(prompt:string)=>void;loading:boolean;
}){
  const {t,language}=useLanguage();
  const it=language==='it';
  const euro=(n:number|null)=>n===null?'—':n.toLocaleString(it?'it-IT':'en-GB',{style:'currency',currency:'EUR',maximumFractionDigits:0});
  const gap=report?.goal!=null?report.actual-report.goal:null;
  const percent=gap!==null && report?.goal && report.goal>0?gap/report.goal*100:null;
  const width=(n:number)=>Math.max(0,Math.min(100,report?.target?n/report.target*100:0));
  const card='min-w-0 bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-2xl p-5 shadow-sm border border-gray-200 dark:border-gray-700';
  const heading='flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300';
  const presets=it?[
    ['Sintesi','Riassumi il risultato e i fattori principali.'],['Obiettivi','Quantifica lo scostamento e valuta la proiezione.'],
    ['Rischi','Quali sono i due rischi principali?'],['Prossime azioni','Proponi tre azioni prioritarie per questa settimana.']
  ]:[['Summary','Summarize performance and its main drivers.'],['Target gap','Quantify the gap and assess the forecast.'],
    ['Key risks','Identify the two most material risks.'],['Next actions','Prioritize three concrete actions for this week.']];
  return <section className="mb-6 space-y-4" aria-label={label}>
    <div className="flex flex-wrap gap-3 items-center justify-between">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">{label}</h1>
      <div className="flex flex-wrap gap-2 text-sm font-semibold">
        <select aria-label={t('Season')} value={season} onChange={e=>change(e.target.value)} className="rounded-lg px-3 py-2 border bg-white dark:bg-gray-900 dark:text-white dark:border-gray-700">
          {options.map(s=><option key={s} value={s}>{t('Season')} {s.replace('-','/')}</option>)}
        </select>
      </div>
    </div>
    <div className="grid lg:grid-cols-2 gap-4">
      <article className={card}>
        <div className="flex flex-wrap justify-between gap-1 text-xs text-gray-500 dark:text-gray-400"><h2 className={heading}><Target size={16} className="text-red-600"/>{t('Season Pacing')}</h2>
          <span>{report?.through?`${it?'Contabilità':'Books'} · ${t('through')} ${formatCutoffMonth(report.through,language)}`:season}</span></div>
        {!report?<p role="status" className="my-5 text-sm">{loading?t('Loading...'):it?'Nessun dato disponibile per questa selezione.':'No data available for this selection.'}</p>:<>
          <div className="flex flex-wrap justify-between gap-2 mt-3 text-xs text-gray-500 dark:text-gray-400"><span>{t('Revenue')} / {t('Season Target')}</span><span>{it?'Scostamento del periodo':'Period gap'}</span></div>
          <div className="flex flex-wrap gap-2 items-baseline tabular-nums"><strong className="text-2xl">{euro(report.actual)}</strong><span className="text-sm text-gray-500">/ {euro(report.target)}</span>
            {gap!==null && <strong className={`ml-auto text-sm ${gap>=0?'text-emerald-600':'text-red-600'}`}>{gap>0?'+':''}{euro(gap)} {percent!==null?`(${percent>0?'+':''}${percent.toFixed(1)}%)`:''}</strong>}
          </div>
          <div className="relative my-3 h-2 rounded-full bg-gray-100 dark:bg-gray-700">
            <div className={`h-full rounded-full ${gap===null?'bg-blue-500':gap>=0?'bg-emerald-500':'bg-red-500'}`} style={{width:`${width(report.actual)}%`}}/>
            {report.goal!==null && <div className="absolute -top-1 h-4 w-0.5 bg-slate-900 dark:bg-white" style={{left:`${width(report.goal)}%`}}/>}
          </div>
          <div className="flex flex-wrap justify-between gap-2 text-xs text-gray-500 dark:text-gray-400"><span>{t('Goal to date')} <b>{euro(report.goal)}</b></span><span>{t('Projected Revenue')} <b>{euro(report.projected)}</b></span></div>
          <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">{report.name} · {report.through?(it?'Mesi chiusi · obiettivo in gioco':'Closed months · in-play target'):(it?'Dati storici':'Historical data')}</p>
        </>}
      </article>
      <article className={card}>
        <h2 className={heading}><MessageSquare size={16} className="text-red-600"/>{t('AI Advisor')}</h2>
        <div className="mt-3 grid sm:grid-cols-2 gap-2">{presets.map(([title,question])=><button key={title} disabled={!report} onClick={()=>ask(`${label} · ${season}. ${question} ${it?'Considera':'Focus on'} ${topics[page][it?1:0]}. ${it?'Distingui dati e ipotesi.':'Distinguish evidence from assumptions.'}`)} className="flex items-center justify-between text-left gap-2 text-sm rounded-lg bg-slate-50 dark:bg-slate-800 hover:border-red-400 px-3 py-3 border border-gray-200 dark:border-slate-700 disabled:opacity-50">{title}<ArrowUpRight size={14}/></button>)}</div>
      </article>
    </div>
  </section>;
}

export function RevenueReports({page,season,report,board,close}:{
  page:RevenuePage; season:string; report:SeasonReport|null; board?:()=>void; close:()=>void;
}){
  const {t,language}=useLanguage();
  const it=language==='it';
  function download(){
    if(!report) return;
    const url=URL.createObjectURL(new Blob([revenueCsv(report,it)],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download=`${page}-${season}.csv`;a.click();close();setTimeout(()=>URL.revokeObjectURL(url),30000);
  }
  const action='w-full flex flex-wrap items-center gap-2 p-2 rounded-lg text-xs font-semibold';
  return <section className="p-4 md:px-2 lg:px-4 space-y-2 border-t border-gray-100 dark:border-gray-800 text-gray-600 dark:text-gray-300">
    <h2 className="text-xs font-semibold uppercase tracking-wider">Report{it?'':'s'}</h2>
    <button onClick={download} disabled={!report} className={`${action} bg-red-600 hover:bg-red-700 text-white disabled:opacity-50`}>
      <Download size={16}/>{t('Download report')} · CSV
    </button>
    {board && <button onClick={()=>{close();board();}} className={`${action} border dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-800`}>
      <FileText size={16}/>{it?'Report per il CdA':'Board report'}
    </button>}
  </section>;
}
