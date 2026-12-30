import {esc,header,printReportHtml,it} from './boardReportKit';
import type {PreparedReport} from '../utils/verticalReport';

function sections(r:PreparedReport){
  return [{title:'Risultato del periodo',columns:['Ricavi (€)','Obiettivo (€)','Scostamento (€)'],rows:[[r.actual,r.goal,r.gap]]},
    ...(r.target===null?[]:[{title:'Stagione',columns:['Obiettivo stagionale (€)','Proiezione (€)'],rows:[[r.target,r.forecast]]}]),...r.tables];
}
export function reportCsv(r:PreparedReport){
  const rows:(string|number|null)[][]=[[r.title,r.season,r.period]];
  for(const s of sections(r))rows.push([],[s.title],s.columns,...s.rows);
  if(r.note)rows.push([r.note]);
  return '\ufeff'+rows.map(row=>row.map(x=>{
    if(x==null)return '';
    if(typeof x==='number')return x.toFixed(2).replace('.',',');
    const safe=/^\s*[=+@-]/.test(x)?"'"+x:x;
    return `"${safe.replace(/"/g,'""')}"`;
  }).join(';')).join('\r\n');
}
export function verticalHtml(r:PreparedReport){
  const body=sections(r).map(s=>`<section><h2>${esc(s.title)}</h2><table><thead><tr>${s.columns.map(h=>`<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${s.rows.map(row=>`<tr>${row.map((x,i)=>{
    const delta=/Scostamento|Differenza|Var\. %/.test(s.columns[i]);
    const cls=typeof x==='number'&&delta&&x!==0?x>0?'good':'bad':'';
    return `<td class="${cls}">${x==null?'—':typeof x==='number'?it(x,2):esc(x)}</td>`;
  }).join('')}</tr>`).join('')}</tbody></table></section>`).join('');
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(r.title)} · ${esc(r.period)}</title><style>
    @page{size:A4;margin:14mm}body{font:11px Arial,sans-serif;color:#17263b;margin:0;font-variant-numeric:tabular-nums}
    header{display:flex;gap:14px;align-items:center;border-bottom:3px solid #df1426;padding-bottom:12px}img{width:40px}h1,p{margin:0}header p{margin-top:5px;color:#526079}
    h2{font-size:12px;margin:16px 0 6px}table{border-collapse:collapse;width:100%}td,th{text-align:right;padding:5px 8px;border-bottom:1px solid #dee4eb}th{color:#536379;background:#f3f5f8}td:first-child,th:first-child{text-align:left}
    section{break-inside:avoid}section:first-of-type td{font-size:16px;font-weight:bold}.good{color:#047857}.bad{color:#be123c}footer{margin-top:14px;color:#586477;font-size:10px}
    @media screen{body{max-width:740px;margin:30px auto}}*{print-color-adjust:exact}</style></head><body>${header(r.title,`${r.season} · ${r.period}`)}${body}<footer>Pallacanestro Varese · Revenue Center · EUR ${r.note?' · '+esc(r.note):''}</footer></body></html>`;
}
export function exportVertical(r:PreparedReport,pdf:boolean){
  if(pdf)return printReportHtml(verticalHtml(r));
  const url=URL.createObjectURL(new Blob([reportCsv(r)],{type:'text/csv;charset=utf-8'}));
  const link=document.createElement('a');link.href=url;link.download=`${r.title}-${r.season}-${r.period}`.replace(/[^a-z0-9-]+/gi,'_')+'.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return true;
}
