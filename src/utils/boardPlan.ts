import { MONTHLY_AREAS } from './monthlyBoardReport';

export const boardSections = {gameday:'GameDay',merch:'Merchandising',bops:'BOps',pl:'P&L',balance:'Balance sheet + cash flow'};
export type BoardSection = keyof typeof boardSections;
export type BoardPlan = { period:string; sections:BoardSection[]; areas:string[]; financeSummary:boolean };
export const areaLabels = MONTHLY_AREAS.map(a=>a.label);
export const sectionIds = Object.keys(boardSections) as BoardSection[];
export function defaultBoardPlan(period:string,finance:boolean):BoardPlan {
  return {period,sections:sectionIds.filter(s=>finance || (s!=='pl' && s!=='balance')),areas:areaLabels,financeSummary:finance};
}
function subset(list:unknown, allowed:string[]):boolean {
  return Array.isArray(list) && list.length<=allowed.length && new Set(list).size===list.length && list.every(v=>allowed.includes(v));
}
export function validBoardPlan(value:unknown,months:string[],finance:boolean):value is BoardPlan {
  if(!value || typeof value!=='object')return false;
  const p=value as BoardPlan;
  return Object.keys(p).length===4 && ['ytd',...months].includes(p.period) && subset(p.sections,defaultBoardPlan('',finance).sections)
    && subset(p.areas,areaLabels) && typeof p.financeSummary==='boolean' && (!p.financeSummary||finance)
    && Boolean(p.areas.length||p.sections.length||p.financeSummary);
}
