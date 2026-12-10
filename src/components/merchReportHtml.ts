import type { MerchFamily } from '../types/merchandising';
import { EXCEPTIONAL_MULTIPLE, growth, type MerchPeriod, type MerchReport } from '../utils/merchBoardReport';
import { monthLabelIt, shortDay } from '../utils/ticketingBoardReport';
import { card, DASH, delta, e0, e2, esc, footer, header, it, n0, p1, pp, printReportHtml, reportDocument, rowBars, signed } from './boardReportKit';

/** Two A4 pages for the Merchandising board report, same layout family as Ticketing and GameDay. */

const FAMILY_IT: Record<MerchFamily, string> = {
  'Game Jerseys': 'Maglie da gara', Apparel: 'Abbigliamento', Accessories: 'Accessori', Bundles: 'Pacchetti',
  'Experiences & Services': 'Esperienze e servizi', Unclassified: 'Non classificato',
};
const ELSEWHERE_IT: Record<string, string> = {
  venue_ops: 'Feste di compleanno → Venue Ops', ebp: 'Coaches Club → EBP', gameday_experience: 'Esperienze in gara → GameDay',
  gameday_hospitality: 'Lounge e hospitality → GameDay', gift_card: 'Gift card → ricavo solo all’utilizzo', ticket_glitch: 'Biglietti venduti per errore → da rimborsare',
};
const MONTH_SHORT = ['gen', 'feb', 'mar', 'apr', 'mag', 'giu', 'lug', 'ago', 'set', 'ott', 'nov', 'dic'];
const monthShort = (ym: string) => MONTH_SHORT[Number(ym.slice(5, 7)) - 1];
const eK1 = (v: number | null) => (v === null ? DASH : v >= 10000 ? `€${it(v / 1000, 1)}K` : e0(v));

const EXTRA_CSS = `<style>
  .mchart { display: grid; grid-template-columns: repeat(12, 1fr); gap: 4px; align-items: end; }
  .mcol { text-align: center; } .mplot { position: relative; height: 34mm; border-bottom: 1px solid #141414; display: flex; align-items: flex-end; justify-content: center; gap: 2px; }
  .mplot i { display: block; width: 38%; } .mplot i.g { background: #c9c9c9; } .mplot i.r { background: var(--red); }
  .mplot .goal { position: absolute; left: 4%; right: 4%; border-top: 1.5px dashed #141414; }
  .mplot .v { position: absolute; left: -6px; right: -6px; font-size: 6.6px; white-space: nowrap; }
  .mcol .cl { font-size: 7.5px; } .mcol.sel .cl { font-weight: 800; color: var(--red); }
  .kv { display: grid; grid-template-columns: 1fr 1fr; gap: 2.4mm; } .tiles.five { grid-template-columns: repeat(5, 1fr); }
  .note-amber { background: #fff7e6; border: 1px solid #f3d08a; color: #7a5200; padding: 5px 8px; font-size: 8px; }
</style>`;

function goalPanel(r: MerchReport) {
  const b = r.books;
  const closed = b.closedThrough ? monthLabelIt(b.closedThrough.slice(0, 7)) : null;
  if (b.goal === null || b.goalToDate === null || b.earnedToDate === null) {
    return `<section class="box"><h3><span>Obiettivo Merchandising</span><small>obiettivo non disponibile</small></h3>
      <p class="muted">I libri contabili non sono leggibili: nessun obiettivo mostrato, nessun valore inventato.</p></section>`;
  }
  const share = Math.min(1, b.earnedToDate / b.goal);
  const pace = Math.min(1, b.goalToDate / b.goal);
  const monthBlock = b.month ? `<div class="tile"><b>${b.month.closed ? e0(b.month.earned) : DASH}</b><span>${esc(monthLabelIt((r.scope as { month: string }).month))} nei libri<br>${b.month.closed
    ? `obiettivo ${e0(b.month.goal)} · ${delta(growth(b.month.earned, b.month.goal))}` : `mese non ancora chiuso · obiettivo ${e0(b.month.goal)}`}</span></div>` : '';
  return `<section class="box"><h3><span>Obiettivo Merchandising</span><small>${e0(b.goal)} stagione · libri contabili fino a ${esc(closed ?? DASH)}</small></h3>
    <div class="legend"><span><i class="sq red"></i><b>Incassato ${e0(b.earnedToDate)}</b></span><span><i class="sq grey"></i><b>Da incassare ${e0(Math.max(0, b.goal - b.earnedToDate))}</b></span></div>
    <div class="bar"><div class="fill" style="width:${share * 100}%"></div><div class="pace" style="left:${pace * 100}%"></div></div>
    <div class="barnote"><span>${p1(b.earnedToDate / b.goal)} dell’obiettivo annuo</span><span>Atteso a fine ${esc(closed ?? '')}: ${e0(b.goalToDate)} ┆</span></div>
    <div class="tiles three">
      <div class="tile"><b>${signed(b.pace)}</b><span>Passo vs obiettivo<br>dei mesi chiusi</span></div>
      <div class="tile"><b>${e0(b.projection)}</b><span>Proiezione a fine stagione<br>al passo attuale</span></div>
      ${monthBlock || `<div class="tile"><b>${e0(b.arenaToDate)}</b><span>Venduto in arena<br>contato in GameDay</span></div>`}
    </div>
    <p class="muted">L’obiettivo misura le vendite fuori dalle gare (online, cassa, spedizioni). Il merchandising venduto in arena nei giorni gara conta nell’obiettivo GameDay.</p></section>`;
}

function channels(r: MerchReport) {
  const c = r.current;
  const total = c.channels.reduce((s, x) => s + x.net, 0);
  const max = Math.max(0, ...c.channels.map(x => x.net));
  return `<section class="box"><h3><span>Canali di vendita</span><small>prodotti, IVA esclusa · ${r.season}</small></h3>
    <table class="t"><thead><tr><th>Canale</th><th>Ordini</th><th>Scontrino</th><th>Vendite</th><th>Quota</th></tr></thead><tbody>
    ${c.channels.map(x => `<tr><td>${esc(x.label)}${rowBars(null, x.net, max)}</td><td>${n0(x.orders)}</td><td>${e2(x.orders ? x.net / x.orders : null)}</td><td class="cv">${e0(x.net)}</td><td>${p1(total ? x.net / total : null)}</td></tr>`).join('')}
    <tr class="b"><td>Totale prodotti</td><td>${n0(c.orders)}</td><td>${e2(c.avgOrder)}</td><td>${e0(c.productsNet)}</td><td>100%</td></tr>
    <tr><td>Spedizioni addebitate</td><td></td><td></td><td>${e0(c.shipping)}</td><td></td></tr>
    </tbody></table>
    <p class="muted">${r.previous.arenaSource === 'gameday-table' ? `Nel ${r.previousSeason} (Shopify) le casse non erano distinguibili: l’arena di quell’anno è il merchandising registrato nella tabella GameDay.` : ''}</p></section>`;
}

function monthChart(r: MerchReport) {
  const sel = r.scope.kind === 'month' ? r.scope.month : null;
  const max = Math.max(1, ...r.months.flatMap(m => [m.current ?? 0, m.previous, m.goal ?? 0])) * 1.12;
  const h = (v: number) => `${v / max * 100}%`;
  return `<section class="box"><h3><span>Vendite mese per mese</span><small>fuori dall’arena (prodotti + spedizioni), IVA esclusa, senza ordini straordinari · grigio ${r.previousSeason}, rosso ${r.season} · tratteggio = obiettivo mensile (libri)</small></h3>
    <div class="mchart">${r.months.map(m => `<div class="mcol ${m.month === sel ? 'sel' : ''}"><div class="mplot">
      <i class="g" style="height:${h(m.previous)}"></i><i class="r" style="height:${h(m.current ?? 0)}"></i>
      ${m.goal !== null ? `<div class="goal" style="bottom:${h(m.goal)}"></div>` : ''}
      <span class="v" style="bottom:calc(${h(Math.max(m.current ?? 0, m.previous, m.goal ?? 0))} + 2px)">${m.current !== null ? `<b>${eK1(m.current)}</b>` : ''}</span></div>
      <div class="cl">${monthShort(m.month)}</div><div class="cs">${eK1(m.previous)}</div></div>`).join('')}</div></section>`;
}

function families(r: MerchReport) {
  const c = r.current.families; const p = r.previous.families;
  const keys = (Object.keys(c) as MerchFamily[]).filter(k => c[k] > 0.5 || p[k] > 0.5).sort((a, b) => c[b] - c[a]);
  const total = keys.reduce((s, k) => s + c[k], 0);
  const max = Math.max(0, ...keys.flatMap(k => [c[k], p[k]]));
  return `<section class="box"><h3><span>Famiglie di prodotto</span><small>IVA esclusa · stesse date</small></h3>
    <table class="t"><thead><tr><th>Famiglia</th><th>${r.previousSeason}</th><th>${r.season}</th><th>Δ</th><th>Quota</th></tr></thead><tbody>
    ${keys.map(k => `<tr><td>${FAMILY_IT[k]}${rowBars(p[k], c[k], max)}</td><td class="pv">${e0(p[k])}</td><td class="cv">${e0(c[k])}</td><td>${delta(growth(c[k], p[k]))}</td><td>${p1(total ? c[k] / total : null)}</td></tr>`).join('')}
    </tbody></table><div class="leg"><span><i style="background:#cfcfcf"></i>${r.previousSeason}</span><span><i style="background:var(--red)"></i>${r.season}</span></div></section>`;
}

function customers(r: MerchReport) {
  const c = r.current; const p = r.previous;
  const tile = (v: string, label: string, d: string) => `<div class="tile"><b>${v}</b><span>${label}<br>${d}</span></div>`;
  return `<section class="box euro"><h3><span>Clienti</span><small>riconosciuti dall’email · nessun dato personale nel report</small></h3>
    <div class="kv">
      ${tile(n0(c.customers), 'Clienti con acquisti', `${delta(growth(c.customers, p.customers))} vs ${n0(p.customers)}`)}
      ${tile(p1(c.customers ? c.newCustomers / c.customers : null), 'Nuovi clienti', `${n0(c.newCustomers)} al primo acquisto`)}
      ${tile(p1(c.customers ? c.repeatCustomers / c.customers : null), 'Hanno comprato più volte', `${n0(c.repeatCustomers)} clienti · ${p.customers ? `${delta(pp(c.repeatCustomers / c.customers, p.repeatCustomers / p.customers), 'pp')} vs ${r.previousSeason}` : ''}`)}
      ${tile(p1(c.top10Share), 'Peso dei primi 10 clienti', 'sulle vendite con email')}
    </div>
    <p class="muted">${n0(c.anonymousOrders)} ordini senza email (soprattutto casse in arena) non sono attribuibili a un cliente.</p></section>`;
}

/** Like-for-like change once exceptional orders (team-kit supplies) are set aside in both periods. */
function exceptionalNote(r: MerchReport) {
  const c = r.current.exceptional; const p = r.previous.exceptional;
  if (!c.orders && !p.orders) return '';
  const part = (x: typeof c, s: string) => x.orders ? `${x.orders} ${x.orders === 1 ? 'ordine straordinario' : 'ordini straordinari'} nel ${s} (${e0(x.net)}, ${x.days.map(shortDay).join(', ')})` : '';
  const g = growth(r.current.storeNet - c.net, r.previous.storeNet - p.net);
  return `<p class="note-amber">${[part(p, r.previousSeason), part(c, r.season)].filter(Boolean).join(' e ')}: forniture di blocco oltre ${EXCEPTIONAL_MULTIPLE} volte lo scontrino mediano. Senza di essi le vendite negozio vanno ${signed(g)} (${e0(r.current.storeNet - c.net)} vs ${e0(r.previous.storeNet - p.net)}).</p>`;
}

function page1(r: MerchReport) {
  const c = r.current; const p = r.previous;
  const vs = (v: string) => `${v} nel ${r.previousSeason}`;
  return `<article class="page">${header(r.title, r.subtitle)}
    ${r.mappingAvailable ? '' : '<p class="note-amber">Classificazione prodotti non disponibile: le cifre includono ogni prodotto venduto su XShop, anche quelli che contano in altri ricavi.</p>'}
    <div class="cards">
      ${card('VENDITE NEGOZIO', e0(c.storeNet), growth(c.storeNet, p.storeNet), vs(e0(p.storeNet)), 'Prodotti + spedizioni, IVA esclusa, al netto dei resi')}
      ${card('DI CUI FUORI DALL’ARENA', e0(c.outsideArena), growth(c.outsideArena, p.outsideArena), vs(e0(p.outsideArena)), `Quello che misura l’obiettivo · arena ${e0(c.arena)} → GameDay`)}
      ${card('SCONTRINO MEDIO', e2(c.avgOrder), growth(c.avgOrder, p.avgOrder), vs(e2(p.avgOrder)), `${n0(c.orders)} ordini (${signed(growth(c.orders, p.orders))}) · ${n0(c.units)} pezzi`)}
    </div>
    ${exceptionalNote(r)}
    <div class="row2">${goalPanel(r)}${channels(r)}</div>
    ${monthChart(r)}
    <div class="row2">${families(r)}${customers(r)}</div>
    <p class="fine">Solo prodotti classificati come merchandising nella mappatura prodotti (applicata a entrambe le stagioni). Obiettivo e incassato dai libri contabili, mesi chiusi; le cifre XShop includono il mese in corso.</p>
    ${footer('Merchandising', r.generatedOn)}</article>`;
}

function topProducts(r: MerchReport) {
  if (!r.topProducts.length) return '';
  return `<section class="box"><h3><span>I 10 prodotti più venduti</span><small>IVA esclusa · ${esc(r.subtitle.split(' · ')[1] ?? '')}</small></h3>
    <table class="t"><thead><tr><th>Prodotto</th><th>Famiglia</th><th>Pezzi</th><th>Prezzo medio</th><th>Vendite</th><th>Quota</th></tr></thead><tbody>
    ${r.topProducts.map((x, i) => `<tr><td>${i + 1}. ${esc(x.title.length > 52 ? `${x.title.slice(0, 50)}…` : x.title)}</td><td>${FAMILY_IT[x.family]}</td><td>${n0(x.units)}</td><td>${e2(x.units ? x.net / x.units : null)}</td><td class="cv">${e0(x.net)}</td><td>${p1(x.share)}</td></tr>`).join('')}
    </tbody></table></section>`;
}

function gamesTable(r: MerchReport) {
  if (!r.games.length) return `<section class="box"><h3><span>Arena nei giorni gara</span></h3><p class="muted">Nessuna gara casalinga nel periodo.</p></section>`;
  const played = r.games.filter(g => g.orders > 0 && !g.preSeason);
  const avg = played.length ? played.reduce((s, g) => s + g.revenue, 0) / played.length : null;
  return `<section class="box"><h3><span>Arena nei giorni gara</span><small>cassa XShop · IVA esclusa · conta in GameDay</small></h3>
    <table class="t"><thead><tr><th>Gara</th><th>Ordini</th><th>Pezzi</th><th>Scontrino</th><th>Vendite</th><th>Prodotto più venduto</th></tr></thead><tbody>
    ${r.games.map(g => `<tr><td>${shortDay(g.day)} · ${esc(g.opponent)} <small>${esc(g.league)}</small></td><td>${n0(g.orders)}</td><td>${n0(g.units)}</td><td>${e2(g.avgOrder)}</td><td class="cv">${e0(g.revenue)}</td><td>${esc((g.top ?? DASH).slice(0, 34))}</td></tr>`).join('')}
    <tr class="b"><td>Media per gara${r.games.some(g => g.preSeason) ? ' <small>senza pre-season</small>' : ''}</td><td colspan="3"></td><td>${e0(avg)}</td><td>${r.previousGamesAvg !== null ? `${delta(growth(avg, r.previousGamesAvg))} vs ${e0(r.previousGamesAvg)} nel ${r.previousSeason}` : ''}</td></tr>
    </tbody></table></section>`;
}

function booksTable(r: MerchReport) {
  const rows = r.months.filter(m => m.current !== null);
  if (!rows.some(m => m.goal !== null)) return '';
  const tot = (fn: (m: MerchReport['months'][number]) => number | null) => rows.filter(m => m.closed).reduce((s, m) => s + (fn(m) ?? 0), 0);
  return `<section class="box"><h3><span>Mese per mese contro l’obiettivo</span><small>libri contabili, solo mesi chiusi · Merchandising fuori arena</small></h3>
    <table class="t"><thead><tr><th>Mese</th><th>Obiettivo</th><th>Incassato (libri)</th><th>Δ</th><th>XShop fuori arena</th></tr></thead><tbody>
    ${rows.map(m => `<tr><td>${esc(monthLabelIt(m.month))}</td><td class="pv">${e0(m.goal)}</td><td class="cv">${m.closed ? e0(m.books) : 'non chiuso'}</td><td>${m.closed ? delta(growth(m.books, m.goal)) : ''}</td><td>${e0(m.current)}</td></tr>`).join('')}
    <tr class="b"><td>Mesi chiusi</td><td>${e0(tot(m => m.goal))}</td><td>${e0(tot(m => m.books))}</td><td>${delta(growth(tot(m => m.books), tot(m => m.goal)))}</td><td></td></tr>
    </tbody></table></section>`;
}

function otherTiles(r: MerchReport) {
  const g = r.current.giveaways;
  const elsewhere = r.countedElsewhere.reduce((s, x) => s + x.net, 0);
  return `<div class="row2">
    <section class="box euro"><h3><span>Omaggi</span><small>ordini a zero, valore a prezzo di listino</small></h3>
      <div class="kv"><div class="tile"><b>${n0(g.units)}</b><span>Pezzi regalati<br>${n0(g.orders)} ordini</span></div><div class="tile"><b>${e0(g.listValue)}</b><span>Valore a listino<br>IVA inclusa</span></div></div></section>
    <section class="box euro"><h3><span>Venduto su XShop, conta altrove</span><small>${e0(elsewhere)} · IVA esclusa</small></h3>
      ${r.countedElsewhere.length ? `<table class="t"><tbody>${r.countedElsewhere.map(x => `<tr><td>${esc(ELSEWHERE_IT[x.treatment] ?? x.treatment)}</td><td>${e0(x.net)}</td></tr>`).join('')}</tbody></table>` : '<p class="muted">Nulla nel periodo.</p>'}</section>
  </div>`;
}

function page2(r: MerchReport) {
  return `<article class="page p2">${header('Prodotti, arena e obiettivo', r.subtitle)}
    ${topProducts(r)}
    ${gamesTable(r)}
    ${booksTable(r)}
    ${otherTiles(r)}
    <p class="fine">Vendite al netto di IVA e resi. Arena = ordini di cassa XShop nel giorno di una gara casalinga. Clienti riconosciuti dall’email; ordini senza email non attribuiti. I libri possono differire da XShop di pochi euro (arrotondamenti) o finché la contabilità non è aggiornata.</p>
    ${footer('Merchandising', r.generatedOn)}</article>`;
}

/** The two report pages (with their extra styles) without the document wrapper (monthly board report). */
export function merchReportPages(r: MerchReport) {
  return `${EXTRA_CSS}${page1(r)}${page2(r)}`;
}

export function merchReportHtml(r: MerchReport) {
  return reportDocument(r.fileName, merchReportPages(r));
}

export function printMerchReport(r: MerchReport, opened?: Window | null): boolean {
  return printReportHtml(merchReportHtml(r), opened);
}

export type { MerchPeriod };
