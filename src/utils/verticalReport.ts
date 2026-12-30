import {gameDayFigures} from './gameDayBoardReport';
import {fixtureDay} from './fixtureEligibility';
import type {GameData,GameDayData,SponsorData} from '../types';
import type {CorpScreenRow} from './corpVerticals';
import {periodOf} from './corpVerticals';
import type {RevenuePage,SeasonReport} from './revenueCenter';

export type ReportInputs = {
  games:GameData[]; gameDays:GameDayData[]; sponsors:SponsorData[];
  arena?:{key:string;used:number;games:number}[];
  store:Record<string,{net:number;orders:number}>; books:CorpScreenRow[];
};
export type Options = {month:string; monthly:boolean; costs:boolean; insights:boolean; yoy:boolean};
export type RevenueSource = {name:string; values:number[]};
type Measure = {label:string; value:number; unit:'EUR'|'count'|'%'};
export type Table = {title:string; columns:string[]; rows:(string|number|null)[][]};

// Inputs already exclude today and future fixtures (Rome cutoff in App).
export function openGameMonths(page:RevenuePage,report:SeasonReport,inputs:ReportInputs){
  if(!report.through || (page!=='ticketing' && page!=='gameday'))return [];
  const games=page==='ticketing'?inputs.games:inputs.gameDays;
  const grouped=new Map<string,{period:string;actual:number;complete:boolean}>();
  for(const g of games){
    const period=periodOf(g.date);
    if(!period || period<=report.through || g.season?.replace('/','-')!==report.season) continue;
    const row=grouped.get(period)??{period,actual:0,complete:true};
    const net='tixRevenue' in g && !report.name.includes(' + ');
    if('tixRevenue' in g && (!gameDayFigures(g).complete || g.reported?.totalRevenue===false || (net && g.reported?.tixRevenue===false)))row.complete=false;
    const amount=g.totalRevenue-(net?g.tixRevenue:0);
    row.complete &&= Number.isFinite(amount);
    row.actual+=amount;
    grouped.set(period,row);
  }
  return [...grouped.values()].sort((a,b)=>a.period.localeCompare(b.period));
}

// Compare the same operational measure in both years, never prior-year sales to current books.
export function prepareReport(page:RevenuePage,report:SeasonReport,inputs:ReportInputs,options:Options,lines:RevenueSource[]=[]) {
  const months=report.months.filter(m=>!options.month||m.period===options.month);
  const open=options.month && !months.length?openGameMonths(page,report,inputs).find(m=>m.period===options.month):undefined;
  if(options.month && !months.length && !open?.complete)throw new Error('Incomplete reporting period');
  const actual=open?open.actual:months.length?months.reduce((n,m)=>n+m.actual,0):report.actual;
  const goal=open?null:months.length?months.reduce((n,m)=>n+m.goal,0):report.goal;
  const costs=months.map(m=>{
    const rows=inputs.books.filter(r=>r.period===m.period && r.closed_month && report.rows.some(l=>l.name===r.vertical));
    return rows.length===report.rows.length && rows.every(r=>r.cost!=null)?rows.reduce((n,r)=>n+r.cost!,0):null;
  });
  const cost=months.length && costs.every(c=>c!==null)?costs.reduce<number>((n,c)=>n+c!,0):null;
  const single=/^\d\d-\d\d$/.test(report.season);
  const year=2000+Number(report.season.slice(0,2));
  const periods=open?[open.period]:months.length?months.map(m=>m.period):single?Array.from({length:12},(_,i)=>new Date(Date.UTC(year,i+6,1)).toISOString().slice(0,10)):[];
  const previous=periods.map(p=>`${Number(p.slice(0,4))-1}${p.slice(4)}`);
  const metrics:Measure[]=[];
  function metric(label:string,value:number,unit:Measure['unit']='EUR') {if(Number.isFinite(value))metrics.push({label,value,unit});}
  const comparisons:(string|number|null)[][]=[];
  function compare(label:string,now:number,before:number){
    comparisons.push([label,now,before,now-before,before>0?(now/before-1)*100:null]);
  }
  if(page==='ticketing'||page==='gameday') {
    const games=page==='ticketing'?inputs.games:inputs.gameDays;
    const include=report.name.includes(' + ');
    const activity=(dates:string[])=>{
      const rows=games.filter(g=>dates.includes(periodOf(g.date)??''));
      const revenue=rows.reduce((s,g)=>s+g.totalRevenue-('tixRevenue' in g && !include?g.tixRevenue:0),0);
      const fans=rows.reduce((s,g)=>s+g.attendance,0);
      return {count:rows.length,fans,revenue,average:revenue/rows.length,perFan:revenue/fans};
    };
    const a=activity(periods),b=activity(previous);
    if(a.count){
      if(page==='gameday'){
        const matches=inputs.gameDays.filter(g=>periods.includes(periodOf(g.date)??''));
        metric('Hospitality',matches.reduce((n,g)=>n+g.hospitalityRevenue,0));
        metric('Merchandising in arena',matches.reduce((n,g)=>n+g.merchRevenue,0));
        metric('F&B',matches.reduce((n,g)=>n+g.fbRevenue,0));
      }
      metric('Partite',a.count,'count'); metric('Presenze',a.fans,'count'); metric('Ricavi per partita',a.average);metric('Ricavi per spettatore',a.perFan);
      if(b.count){compare('Ricavi partite (€)',a.revenue,b.revenue);compare('Partite',a.count,b.count);compare('€ per partita',a.average,b.average);compare('Presenze',a.fans,b.fans);}
    }
  } else if(page==='merchandising') {
    const sales=(dates:string[])=>dates.reduce((acc,p)=>({net:acc.net+(inputs.store[p]?.net??0),orders:acc.orders+(inputs.store[p]?.orders??0)}),{orders:0,net:0});
    const a=sales(periods),b=sales(previous);
    if(a.orders){metric('Ordini negozio',a.orders,'count');metric('Vendite nette negozio',a.net);metric('Scontrino medio',a.net/a.orders);
      if(b.orders){compare('Vendite nette negozio (€)',a.net,b.net);compare('Ordini',a.orders,b.orders);compare('Scontrino medio (€)',a.net/a.orders,b.net/b.orders);}}
  } else if(page==='sponsorship' && single && !options.month){
    const contracts=(start:number)=>inputs.sponsors.filter(s=>s.season.replace('/','-')===`${start%100}-${(start+1)%100}`);
    const a=contracts(year),b=contracts(year-1);
    const sum=(rows:SponsorData[])=>rows.reduce((n,s)=>n+s.sponsorReconciliation+s.csrReconciliation,0);
    if(a.length){metric('Contratti stagionali · Sponsorship + CSR',sum(a));metric('Cash',sum(a.filter(r=>r.contractType==='CASH')));metric('Cambio merce',sum(a.filter(r=>r.contractType==='CM')));
      if(b.length)compare('Contratti stagione intera (€)',sum(a),sum(b));}
  }
  if(page==='venue_ops' && inputs.arena?.length){
    const scope=inputs.arena.filter(m=>periods.includes(m.key+'-01'));
    if(scope.length){
      metric('Arena · giorni di attività',scope.reduce((n,m)=>n+m.used,0),'count');
      metric('Arena · partite',scope.reduce((n,m)=>n+m.games,0),'count');
    }
  }
  if(months.length){
    const byLine=lines.map(l=>({name:l.name,value:months.reduce((n,m)=>n+(l.values[(Number(m.period.slice(5,7))+5)%12]??0),0)}));
    for(const l of byLine.filter(l=>l.value!==0).sort((a,b)=>b.value-a.value).slice(0,5))metric(l.name,l.value);
    if(!metrics.length && page!=='home') metric('Ricavi medi mensili',actual/months.length);
    if(goal && goal>0)metric('Obiettivo periodo raggiunto',actual/goal*100,'%');
    if(months.length>1){const best=months.reduce((a,b)=>a.actual>=b.actual?a:b);metric(`Mese migliore · ${best.period.slice(0,7)}`,best.actual);}
  }
  if(options.month){
    const idx=report.months.findIndex(m=>m.period===options.month);
    if(idx>0){
      const prior=report.months[idx-1];
      metric(`Scostamento vs ${prior.period.slice(0,7)}`,actual-prior.actual);
    }
  }
  const displayCost=options.costs && cost!==null;
  const tables:Table[]=[];
  if(displayCost) tables.push({title:'Costi di competenza',columns:['Costi (€)','Ricavi meno costi (€)','Incidenza costi (%)'],rows:[[cost,actual-cost,actual>0?cost/actual*100:null]]});
  if(!options.month && report.rows.length>1) tables.push({title:'Aree',columns:['Area','Ricavi (€)','Obiettivo (€)','Scostamento (€)'],rows:report.rows.map(l=>[l.name,l.actual,l.goal,l.goal===null?null:l.actual-l.goal])});
  if(options.monthly && !options.month && months.length) tables.push({title:'Dettaglio mensile',columns:['Mese','Ricavi (€)','Obiettivo (€)','Scostamento (€)',...(displayCost?['Costi (€)']:[])],rows:months.map((m,i)=>[m.period.slice(0,7),m.actual,m.goal,m.actual-m.goal,...(displayCost?[costs[i]]:[])])});
  if(options.yoy && comparisons.length) tables.push({title:page==='sponsorship'?'YoY · contratti stagionali, non ricavi maturati':'YoY · dati operativi dello stesso periodo',columns:['Indicatore',report.season,`${(year-1)%100}-${year%100}`,'Differenza','Var. %'],rows:comparisons});
  if(options.insights && metrics.length) tables.push({title:'Indicatori chiave',columns:['Indicatore','Valore'],rows:metrics.map(m=>[m.label+(m.unit==='count'?'':` (${m.unit})`),m.value])});
  const heatGames=page==='ticketing' && report.season==='26-27'?inputs.games.filter(g=>periods.includes(periodOf(g.date)??'') && g.season?.replace('/','-')===report.season).map(g=>({day:fixtureDay(g.date),opponent:g.opponent})):[];
  const period=open?`${open.period.slice(0,7)} · Dati operativi · mese non chiuso`:months.length?options.month?options.month.slice(0,7):`YTD · ${months[0].period.slice(0,7)} – ${months[months.length-1].period.slice(0,7)}`:'Stagione';
  return {heatGames,title:report.name,season:report.season,period,actual,goal,gap:goal===null?null:actual-goal,tables,
    forecast:options.month?null:report.projected,target:options.month?null:report.target,
    note:!options.insights&&!options.yoy?null:page==='merchandising'?'Dati operativi: intero negozio, incluse vendite in arena. I ricavi contabili escludono la quota GameDay.':page==='ticketing'||page==='gameday'?'Dati operativi: partite disputate, tutte le competizioni.':null,
    hasCost:cost!==null,hasYoY:comparisons.length>0,hasMetrics:metrics.length>0};
}
export type PreparedReport=ReturnType<typeof prepareReport>;
