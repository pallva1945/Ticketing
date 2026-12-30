import type {BoardPlan,BoardSection} from '../utils/boardPlan';
import type { BsResponse, CfResponse, PlResponse, PlRow } from './finance/financeApi';
import type { BooksMonthSummary } from '../utils/monthlyBoardReport';
import { monthLabelIt } from '../utils/ticketingBoardReport';
import { DASH, delta, e0, esc, footer, header, it, p1, printReportHtml, reportDocument } from './boardReportKit';

/**
 * Monthly board report: cover with the books by area, then GameDay (2 pages), Merchandising (2 pages),
 * BOps advanced report and the financial statements (P&L, balance sheet, cash flow) for one closed month.
 * Sections arrive already built (or as an error / restricted note) so each one fails on its own.
 */

export type Section = { pages: string; count: number } | { error: string };
export type FinanceSection = { pl: PlResponse; bs: BsResponse; cf: CfResponse } | { restricted: true } | { error: string };

export interface MonthlyBoardInput {
  plan?:BoardPlan;
  ytd?: boolean;
  month: string; // YYYY-MM, a closed month of the books
  generatedOn: string; // YYYY-MM-DD
  books: BooksMonthSummary | null;
  gameDay: Section;
  merch: Section;
  finance: FinanceSection;
}

const MONTH_CAP = (ym: string) => monthLabelIt(ym).replace(/^./, c => c.toUpperCase());
const seasonOf = (ym: string) => { const y = Number(ym.slice(0, 4)) - (Number(ym.slice(5, 7)) >= 7 ? 0 : 1); return `${y}/${String(y + 1).slice(2)}`; };
const growth = (a: number | null, b: number | null) => (a === null || b === null || !b ? null : a / Math.abs(b) - 1);
/** Euro amounts in the statements: whole euros, negatives in parentheses (as on the Finance screen). */
const amt = (v: number | null | undefined) => {
  if (v === null || v === undefined) return DASH;
  const n = Math.round(v);
  return n < 0 ? `(${it(-n)})` : it(n);
};
const tone = (v: number | null) => (v === null || Math.round(v) === 0 ? '' : v > 0 ? 'up' : 'down');
const varCell = (v: number | null) => `<span class="d ${tone(v)}">${amt(v)}</span>`;
const varPct = (v: number | null, base: number | null) => {
  if (v === null || base === null || Math.abs(base) < 0.5) return DASH;
  const pct = v / Math.abs(base);
  return `<span class="d ${tone(v)}">${pct < 0 ? '(' : ''}${it(Math.abs(pct) * 100, 1)}%${pct < 0 ? ')' : ''}</span>`;
};

const CSS = `<style>
  body { counter-reset: pg; } .page { counter-increment: pg; } .page footer::after { content: " · pagina " counter(pg); }
  .cover .hd h1 { font-size: 26px; } .cover .kicker { font-size: 9px; letter-spacing: .18em; text-transform: uppercase; color: var(--red); font-weight: 700; margin: 6mm 0 0; }
  .toc { display: grid; grid-template-columns: repeat(4, 1fr); gap: 3mm; }
  .toc div { border: 1px solid #dcdcdc; border-top: 3px solid var(--red); padding: 6px 9px; } .toc b { display: block; font-size: 11px; } .toc span { font-size: 8px; color: #555; }
  .t.fin td, .t.fin th { padding-top: 2.2px; padding-bottom: 2.2px; } .t.fin th { white-space: nowrap; } .t.fin tr.h td { font-weight: 800; text-transform: uppercase; font-size: 7.4px; letter-spacing: .06em; padding-top: 7px; border-bottom: 1px solid #141414; }
  .t.fin tr.k td { font-weight: 800; border-top: 1.5px solid #141414; background: #f6f6f6; } .t.fin tr.s td { font-weight: 700; }
  .t th.band, .t td.band { background: #faf1f1; }
  .ebars { display: grid; grid-template-columns: repeat(12, 1fr); gap: 4px; } .ebar { text-align: center; }
  .ebar .pl { position: relative; height: 26mm; border-bottom: 1px solid #141414; } .ebar .zero { position: absolute; left: 0; right: 0; border-top: 1px solid #999; }
  .ebar i { position: absolute; width: 36%; } .ebar i.a { left: 12%; background: var(--red); } .ebar i.b { right: 12%; background: #c9c9c9; }
  .ebar i.a.pos { background: #1d8a3c; } .ebar .cl { font-size: 7.5px; } .ebar.sel .cl { font-weight: 800; color: var(--red); }
  .placeholder { border: 1.5px dashed #c9c9c9; padding: 10mm; text-align: center; color: #555; font-size: 10px; line-height: 1.5; }
  .placeholder b { display: block; font-size: 13px; color: #141414; margin-bottom: 2mm; }
</style>`;

function sectionPage(title: string, subtitle: string, body: string, area: string, day: string) {
  return `<article class="page">${header(title, subtitle)}${body}${footer(area, day)}</article>`;
}

const unavailable = (title: string, subtitle: string, message: string, area: string, day: string) =>
  sectionPage(title, subtitle, `<div class="placeholder"><b>Sezione non disponibile</b>${esc(message)}</div>`, area, day);

// ---- Cover ---------------------------------------------------------------------------------

function booksTable(b: BooksMonthSummary, ytd=false, areas?:string[]) {
  const selected=areas?areas.flatMap(label=>b.areas.filter(a=>a.label===label)):b.areas;
  if(!selected.length)return '';
  const subtotal={...b.total};
  if(selected.length<b.areas.length){
    subtotal.label='Totale selezione';
    for(const key of ['monthGoal','monthEarned','ytdGoal','ytdEarned','seasonGoal'] as const)
      subtotal[key]=selected.reduce((n,r)=>n+(r[key]??0),0);
  }
  const row = (a: BooksMonthSummary['total'], strong = false) => `<tr class="${strong ? 'b' : ''}"><td>${esc(a.label)}</td>
    ${ytd?'':`<td class="pv">${e0(a.monthGoal)}</td><td class="cv">${a.monthEarned === null ? 'non chiuso' : e0(a.monthEarned)}</td><td>${a.monthEarned === null ? '' : delta(growth(a.monthEarned, a.monthGoal))}</td>`}
    <td class="pv band">${e0(a.ytdGoal)}</td><td class="cv band">${e0(a.ytdEarned)}</td><td class="band">${delta(growth(a.ytdEarned, a.ytdGoal))}</td>
    <td class="pv">${e0(a.seasonGoal)}</td><td>${p1(a.seasonGoal ? a.ytdEarned / a.seasonGoal : null)}</td></tr>`;
  return `<section class="box"><h3><span>Ricavi per area · libri contabili</span><small>obiettivo e incassato · mesi chiusi · ${esc(MONTH_CAP(b.month))}</small></h3>
    <table class="t"><thead><tr><th>Area</th>${ytd?'':'<th>Obiettivo mese</th><th>Incassato mese</th><th>Δ</th>'}<th class="band">Obiettivo progressivo</th><th class="band">Incassato progressivo</th><th class="band">Δ</th><th>Obiettivo stagione</th><th>Raggiunto</th></tr></thead>
    <tbody>${selected.map(a => row(a)).join('')}${row(subtotal, true)}</tbody></table>
    <p class="muted">Progressivo = da luglio a ${esc(monthLabelIt(b.month))}. Δ verde quando l’incassato supera l’obiettivo, rosso quando è sotto. Il merchandising venduto in arena è incluso in GameDay.</p></section>`;
}

function financeTiles(f: FinanceSection, month: string, cumulative=false) {
  if ('restricted' in f) return `<p class="muted">Conto economico, stato patrimoniale e rendiconto finanziario sono riservati agli utenti con accesso Finance.</p>`;
  if ('error' in f) return '';
  const i = f.pl.months.findIndex(m => m.month === month);
  if (i < 0) return '';
  const costs = (pick: (r: PlRow) => (number | null)[], to: number, from = to) =>
    f.pl.costs.reduce((s, c) => s + pick(c.subtotal).slice(from, to + 1).reduce<number>((t, v) => t + (v ?? 0), 0), 0);
  const ytd = (r: PlRow, kind: 'actual' | 'budget') => r[kind].slice(0, i + 1).reduce<number>((s, v) => s + (v ?? 0), 0);
  const tile = (v: string, label: string, sub: string) => `<div class="tile"><b>${v}</b><span>${label}<br>${sub}</span></div>`;
  if(cumulative) return `<section class="box"><h3>Conto economico · YTD</h3><div class="tiles">
    ${tile(amt(ytd(f.pl.revenue.subtotal,'actual')), 'Ricavi YTD', `budget ${amt(ytd(f.pl.revenue.subtotal,'budget'))}`)}
    ${tile(amt(costs(r=>r.actual,i,0)), 'Costi YTD', `budget ${amt(costs(r=>r.budget,i,0))}`)}
    ${tile(amt(ytd(f.pl.ebitda,'actual')), 'EBITDA YTD', `budget ${amt(ytd(f.pl.ebitda,'budget'))}`)}
  </div></section>`;
  return `<section class="box"><h3><span>Conto economico in sintesi</span><small>libro di gestione · budget del mese e progressivo</small></h3><div class="tiles four" style="margin-top:0">
    ${tile(amt(f.pl.revenue.subtotal.actual[i]), `Ricavi ${esc(monthLabelIt(month))}`, `budget ${amt(f.pl.revenue.subtotal.budget[i])}`)}
    ${tile(amt(costs(r => r.actual, i)), 'Costi del mese', `budget ${amt(costs(r => r.budget, i))}`)}
    ${tile(amt(f.pl.ebitda.actual[i]), 'EBITDA del mese', `budget ${amt(f.pl.ebitda.budget[i])} · scost. ${varCell((f.pl.ebitda.actual[i] ?? 0) - (f.pl.ebitda.budget[i] ?? 0))}`)}
    ${tile(amt(ytd(f.pl.ebitda, 'actual')), 'EBITDA progressivo', `budget ${amt(ytd(f.pl.ebitda, 'budget'))} · scost. ${varCell(ytd(f.pl.ebitda, 'actual') - ytd(f.pl.ebitda, 'budget'))}`)}
  </div></section>`;
}

function cover(input: MonthlyBoardInput, toc: { title: string; note: string; page: number }[]) {
  const m = MONTH_CAP(input.month);
  return `<article class="page cover">${header(input.ytd?'Report YTD al Consiglio · da luglio':'Report mensile al Consiglio', `${m} · Stagione ${seasonOf(input.month)} · Pallacanestro Varese`)}
    ${toc.length?'<p class="kicker">Contenuto</p>':''}
    <div class="toc">${toc.map(s => `<div><b>${esc(s.title)}</b><span>pagina ${s.page} · ${esc(s.note)}</span></div>`).join('')}</div>
    ${input.books ? booksTable(input.books,input.ytd,input.plan?.areas) : '<section class="box"><h3><span>Ricavi per area</span></h3><p class="muted">I libri contabili non sono leggibili: nessun obiettivo mostrato.</p></section>'}
    ${input.plan&&!input.plan.financeSummary?'':financeTiles(input.finance, input.month,input.ytd)}
    <p class="fine">Obiettivi e incassati dai libri contabili (mesi chiusi). I dati operativi, se inclusi, riportano le gare e le vendite ${input.ytd?'da luglio alla chiusura':'del mese'} confrontate con le stagioni precedenti.</p>
    ${footer(input.ytd?'Report YTD':'Report mensile', input.generatedOn)}</article>`;
}

// ---- BOps ------------------------------------------------------------------------------------

function bopsPage(input: MonthlyBoardInput) {
  const b = input.books?.areas.find(a => a.label === 'BOps');
  const tiles = b ? `<div class="tiles three">
      <div class="tile"><b>${b.monthEarned === null ? DASH : e0(b.monthEarned)}</b><span>Ricavi BOps ${esc(monthLabelIt(input.month))}<br>obiettivo ${e0(b.monthGoal)} · ${b.monthEarned === null ? 'non chiuso' : delta(growth(b.monthEarned, b.monthGoal))}</span></div>
      <div class="tile"><b>${e0(b.ytdEarned)}</b><span>Progressivo<br>obiettivo ${e0(b.ytdGoal)} · ${delta(growth(b.ytdEarned, b.ytdGoal))}</span></div>
      <div class="tile"><b>${e0(b.seasonGoal)}</b><span>Obiettivo stagione<br>${p1(b.seasonGoal ? b.ytdEarned / b.seasonGoal : null)} raggiunto</span></div>
    </div>` : '';
  return sectionPage('BOps · Advanced report', `${MONTH_CAP(input.month)} · Stagione ${seasonOf(input.month)}`,
    `${tiles}<div class="placeholder"><b>Advanced report in arrivo</b>Il report avanzato BOps si scarica dal portale del club (basket.pallacanestrovarese.club, area riservata).<br>Sarà inserito qui appena il portale sarà accessibile dall’app.</div>`,
    'BOps', input.generatedOn);
}

// ---- Financial statements ------------------------------------------------------------------

function plPage(pl: PlResponse, month: string, day: string) {
  const i = pl.months.findIndex(m => m.month === month);
  const ytd = (r: PlRow, k: 'actual' | 'budget') => r[k].slice(0, i + 1).reduce<number>((s, v) => s + (v ?? 0), 0);
  const row = (r: PlRow, cls = '') => {
    const a = r.actual[i]; const b = r.budget[i];
    const ya = ytd(r, 'actual'); const yb = ytd(r, 'budget');
    return `<tr class="${cls}"><td>${esc(r.label)}</td><td class="cv">${amt(a)}</td><td class="pv">${amt(b)}</td><td>${a === null ? DASH : varCell(a - (b ?? 0))}</td>
      <td class="cv band">${amt(ya)}</td><td class="pv band">${amt(yb)}</td><td class="band">${varCell(ya - yb)}</td><td class="band">${varPct(ya - yb, yb)}</td></tr>`;
  };
  const section = (s: PlResponse['revenue']) => `<tr class="h"><td colspan="8">${esc(s.title)}</td></tr>${s.lines.map(l => row(l)).join('')}${row(s.subtotal, 's')}`;
  // EBITDA month by month (season), actual vs budget.
  const vals = pl.months.flatMap((_, k) => [pl.ebitda.actual[k] ?? 0, pl.ebitda.budget[k] ?? 0]);
  const max = Math.max(1, ...vals.map(Math.abs));
  const top = Math.max(0, ...vals) / max; const bottom = Math.max(0, ...vals.map(v => -v)) / max; const span = top + bottom || 1;
  const zero = bottom / span * 100;
  const bar = (v: number | null, cls: string) => v === null ? '' : `<i class="${cls}${v >= 0 ? ' pos' : ''}" style="bottom:${v >= 0 ? zero : zero - Math.abs(v) / max / span * 100}%;height:${Math.abs(v) / max / span * 100}%"></i>`;
  const chart = `<section class="box"><h3><span>EBITDA mese per mese</span><small>consuntivo (verde positivo, rosso negativo) e budget (grigio)</small></h3>
    <div class="ebars">${pl.months.map((m, k) => `<div class="ebar ${m.month === month ? 'sel' : ''}"><div class="pl"><div class="zero" style="bottom:${zero}%"></div>${m.closed ? bar(pl.ebitda.actual[k], 'a') : ''}${bar(pl.ebitda.budget[k], 'b')}</div>
      <div class="cl">${esc(monthLabelIt(m.month).slice(0, 3))}</div><div class="cs">${m.closed ? amt(pl.ebitda.actual[k]) : ''}</div></div>`).join('')}</div></section>`;
  return sectionPage('Conto economico', `${MONTH_CAP(month)} e progressivo luglio–${monthLabelIt(month)} · Stagione ${pl.fiscalYear}`,
    `<section class="box"><table class="t fin"><thead><tr><th>Euro</th><th>${esc(MONTH_CAP(month))}</th><th>Budget</th><th>Scostamento</th><th class="band">Progressivo</th><th class="band">Budget</th><th class="band">Scostamento</th><th class="band">Scost. %</th></tr></thead>
      <tbody>${section(pl.revenue)}${pl.costs.map(section).join('')}${row(pl.ebitda, 'k')}${section(pl.below)}${row(pl.net, 'k')}</tbody></table>
      <p class="muted">Ricavi positivi, costi tra parentesi. Scostamento = consuntivo − budget: verde è meglio per il club, rosso è peggio. Libro di gestione di Pallacanestro Varese (Varese Basketball esclusa).</p></section>
    ${chart}`, 'Bilancio', day);
}

function bsCfPage(bs: BsResponse, cf: CfResponse, month: string, day: string) {
  const col = bs.columns.findIndex(c => c.monthEnd === `${month}-01`);
  const open = bs.columns.findIndex(c => c.opening);
  const prev = col > 0 ? col - 1 : -1;
  const dd = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;
  const heads = [open, prev !== open ? prev : -1, col].filter(i => i >= 0);
  const bsRows = bs.sides.map(side => `<tr class="h"><td colspan="${heads.length + 2}">${side.id === 'assets' ? 'Attivo' : 'Patrimonio netto e passivo'}</td></tr>${side.blocks.map(b => `
      ${b.lines.map(l => `<tr><td>${esc(l.line)}</td>${heads.map(h => `<td class="${h === col ? 'cv' : 'pv'}">${amt(l.values[h])}</td>`).join('')}<td class="band">${amt((l.values[col] ?? 0) - (l.values[open] ?? 0))}</td></tr>`).join('')}
      <tr class="s"><td>Totale ${esc(b.block.toLowerCase())}</td>${heads.map(h => `<td>${amt(b.subtotal[h])}</td>`).join('')}<td class="band">${amt((b.subtotal[col] ?? 0) - (b.subtotal[open] ?? 0))}</td></tr>`).join('')}
    <tr class="k"><td>${esc(side.id === 'assets' ? 'Totale attivo' : 'Totale patrimonio netto e passivo')}</td>${heads.map(h => `<td>${amt(side.total[h])}</td>`).join('')}<td class="band">${amt((side.total[col] ?? 0) - (side.total[open] ?? 0))}</td></tr>`).join('');
  const unbalanced = col >= 0 && Math.abs(bs.difference[col]) > 1 ? `<p class="muted" style="color:#d0021b">Lo stato patrimoniale non quadra per ${amt(bs.difference[col])} al ${dd(bs.columns[col].date)}.</p>` : '';
  const ci = cf.months.indexOf(month);
  const cfY = (values: number[]) => values.slice(0, ci + 1).reduce((s, v) => s + v, 0);
  const cfRow = (label: string, values: number[], cls = '') => `<tr class="${cls}"><td>${esc(label)}</td><td class="cv">${amt(values[ci])}</td><td class="band">${amt(cfY(values))}</td></tr>`;
  const cfRows = [
    ...cf.blocks.map(b => `<tr class="h"><td colspan="3">${esc(b.block)}</td></tr>${b.lines.map(l => cfRow(l.line, l.values)).join('')}${cfRow(`Flusso netto ${b.block.toLowerCase()}`, b.subtotal, 's')}`),
    cf.reconcile ? `<tr class="h"><td colspan="3">${esc(cf.reconcile.block)}</td></tr>${cf.reconcile.lines.map(l => cfRow(l.line, l.values)).join('')}` : '',
    cf.net ? cf.net.lines.map(l => cfRow(cf.net!.lines.length === 1 ? 'Variazione netta di cassa e banche' : l.line, l.values, 'k')).join('') : '',
  ].join('');
  const bsTable = col < 0 ? '<p class="muted">Stato patrimoniale non disponibile per il mese scelto.</p>'
    : `<table class="t fin"><thead><tr><th>Euro</th>${heads.map(h => `<th>${bs.columns[h].opening ? 'Apertura' : 'Fine mese'} ${dd(bs.columns[h].date)}</th>`).join('')}<th class="band">Variazione da apertura</th></tr></thead><tbody>${bsRows}</tbody></table>${unbalanced}`;
  const cfTable = ci < 0 ? '<p class="muted">Rendiconto finanziario non disponibile per il mese scelto.</p>'
    : `<table class="t fin"><thead><tr><th>Euro</th><th>${esc(MONTH_CAP(month))}</th><th class="band">Progressivo</th></tr></thead><tbody>${cfRows}</tbody></table>`;
  return sectionPage('Stato patrimoniale e flussi di cassa', `${MONTH_CAP(month)} · dai libri del commercialista, non ancora rettificati per i ratei di gestione`,
    `<section class="box"><h3><span>Stato patrimoniale</span><small>apertura provvisoria</small></h3>${bsTable}</section>
      <section class="box"><h3><span>Rendiconto finanziario</span><small>entrate positive, uscite tra parentesi</small></h3>${cfTable}</section>`, 'Bilancio', day);
}

function financePages(input: MonthlyBoardInput) {
  const f = input.finance;
  const sub = `${MONTH_CAP(input.month)} · Stagione ${seasonOf(input.month)}`;
  if ('restricted' in f) {
    return sectionPage('Bilancio', sub, `<div class="placeholder"><b>Sezione riservata</b>Conto economico, stato patrimoniale e rendiconto finanziario sono inclusi solo per gli utenti con accesso Finance.</div>`, 'Bilancio', input.generatedOn);
  }
  if ('error' in f) return unavailable('Bilancio', sub, f.error, 'Bilancio', input.generatedOn);
  return `${plPage(f.pl, input.month, input.generatedOn)}${bsCfPage(f.bs, f.cf, input.month, input.generatedOn)}`;
}

// ---- Document ------------------------------------------------------------------------------

const pagesOf = (s: Section) => ('error' in s ? 1 : s.count);
export const financePageCount = (f: FinanceSection) => ('pl' in f ? 2 : 1);

export function monthlyBoardReportHtml(input: MonthlyBoardInput) {
  const sub = `${MONTH_CAP(input.month)} · Stagione ${seasonOf(input.month)}`;
  const gd = 'error' in input.gameDay ? unavailable('GameDay', sub, input.gameDay.error, 'GameDay', input.generatedOn) : input.gameDay.pages;
  const mc = 'error' in input.merch ? unavailable('Merchandising', sub, input.merch.error, 'Merchandising', input.generatedOn) : input.merch.pages;
  const toc: { title: string; note: string; page: number }[] = [];
  let page = 2;
  if(input.plan){
    const f=input.finance;
    const content:Record<BoardSection,()=>[string,string,number,string]>={
      gameday:()=>['GameDay',input.ytd?'gare YTD':'gare del mese',pagesOf(input.gameDay),gd],
      merch:()=>['Merchandising',input.ytd?'vendite YTD':'vendite del mese',pagesOf(input.merch),mc],
      bops:()=>['BOps','advanced report',1,bopsPage(input)],
      pl:()=>['Conto economico','P&L',1,'pl' in f?plPage(f.pl,input.month,input.generatedOn):financePages(input)],
      balance:()=>['Stato patrimoniale','flussi di cassa',1,'bs' in f?bsCfPage(f.bs,f.cf,input.month,input.generatedOn):financePages(input)],
    };
    const pages=input.plan.sections.map(key=>{
      const [title,note,count,html]=content[key]();
      toc.push({title,note,page});page+=count;return html;
    });
    return reportDocument(`Pallacanestro_Varese_Custom_${input.ytd?'YTD_':''}${input.month}`,CSS+cover(input,toc)+pages.join(''));
  }
  for (const [title, note, count] of [
    ['GameDay', input.ytd?'gare YTD':'gare del mese', pagesOf(input.gameDay)],
    ['Merchandising', input.ytd?'vendite YTD':'vendite del mese', pagesOf(input.merch)],
    ['BOps', 'advanced report', 1],
    ['Bilancio', 'conto economico, stato patrimoniale, flussi di cassa', financePageCount(input.finance)],
  ] as const) { toc.push({ title, note, page }); page += count; }
  const body = `${CSS}${cover(input, toc)}${gd}${mc}${bopsPage(input)}${financePages(input)}`;
  return reportDocument(`Pallacanestro_Varese_Report_${input.ytd?'YTD':'mensile'}_${input.month}`, body);
}

export function printMonthlyBoardReport(input: MonthlyBoardInput, opened?: Window | null): boolean {
  return printReportHtml(monthlyBoardReportHtml(input), opened);
}
