import { growth, seasonLabel, shortDay } from '../utils/ticketingBoardReport';

/** Shared building blocks of the Italian A4 board reports (Ticketing and GameDay): formats, cards, goal panels, charts, print. */

export const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
// Italian separators with grouping from four digits (Intl's it-IT skips it below 10.000).
export const it = (v: number, digits = 0) => {
  const [whole, decimals] = Math.abs(v).toFixed(digits).split('.');
  return `${v < 0 && Number(Math.abs(v).toFixed(digits)) !== 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${decimals ? `,${decimals}` : ''}`;
};
export const DASH = '–';
type Num = number | null | undefined;
export const n0 = (v: Num) => (v === null || v === undefined ? DASH : it(Math.round(v)));
export const e0 = (v: Num) => (v === null || v === undefined ? DASH : `€${it(Math.round(v))}`);
export const e2 = (v: Num) => (v === null || v === undefined ? DASH : `€${it(v, 2)}`);
export const eM = (v: Num) => (v === null || v === undefined ? DASH : `€${it(v / 1e6, 3)}M`);
export const eK = (v: number) => `€${it(Math.round(v / 1000))}K`;
export const p1 = (v: Num) => (v === null || v === undefined ? DASH : `${it(v * 100, 1)}%`);
export const signed = (v: number | null, unit = '%') => {
  if (v === null || !Number.isFinite(v)) return DASH;
  const x = unit === '%' ? v * 100 : v;
  const r = Math.round(x * 10) / 10;
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${it(Math.abs(r), 1)}${unit === '%' ? '%' : ' pp'}`;
};
const tone = (v: number | null) => (v === null || Math.round(v * 1000) === 0 ? '' : v > 0 ? 'up' : 'down');
export const delta = (v: number | null, unit = '%') => `<span class="d ${tone(v)}">${signed(v, unit)}</span>`;
export const pp = (a: number | null, b: number | null) => (a === null || b === null ? null : (a - b) * 100);

export function card(label: string, value: string, d: number | null, base: string, note: string) {
  return `<div class="card"><div class="lab">${esc(label)}</div><div class="big">${value}</div>
    <div class="cmp">${d === null ? '' : `${delta(d)} vs `}${base}</div><div class="note">${note}</div></div>`;
}

export function rowBars(prev: number | null, cur: number | null, max: number) {
  const w = (v: number | null) => (v === null || !(max > 0) ? 0 : Math.max(1, v / max * 100));
  return `<div class="rb"><i class="g" style="width:${w(prev)}%"></i><i class="r" style="width:${w(cur)}%"></i></div>`;
}

export function legend(seasons: string[]) {
  const shades = ['#e3e3e3', '#c9c9c9', '#a3a3a3'];
  return `<div class="leg">${seasons.map((s, i) => `<span><i style="background:${i === seasons.length - 1 ? 'var(--red)' : shades[Math.max(0, shades.length - (seasons.length - 1) + i)]}"></i>${seasonLabel(s)}</span>`).join('')}</div>`;
}

export function header(title: string, subtitle: string) {
  return `<header class="hd"><img src="/pv-logo.png" alt="Pallacanestro Varese"><div><h1>${esc(title)}</h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div></header>`;
}

export function footer(area: string, day: string) {
  const [y, m, d] = day.split('-');
  return `<footer>Pallacanestro Varese · ${esc(area)} · dati al ${d}/${m}/${y}</footer>`;
}

/** Goal of one competition at the page's share of the books' phase goals. */
export interface GoalBlock {
  league: string; goal: number | null; ifQualify: number; homeGames: number | null;
  played: number; collected: number; avg: number | null;
  vsPrevious: number | null; games: { opponent: string; day: string }[];
}

const LEAGUE_TITLES: Record<string, string> = { LBA: 'Obiettivo regular season', BCL: 'Basketball Champions League', FEC: 'FIBA Europe Cup' };

function progress(goal: GoalBlock) {
  if (goal.goal === null || goal.homeGames === null) return '';
  const share = Math.min(1, goal.collected / goal.goal);
  const pace = Math.min(1, goal.played / goal.homeGames);
  const fmt = goal.goal >= 1e6 ? eM : e0;
  return `<div class="legend"><span><i class="sq red"></i><b>Incassato ${fmt(goal.collected)}</b></span>
      <span><i class="sq grey"></i><b>Da incassare ${fmt(Math.max(0, goal.goal - goal.collected))}</b></span></div>
    <div class="bar"><div class="fill" style="width:${share * 100}%"></div><div class="pace" style="left:${pace * 100}%"></div></div>
    <div class="barnote"><span>${p1(goal.collected / goal.goal)} dell’obiettivo · ${goal.played} ${goal.played === 1 ? 'gara' : 'gare'} su ${goal.homeGames}</span><span>Passo gare ${p1(pace)} ┆</span></div>`;
}

function goalHead(goal: GoalBlock, previous: string | null) {
  const right = goal.goal === null ? 'obiettivo non disponibile'
    : `${goal.league === 'LBA' ? eM(goal.goal) : `goal ${eK(goal.goal)}`}${goal.vsPrevious !== null && previous ? ` · ${signed(goal.vsPrevious)} vs incasso ${goal.league} ${seasonLabel(previous)}` : ''}`;
  return `<h3><span>${esc(LEAGUE_TITLES[goal.league] ?? goal.league)}</span><small>${right}</small></h3>`;
}

function qualifyNote(goal: GoalBlock) {
  return goal.ifQualify > 0 ? `<p class="muted">Se ci qualifichiamo alle fasi successive: + ${goal.ifQualify >= 1e6 ? eM(goal.ifQualify) : e0(goal.ifQualify)} (non incluso nell’obiettivo).</p>` : '';
}

/** Main competition panel: progress, projection, average needed and the season-to-date total of every competition. */
export function mainGoalPanel(goal: GoalBlock, previous: string | null, ytdTotal: number, ytdLabel: string, note = '') {
  const ytdTile = `<div class="tile"><b>${e0(ytdTotal)}</b><span>${ytdLabel}</span></div>`;
  if (goal.goal === null || goal.homeGames === null) {
    return `<section class="box">${goalHead(goal, previous)}<p class="muted">Obiettivo non disponibile: le fasi dell’obiettivo non sono leggibili dai libri contabili. Nessun valore inventato.</p>
      <div class="tiles three">${ytdTile}</div></section>`;
  }
  const projection = goal.avg !== null ? goal.avg * goal.homeGames : null;
  const remaining = goal.homeGames - goal.played;
  const needed = remaining > 0 ? Math.max(0, goal.goal - goal.collected) / remaining : null;
  return `<section class="box">${goalHead(goal, previous)}${progress(goal)}
    <div class="tiles three">
      <div class="tile"><b>${eM(projection)}</b><span>Proiezione a fine RS<br>al passo attuale · ${delta(growth(projection, goal.goal))}</span></div>
      <div class="tile"><b>${needed === null ? DASH : e0(needed)}</b><span>Media necessaria<br>nelle ${remaining} gare restanti</span></div>
      ${ytdTile}
    </div>${note}${qualifyNote(goal)}</section>`;
}

/** Other competition panel (e.g. BCL): progress plus two tiles chosen by the page, average needed and projection. */
export function sideGoalPanel(goal: GoalBlock, previous: string | null, tiles: string) {
  const proj = goal.avg !== null && goal.homeGames !== null ? goal.avg * goal.homeGames : null;
  const remaining = goal.homeGames !== null ? goal.homeGames - goal.played : null;
  const needed = goal.goal !== null && remaining ? Math.max(0, goal.goal - goal.collected) / remaining : null;
  const games = goal.games.map(g => `${esc(g.opponent)} ${shortDay(g.day)}`).join(' · ');
  return `<section class="box euro">${goalHead(goal, previous)}${progress(goal)}
    <div class="tiles two">${tiles}
      <div class="tile"><b>${needed === null ? DASH : e0(needed)}</b><span>Media necessaria<br>${remaining ?? DASH} gare restanti</span></div>
      <div class="tile"><b>${e0(proj)}</b><span>Proiezione ${goal.homeGames ?? DASH} gare<br>${delta(goal.goal !== null ? growth(proj, goal.goal) : null)} vs obiettivo</span></div>
    </div>
    <p class="muted">${goal.played ? `Gare giocate: ${games}.` : 'Nessuna gara giocata finora.'}</p>${qualifyNote(goal)}</section>`;
}

export interface PositionPoint { season: string; games: number; expected: number }

/** Vertical columns per season (current season red), with the change against the previous season. */
export function columnChart<P extends PositionPoint>(positions: P[], season: string, previous: string | null, title: string, unit: string,
  value: (s: P) => number | null, fmt: (v: number | null) => string, sub?: (s: P) => string, deltaOf?: (s: P) => number | null) {
  const max = Math.max(1, ...positions.map(s => (s.games ? value(s) : null) ?? 0)) * 1.14;
  const shades = ['#e0e0e0', '#c4c4c4', '#9e9e9e'];
  const prev = positions.find(s => s.season === previous);
  const cur = positions.find(s => s.season === season)!;
  const d = deltaOf ?? value;
  const change = prev && prev.games && cur.games ? growth(d(cur), d(prev)) : null;
  const cols = positions.map((s, i) => {
    const v = s.games ? value(s) : null;
    const isCur = s.season === season;
    const bg = isCur ? 'var(--red)' : shades[Math.max(0, shades.length - (positions.length - 1) + i)];
    return `<div class="col"><div class="plot"><span class="val ${isCur ? 'b' : ''}" style="bottom:${(v ?? 0) / max * 100}%">${fmt(v)}</span>
      <div class="cbar" style="height:${(v ?? 0) / max * 100}%;background:${bg}"></div></div>
      <div class="cl ${isCur ? 'b' : ''}">${seasonLabel(s.season)}</div><div class="cs">${s.games && s.games < s.expected ? `${s.games}/${s.expected} gare · ` : ''}${s.games && sub ? sub(s) : s.games ? '' : 'nessuna gara'}</div></div>`;
  }).join('');
  return `<div class="chart"><h4><span>${title}</span><small>${unit}</small></h4><div class="cols">${cols}</div>
    <div class="cd">Δ vs ${seasonLabel(previous ?? '')} ${delta(change)}</div></div>`;
}

export const REPORT_CSS = `
  @page { size: A4 portrait; margin: 0; }
  :root { --red: #e30613; }
  * { box-sizing: border-box; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  body { margin: 0; font-family: Inter, 'Helvetica Neue', Arial, sans-serif; color: #141414; font-size: 9px; }
  .page { width: 210mm; height: 296.5mm; padding: 11mm 11mm 15mm; display: flex; flex-direction: column; gap: 3.2mm; position: relative; break-after: page; overflow: hidden; }
  .page:last-of-type { break-after: auto; }
  @media print { html, body { width: 210mm; } .page { page-break-inside: avoid; break-inside: avoid; } }
  .hd { display: flex; align-items: center; gap: 10px; }
  .hd img { width: 38px; height: 46px; object-fit: contain; }
  .hd h1 { margin: 0; font-size: 22px; letter-spacing: -0.3px; }
  .hd p { margin: 2px 0 0; font-size: 10px; color: #333; }
  .cards { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
  .card { border: 1px solid #dcdcdc; border-top: 3px solid var(--red); padding: 7px 10px 8px; }
  .lab { font-size: 7.5px; letter-spacing: .12em; text-transform: uppercase; color: #333; }
  .big { font-size: 24px; font-weight: 800; margin: 3px 0 4px; letter-spacing: -0.4px; }
  .cmp { font-size: 8.5px; } .note { font-size: 8px; color: #555; margin-top: 2px; }
  .d { font-weight: 700; } .d.up { color: #1d8a3c; } .d.down { color: #d0021b; }
  .row2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; }
  .row3 { display: grid; grid-template-columns: 1.45fr 1fr; gap: 4mm; flex: 1; min-height: 0; }
  .stack { display: flex; flex-direction: column; gap: 3mm; }
  h3 { display: flex; justify-content: space-between; align-items: baseline; gap: 6px; margin: 0 0 5px; padding-bottom: 3px; border-bottom: 1.5px solid #141414;
    font-size: 8.5px; text-transform: uppercase; letter-spacing: .06em; }
  h3 small { font-weight: 400; text-transform: none; letter-spacing: 0; color: #444; font-size: 8px; text-align: right; }
  .box.euro { border: 1px solid #dcdcdc; padding: 7px 9px; }
  .legend { display: flex; justify-content: space-between; font-size: 8.5px; margin: 4px 0 3px; }
  .sq { display: inline-block; width: 8px; height: 8px; margin-right: 4px; vertical-align: -1px; } .sq.red { background: var(--red); } .sq.grey { background: #e0e0e0; }
  .bar { position: relative; height: 9px; background: #e6e6e6; } .bar .fill { height: 100%; background: var(--red); }
  .bar .pace { position: absolute; top: -3px; bottom: -3px; border-left: 1.5px dashed #141414; }
  .barnote { display: flex; justify-content: space-between; color: #555; font-size: 8px; margin: 4px 0 5px; }
  .tiles { display: grid; gap: 2.4mm; } .tiles.three { grid-template-columns: repeat(3, 1fr); } .tiles.two { grid-template-columns: 1fr 1fr; } .tiles.four { grid-template-columns: repeat(4, 1fr); margin-top: 3mm; }
  .tile { border: 1px solid #dcdcdc; padding: 6px 8px; } .tile b { display: block; font-size: 16px; font-weight: 800; margin-bottom: 2px; } .tile span { font-size: 7.8px; color: #444; line-height: 1.3; }
  .muted { color: #666; font-size: 7.8px; margin: 4px 0 0; line-height: 1.35; }
  table.t { width: 100%; border-collapse: collapse; font-size: 8.3px; }
  .t th { font-weight: 400; color: #666; text-transform: uppercase; font-size: 7px; letter-spacing: .08em; text-align: right; padding: 2px 4px 4px; border-bottom: 1px solid #ddd; }
  .t th:first-child, .t td:first-child { text-align: left; }
  .t td { text-align: right; padding: 3.2px 4px; border-bottom: 1px solid #eee; white-space: nowrap; }
  .t td.pv { color: #777; } .t td.cv { font-weight: 700; } .t tr.b td { font-weight: 700; }
  .t tr.grp td { font-weight: 700; border-bottom: none; padding-top: 6px; }
  .t td small { color: #777; font-weight: 400; }
  .rb { margin-top: 2px; } .rb i { display: block; height: 2.5px; margin-top: 1px; } .rb i.g { background: #cfcfcf; } .rb i.r { background: var(--red); }
  .leg { display: flex; justify-content: flex-end; gap: 10px; font-size: 7.5px; color: #444; margin-top: 4px; }
  .leg i { display: inline-block; width: 8px; height: 8px; margin-right: 3px; vertical-align: -1px; }
  .charts { display: grid; grid-template-columns: repeat(3, 1fr); gap: 3mm; }
  .chart h4 { display: flex; justify-content: space-between; margin: 0 0 4px; font-size: 8px; text-transform: uppercase; letter-spacing: .05em; }
  .chart h4 small { font-weight: 400; text-transform: none; color: #555; }
  .cols { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 3px; }
  .col { text-align: center; } .plot { position: relative; height: 30mm; border-bottom: 1px solid #141414; }
  .cbar { position: absolute; bottom: 0; left: 6%; right: 6%; }
  .val { position: absolute; left: 0; right: 0; transform: translateY(-2px); font-size: 7.3px; white-space: nowrap; }
  .val.b { font-weight: 800; }
  .cl { font-size: 8px; margin-top: 3px; } .cl.b { font-weight: 800; } .cs { font-size: 6.6px; color: #666; min-height: 8px; }
  .cd { text-align: center; font-size: 8.3px; margin-top: 4px; }
  .fix { display: flex; height: 13mm; margin-top: 4px; } .fix div { padding: 5px 6px; overflow: hidden; white-space: nowrap; }
  .fix b { display: block; font-size: 14px; } .fix small { font-size: 7px; opacity: .85; }
  .fixleg { justify-content: flex-start; flex-wrap: wrap; }
  .gd td, .gd th { padding-left: 3px; padding-right: 3px; }
  .p2 { gap: 4.5mm; } .p2 .t td { padding: 5.5px 4px; } .p2 .fix { height: 17mm; } .p2 .tile b { font-size: 19px; }
  .fine { font-size: 7px; color: #777; margin: 0; }
  footer { position: absolute; left: 11mm; right: 11mm; bottom: 6mm; border-top: 1px solid #e3e3e3; padding-top: 3px; font-size: 7.5px; color: #888; }
  @media screen { body { background: #eee; } .page { background: #fff; margin: 12px auto; box-shadow: 0 1px 6px rgba(0,0,0,.15); } }
`;

export function reportDocument(title: string, pages: string) {
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(title)}</title><style>${REPORT_CSS}</style></head><body>${pages}</body></html>`;
}

/** Opens the report in a pop-up and starts printing once the crest has loaded (user picks "Save as PDF"). */
/** Opens the print window. Pass a window opened at the click when the report takes time to build (pop-up blockers). */
export function printReportHtml(html: string, opened?: Window | null): boolean {
  const popup = opened ?? window.open('', '_blank');
  if (!popup) return false;
  popup.document.write(html);
  popup.document.close();
  popup.setTimeout(() => {
    const ready = Promise.all(Array.from(popup.document.images).map(img => img.decode().catch(() => undefined)));
    Promise.race([ready, new Promise(resolve => popup.setTimeout(resolve, 4000))]).then(() => { popup.focus(); popup.print(); });
  }, 80);
  return true;
}
