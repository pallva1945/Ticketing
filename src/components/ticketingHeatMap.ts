import type { TicketingReport } from '../utils/ticketingBoardReport';
import { heatCloud, advancePalette } from './ticketingHeatCloud';
import { fixtureKey } from '../config/arenaSeats';
import { card, e2, esc, footer, header, it, n0, p1 } from './boardReportKit';

type Geometry = [number, number, string, string, string, string];
interface Seat {
  label: string; zone: string; fascia: string; available: number; filled: number; revenue: number; paid: boolean;
  tickets: number; ga: number; advanceDays:number; advanceTickets:number;
}
interface Point extends Seat { x: number; y: number }
export interface HeatMap { points: Point[]; crest: string }

export function joinSeats(geometry: Geometry[], seats: Seat[], crest: string): HeatMap {
  const registry = new Map(seats.map(s => [s.label, s]));
  const points = geometry.map(([x,y,sector,row,number]) => {
    const label = (/^SKYBOX|^DIVANETTI/.test(sector) ? 'Settore ' : '') + sector +
      (row ? ` Fila ${row}` : '') + ` Posto ${number}`;
    const seat = registry.get(label);
    if (!seat || !seat.fascia || ![seat.revenue,seat.tickets,seat.ga,seat.advanceDays,seat.advanceTickets].every(Number.isFinite)) throw new Error('Invalid seat data');
    registry.delete(label);
    return { ...seat, x, y };
  });
  if (registry.size || points.length !== seats.length || !points.length) throw new Error('Geometry mismatch');
  return { points, crest };
}

export async function loadHeatMap(report: {heatGames:{day:string;opponent:string}[]}) {
  const keys = report.heatGames.map(g => fixtureKey(g.opponent, g.day));
  const [geometry, sales, logo] = await Promise.all([
    fetch('/seatmap/seats.json'),
    fetch('/api/ticketing/report-heat-map', { method: 'POST', credentials: 'include',
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ keys }) }),
    fetch('/seatmap/logo.png'),
  ]);
  if (!geometry.ok || !sales.ok || !logo.ok) throw new Error('Heat map unavailable');
  // Inline the crest: the print kit waits for HTML images, not external SVG resources.
  const blob = await logo.blob();
  const crest = await new Promise<string>((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
  return joinSeats(await geometry.json(), await sales.json(), crest);
}

// Same coordinate space and FIBA dimensions as the interactive map's drawCourt().
function court(id: string, crest: string) {
  const [a,b,c,d] = [2968,2640,5253,4119];
  const cx=(a+c)/2, cy=(b+d)/2, u=(d-b)*.745/15, margin=(d-b-15*u)/2;
  const radius=6.75, y=7.5-.9, x=1.575+Math.sqrt(radius**2-y**2);
  const end = `<path d="M0 ${-y} H${x} A6.75 6.75 0 0 1 ${x} ${y} H0" fill="#F1E1C1"/>
    <rect y="-2.45" width="5.8" height="4.9"/><circle cx="5.8" r="1.8"/>
    <path d="M1.575 -1.25 a1.25 1.25 0 0 1 0 2.5 M1.2 -.9 v1.8"/><circle cx="1.575" r=".23"/>`;
  return `<defs><linearGradient id="floor-${id}" x2="0" y2="1"><stop stop-color="#DC2636"/><stop offset="1" stop-color="#BD1A29"/></linearGradient></defs>
    <rect x="${a}" y="${b}" width="${c-a}" height="${d-b}" rx="46" fill="url(#floor-${id})"/>
    <rect x="${a+16}" y="${b+16}" width="${c-a-32}" height="${d-b-32}" rx="34" fill="none" stroke="white" stroke-opacity=".16" stroke-width="5"/>
    <g transform="translate(${cx} ${cy}) scale(${u})">
      <rect x="-14" y="-7.5" width="28" height="15" fill="#E6CC9C"/>
      <path stroke="#78501e" stroke-opacity=".09" stroke-width="${3/u}" d="${Array.from({length:39},(_,i)=>`M${(i+1)*.7-14} -7.5v15`).join(' ')}"/>
      <g stroke="#2B2B2B" stroke-width="${7/u}" stroke-linejoin="round" fill="none">
        <g transform="translate(-14 0)">${end}</g><g transform="translate(14 0) scale(-1 1)">${end}</g>
        <rect x="-14" y="-7.5" width="28" height="15"/><path d="M0 -7.5V7.5"/><circle r="1.8"/>
      </g>
      <image href="${esc(crest)}" x="-5" y="-2.444" width="10" height="5.2" preserveAspectRatio="xMidYMid meet"/>
    </g>
    <g fill="white" font-family="Barlow Condensed,Arial,sans-serif" font-weight="700" font-size="${margin*.62}" letter-spacing="${margin*.12}" text-anchor="middle" dominant-baseline="central">
      <text x="${cx}" y="${b+margin/2+4}">VARESE</text><text x="${cx}" y="${d-margin/2+4}">VARESE</text>
    </g>`;
}

const revenueScale = ['#EDEDED','#F6CB64','#E28732','#AC4368','#451D65'];
const singleColors = ['#E30613','#7FB0DC','#EDEDED'];
function arena(data: HeatMap, games: number, revenue: boolean, cap: number, advance=false) {
  const cloud = games > 1 ? heatCloud(data.points,revenue,cap,advance) : null;
  const palette = advance ? advancePalette : revenueScale;
  const rgb = palette.map(hex => [1,3,5].map(i => parseInt(hex.slice(i,i+2),16)));
  function shade(t: number) {
    const v = Math.max(0,Math.min(1,t))*4, i = Math.min(3,Math.floor(v));
    if (Number.isInteger(v)) return palette[v];
    return `rgb(${rgb[i].map((a,k)=>Math.round(a+(rgb[i+1][k]-a)*(v-i))).join(',')})`;
  }
  const single = games === 1 && !revenue && !advance;
  const id = advance?'advance':revenue ? 'income' : 'occupancy';
  const color = (s: Point) => advance ? (s.advanceTickets?shade(s.advanceDays/s.advanceTickets/cap):'#ededed') : revenue ? shade(cap ? Math.sqrt(s.revenue/cap) : 0) :
    singleColors[!s.filled ? 2 : s.paid ? 0 : 1];
  const dots = data.points.filter(s => !cloud || !s.available).map(s => `<circle cx="${s.x}" cy="${s.y}" r="13" ${s.available ?
    `fill="${color(s)}"` : 'fill="none" stroke="#818995" stroke-width="4"'}/>`).join('');
  const key = single ? ['Venduto','Omaggio','Vuoto'].map((label,i) =>
    `<span><i class="sq" style="border-radius:50%;background:${singleColors[i]}"></i>${label}</span>`).join('') :
    `<span>${advance?'0 gg':revenue?'€0':'0 gare'}</span><i style="flex:1;height:6px;background:linear-gradient(90deg,${cloud?.gradient ?? palette.join(',')})"></i>
     <span>${advance?cap+' gg e oltre':revenue ? e2(cap)+' e oltre' : games+' gare'}</span>`;
  const title = advance ? 'Anticipo di acquisto' : revenue ? 'Ricavo per posto' : 'Occupazione';
  const caption = advance ? 'TIX paganti · giorni medi' : revenue ? `${cloud?'Media locale · ':''}√ · P97` : single ? 'Gara singola' : 'Media locale · gare occupate';
  return `<section style="min-width:0"><h3 style="white-space:nowrap;height:16px;line-height:11px;letter-spacing:.035em">${title}<small>${caption}</small></h3>
    <svg xmlns="http://www.w3.org/2000/svg" viewBox="1810 820 5230 4760" style="display:block;width:100%;height:56mm;background:white" role="img" aria-label="${title}">
      ${court(id,data.crest)}${cloud?.layer ?? ''}${dots}</svg><div class="legend" style="align-items:center;gap:8px">${key}</div></section>`;
}

function totals(seats: Point[]) {
  const slots = seats.reduce((n,s)=>n+s.available,0);
  const filled = seats.reduce((n,s)=>n+s.filled,0);
  const revenue = seats.reduce((n,s)=>n+s.revenue,0);
  const tickets = seats.reduce((n,s)=>n+s.tickets,0);
  const ga = seats.reduce((n,s)=>n+s.ga,0);
  return {slots, filled, revenue, tickets, ga, occupancy: slots ? filled/slots : null, revpas: slots ? revenue/slots : null};
}
function breakdown(seats: Point[], games: number, by: 'zone'|'fascia') {
  const labels = by === 'zone' ? ['Par O','Par Ex','Par E','Trib G','Trib S','Gall G','Gall S','Curva','Courtside','Ospiti','Skyboxes'] : ['Premium','Select','Standard','Popular'];
  const rows = labels.map(name=>({name,...totals(seats.filter(s=>s[by]===name))}));
  if (by==='zone') rows.sort((a,b)=>(b.occupancy??-1)-(a.occupancy??-1));
  const row = (r: ReturnType<typeof totals> & {name: string}, total = false) => `
    <tr${total ? ' class="b" style="background:#f4f4f4"' : ''}>
      <td class="cv">${r.name}</td><td>${it(r.slots/games,r.slots%games ? 1 : 0)}</td>
      <td style="width:19%"><div class="bar" style="height:3px"><div class="fill" style="width:${100*(r.occupancy??0)}%"></div></div></td>
      <td>${p1(r.occupancy)}</td><td>${n0(r.tickets)}</td><td>${n0(r.ga)}</td>
      <td>${p1(r.tickets ? r.ga/r.tickets : null)}</td><td class="cv">${e2(r.revenue)}</td><td>${e2(r.revpas)}</td>
    </tr>`;
  return `<section><h3>${by==='zone'?'Per zona':'Per fascia'}<small>Posti e ricavo per posto: media per gara · Biglietti, GA e ricavi: totale periodo</small></h3>
    <table class="t"><thead><tr><th>${by==='zone'?'Zona':'Fascia'}</th><th>Posti vendibili</th><th colspan="2">Occupazione</th>
      <th>Biglietti</th><th>GA</th><th>GA %</th><th>Ricavo totale</th><th>Ricavo per posto</th></tr></thead>
    <tbody>${rows.map(r=>row(r)).join('')}${row({name:'Totale',...totals(seats)},true)}</tbody></table></section>`;
}

export function heatPage(r: Pick<TicketingReport,"scope"|"title"|"subtitle"|"generatedOn"> & {heatGames:{day:string;opponent:string}[]}, data: HeatMap) {
  const games = r.heatGames.length;
  const period = r.scope.kind === 'ytd' ? 'YTD' : r.title.replace(/^Ticketing Report · /,'');
  const seats = data.points.filter(s=>s.available);
  const {slots,occupancy,revpas} = totals(seats);
  const ordered = seats.map(s=>s.revenue).sort((a,b)=>a-b);
  const cap = ordered[Math.ceil(.97*ordered.length)-1] ?? 0;
  const timed = seats.filter(s=>s.advanceTickets>0);
  const leads = timed.map(s=>s.advanceDays/s.advanceTickets).sort((a,b)=>a-b);
  const maxDays = Math.max(1, Math.ceil(leads[Math.ceil(.97*leads.length)-1]??0));
  const volume = timed.reduce((n,s)=>n+s.advanceTickets,0);
  const count = games===1 ? '1 gara' : `${games} gare`;
  return `<article class="page heat">${header("Heat map dell'arena",`${period} · ${r.subtitle} · ${count}`)}
    <div class="cards" style="grid-template-columns:repeat(4,1fr);gap:2mm">
      ${card('Occupazione media posti vendibili',p1(occupancy),null,'',`${it(slots/games,slots%games?1:0)} posti vendibili per gara`)}
      ${card('Posti pieni in tutte le gare',n0(seats.filter(s=>s.filled===games).length),null,'','Inclusi gli omaggi')}
      ${card('Posti mai utilizzati',n0(seats.filter(s=>!s.filled).length),null,'','Nel periodo')}
      ${card('Ricavo per posto vendibile',e2(revpas),null,'','Media per gara')}
    </div>
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:3mm">${arena(data,games,false,cap)}${arena(data,games,true,cap)}${volume?arena(data,games,false,maxDays,true):'<section><h3>Anticipo di acquisto</h3>Nessuna data valida per biglietti singoli paganti.</section>'}</div>
    ${volume?`<p class="fine"><b>Anticipo medio: ${it(timed.reduce((n,s)=>n+s.advanceDays,0)/volume,1)} giorni · ${n0(volume)} biglietti.</b> Solo TIX paganti con data valida. 0 = giorno della gara. Grigio o bianco = nessun dato.</p>`:''}
    <div style="text-align:center;color:#555"><i class="sq" style="border:1px solid #818995;border-radius:50%"></i>Tribuna stampa, non in vendita</div>
    ${breakdown(seats,games,'zone')}${breakdown(seats,games,'fascia')}
    <p class="fine">GA = biglietti Giveaway, escluso Protocol. GA % = GA / biglietti emessi. Solo biglietti associati a posti vendibili.</p>
    <p class="fine">Fonte: BigQuery CRM_2526 + seat_registry_raw. Omaggi contati come occupati.</p>
    ${footer('Ticketing',r.generatedOn)}</article>`;
}
