import {inPlayForecast,phaseTargets,PHASE_GOAL_SHARE,type CorpVerticalsState} from './corpVerticals';

export const verticalNames = {
  ticketing:'Ticketing', gameday:'GameDay', sponsorship:'Sponsorship', merchandising:'Merchandising',
  venue_ops:'Venue Operations', bops:'BOps', sg:'Varese Basketball',
} as const;
export type Vertical = keyof typeof verticalNames;
export type RevenuePage = Vertical | 'home';
export type RevenueLine = {name:string; actual:number; goal:number|null; target:number|null; projected:number|null};
export type SeasonReport = RevenueLine & {
  season:string; through:string|null; rows:RevenueLine[]; months:{period:string;actual:number;goal:number}[];
};
export function booksReport(page:RevenuePage,state:CorpVerticalsState,includeTickets=false):SeasonReport|null {
  if(state.status!=='ok' || !state.data.closedPeriods.length) return null;
  const {verticals,closedPeriods,closedThrough,phases,rows}=state.data;
  const keys:Vertical[]=page==='home'?Object.keys(verticalNames) as Vertical[]:
    page==='gameday' && includeTickets?['gameday','ticketing']:[page];
  const lines:RevenueLine[]=[];
  for(const key of keys){
    const name=verticalNames[key];
    const b=verticals[name];
    if(!b || !b.closed_months) return null;
    const split=key==='ticketing'||key==='gameday'?phaseTargets(phases,closedPeriods,PHASE_GOAL_SHARE[key]):null;
    const target=split?.inPlay??b.goal_full_year;
    const forecast=inPlayForecast(b.earned_to_date,b.goal_to_date,target);
    lines.push({name,actual:b.earned_to_date,goal:b.goal_to_date,target,projected:forecast?.projection??null});
  }
  const months=closedPeriods.map(period=>{
    const selected=rows.filter(r=>r.closed_month && r.period===period && lines.some(l=>l.name===r.vertical));
    return {period,actual:selected.reduce((n,r)=>n+(r.earned_revenue??0),0),goal:selected.reduce((n,r)=>n+r.goal_revenue,0)};
  });
  const sum=(field:keyof Omit<RevenueLine,'name'>)=>lines.reduce((n,l)=>n+(l[field]??0),0);
  return {name:page==='home'?'Executive Overview':lines.map(l=>l.name).join(' + '),season:'26-27',through:closedThrough,
    actual:sum('actual'),goal:sum('goal'),target:sum('target'),projected:lines.some(l=>l.projected===null)?null:sum('projected'),rows:lines,months};
}

export function pastReport(season:string,name:string,rows:RevenueLine[]):SeasonReport|null {
  if(!rows.length) return null;
  const sum=(field:'target'|'projected'|'goal')=>rows.some(l=>l[field]===null)?null:rows.reduce((n,l)=>n+l[field]!,0);
  return {season,name,through:null,rows,months:[],actual:rows.reduce((n,l)=>n+l.actual,0),goal:sum('goal'),target:sum('target'),projected:sum('projected')};
}

export function revenueCsv(report:SeasonReport,it:boolean){
  const amount=(n:number|null)=>n===null?'':n.toFixed(2).replace('.',it?',':'.');
  const line=(r:RevenueLine)=>[r.name,amount(r.actual),amount(r.goal),amount(r.goal===null?null:r.actual-r.goal),amount(r.target),amount(r.projected)];
  const rows=[['Revenue Center',report.season,report.through?.slice(0,7)??'', 'EUR'],
    it?['Area','Ricavi','Obiettivo periodo','Scostamento','Obiettivo stagione','Proiezione']:['Section','Revenue','Period goal','Gap','Season target','Forecast'],
    line(report),...(report.rows.length>1?report.rows.map(line):[])];
  if(report.months.length) rows.push([],it?['Mese','Ricavi','Obiettivo','Scostamento']:['Month','Revenue','Goal','Gap'],
    ...report.months.map(m=>[m.period.slice(0,7),amount(m.actual),amount(m.goal),amount(m.actual-m.goal)]));
  return '\ufeff'+rows.map(row=>row.map(v=>'"'+v.replace(/"/g,'""')+'"').join(it?';':',')).join('\r\n');
}
