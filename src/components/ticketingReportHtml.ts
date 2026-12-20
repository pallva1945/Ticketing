import type { Aggregate, TicketingReport } from '../utils/ticketingBoardReport';
import { growth, seasonLabel, shortDay } from '../utils/ticketingBoardReport';
import { card, columnChart, DASH, delta, e0, e2, esc, footer, header, it, legend, mainGoalPanel, n0, p1, pp, printReportHtml, reportDocument, rowBars, sideGoalPanel } from './boardReportKit';

import { heatPage, loadHeatMap, type HeatMap } from './ticketingHeatMap';

/** First two A4 pages in the layout of the ticket office's board report, printed from a pop-up ("Save as PDF"). */

function composition(r: TicketingReport) {
  const c = r.current; const p = r.previousAvg;
  const max = Math.max(c.attendance ?? 0, p?.attendance ?? 0);
  const row = (label: string, pv: number | null, cv: number | null, d: string, bars = true, bold = false) =>
    `<tr class="${bold ? 'b' : ''}"><td>${label}${bars ? rowBars(pv, cv, max) : ''}</td><td class="pv">${typeof pv === 'number' ? n0(pv) : DASH}</td><td class="cv">${n0(cv)}</td><td>${d}</td></tr>`;
  return `<section class="box"><h3><span>Composizione pubblico ${esc(r.primaryLeague)}</span><small>media per gara · ${seasonLabel(r.previous ?? '')} vs ${seasonLabel(r.season)}</small></h3>
    <table class="t"><thead><tr><th>Voce</th><th>${seasonLabel(r.previous ?? '')}</th><th>${seasonLabel(r.season)}</th><th>Δ</th></tr></thead><tbody>
    ${row('Biglietti paganti', p?.paid ?? null, c.paid, delta(growth(c.paid, p?.paid ?? null)))}
    ${row('Omaggi', p?.comps ?? null, c.comps, delta(growth(c.comps, p?.comps ?? null)))}
    <tr><td>Omaggi in % sul totale</td><td class="pv">${p1(p?.compsShare)}</td><td class="cv">${p1(c.compsShare)}</td><td>${delta(pp(c.compsShare, p?.compsShare ?? null), 'pp')}</td></tr>
    ${row('Avg attendance', p?.attendance ?? null, c.attendance, delta(growth(c.attendance, p?.attendance ?? null)), true, true)}
    </tbody></table>${legend([r.previous ?? '', r.season])}</section>`;
}

const chart = (r: TicketingReport, title: string, unit: string, value: (s: Pos) => number | null, fmt: (v: number | null) => string,
  sub?: (s: Pos) => string, deltaOf?: (s: Pos) => number | null) => columnChart(r.positions, r.season, r.previous, title, unit, value, fmt, sub, deltaOf);
type Pos = TicketingReport['positions'][number];

function opponentTable(r: TicketingReport) {
  if (!r.opponents.length) {
    return `<section class="box"><h3><span>Stessi avversari</span></h3><p class="muted">Nessun avversario del periodo affrontato nel ${seasonLabel(r.previous ?? '')}.</p></section>`;
  }
  const block = (title: string, key: 'revenue' | 'attendance' | 'price', fmt: (v: number | null) => string) => {
    const rows = r.opponents.map(o => {
      const cur = o.bySeason[r.season]?.[key] ?? null; const prev = r.previous ? o.bySeason[r.previous]?.[key] ?? null : null;
      return `<tr><td>${esc(o.opponent)}</td>${r.seasons.map(s => `<td class="${s === r.season ? 'cv' : 'pv'}">${fmt(o.bySeason[s]?.[key] ?? null)}</td>`).join('')}<td>${delta(growth(cur, prev))}</td></tr>`;
    }).join('');
    const mean = (s: string) => {
      const vals = r.opponents.map(o => o.bySeason[s]?.[key] ?? null);
      return vals.every(v => v !== null) ? (vals as number[]).reduce((a, b) => a + b, 0) / vals.length : null;
    };
    const media = r.opponents.length > 1
      ? `<tr class="b"><td>Media</td>${r.seasons.map(s => `<td class="${s === r.season ? 'cv' : 'pv'}">${fmt(mean(s))}</td>`).join('')}<td>${delta(growth(mean(r.season), r.previous ? mean(r.previous) : null))}</td></tr>` : '';
    return `<tr class="grp"><td colspan="${r.seasons.length + 2}">${title}</td></tr>${rows}${media}`;
  };
  const scopeName = r.scope.kind === 'ytd' ? 'YTD by opponent' : r.opponents.length === 1 ? 'Stesso avversario' : 'Stessi avversari';
  return `<section class="box"><h3><span>${scopeName} · ultime ${r.seasons.length} stagioni</span><small>${r.opponentsWithoutHistory.length ? `${esc(r.opponentsWithoutHistory.join(', '))} ${r.opponentsWithoutHistory.length === 1 ? 'esclusa' : 'escluse'} (nessuna gara ${seasonLabel(r.previous ?? '')})` : ''}</small></h3>
    <table class="t opp"><thead><tr><th>Avversario</th>${r.seasons.map(s => `<th>${seasonLabel(s)}</th>`).join('')}<th>Δ vs ${seasonLabel(r.previous ?? '')}</th></tr></thead><tbody>
    ${block('Incasso', 'revenue', e0)}${block('Attendance', 'attendance', n0)}${block('Prezzo medio biglietto', 'price', e2)}</tbody></table></section>`;
}

function baseNote(r: TicketingReport) {
  if (!r.previousAvg) return `Nessuna gara ${esc(r.primaryLeague)} nel ${seasonLabel(r.previous ?? '')}`;
  return `Media ${seasonLabel(r.previous!)} su ${r.previousCount} gare${r.previousExcluded.length ? `, ${esc(r.previousExcluded.join(', '))} ${r.previousExcluded.length === 1 ? 'esclusa' : 'escluse'}` : ''}`;
}

function page1(r: TicketingReport) {
  const c = r.current; const p = r.previousAvg; const pp_ = r.previousPositions;
  const prev = seasonLabel(r.previous ?? '');
  const single = r.scope.kind === 'game';
  const label = (what: string) => `${single ? what : `${what} medio`} ${r.primaryLeague} ${seasonLabel(r.season)}`;
  const lba = r.goals.find(g => g.league === r.primaryLeague) ?? r.goals[0];
  const europe = r.goals.filter(g => g !== lba);
  const sub = (s: TicketingReport['positions'][number], f: (v: number | null) => string, v: number | null) => s.games > 1 ? `media ${f(v)}` : '';
  return `<article class="page">${header(r.title, r.subtitle)}
    <div class="cards">
      ${card(label('Incasso').toUpperCase(), e0(c.revenue), p ? growth(c.revenue, p.revenue) : null, p ? `${e0(p.revenue)} nel ${prev}` : '', baseNote(r))}
      ${card(`${single ? 'ATTENDANCE' : 'AVG ATTENDANCE'} ${r.primaryLeague}`, n0(c.attendance), p ? growth(c.attendance, p.attendance) : null, p ? `${n0(p.attendance)} nel ${prev}` : '', baseNote(r))}
      ${card('PREZZO MEDIO BIGLIETTO', e2(c.price), pp_ ? growth(c.price, pp_.price) : null, pp_ ? `${e2(pp_.price)} nel ${prev}` : `nessuna gara ${prev} a confronto`,
        pp_ ? `Stesse posizioni in calendario (${esc(r.positionsLabel.replace(/ di ogni stagione$/, ''))})` : '')}
    </div>
    <div class="row2">${lba ? mainGoalPanel(lba, r.previous, r.seasonToDateTotal, `Incasso totale YTD<br>${esc(r.seasonToDateLeagues.join(' + '))}`) : ''}${composition(r)}</div>
    <section class="wk"><h3><span>${r.scope.kind === 'ytd' ? 'YTD by week' : 'Stessa posizione in calendario'}</span><small>· ${esc(r.positionsLabel)}</small></h3>
      <div class="charts">
        ${chart(r, r.scope.kind === 'game' ? 'Incasso' : 'Incasso totale', `€ · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`, s => s.revenue, e0, s => sub(s, e0, s.avgRevenue), s => s.avgRevenue)}
        ${chart(r, r.scope.kind === 'game' ? 'Attendance' : 'Attendance totale', `spettatori · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`, s => s.attendance, n0, s => sub(s, n0, s.avgAttendance), s => s.avgAttendance)}
        ${chart(r, 'Prezzo medio biglietto', '€ / pagante', s => s.price, e2)}
      </div></section>
    <div class="row3">${opponentTable(r)}<div class="stack">${europe.map(g => sideGoalPanel(g, r.previous, `<div class="tile"><b>${n0(g.attendance)}</b><span>Attendance<br>${p1(g.capacityShare)} capienza</span></div>
        <div class="tile"><b>${e2(g.price)}</b><span>Prezzo medio<br>biglietto</span></div>`)).join('')}</div></div>
    <p class="fine">Obiettivi dai libri contabili: quota Ticketing (${it(51.064, 3)}%) delle fasi in corso. Proiezione = media per gara × gare della fase. Solo gare giocate.</p>
    ${footer('Ticketing', r.generatedOn)}</article>`;
}

function fixBar(a: Aggregate) {
  const cap = a.capacity ?? 0;
  const free = Math.max(0, cap - (a.attendance ?? 0));
  const segs = [
    { k: 'Abbonamenti', v: a.abb ?? 0, c: '#141414', t: '#fff' },
    { k: 'Corporate fix', v: a.corpFix ?? 0, c: '#3d3d3d', t: '#fff' },
    { k: 'Protocol', v: a.prot ?? 0, c: '#6b6b6b', t: '#fff' },
    { k: 'Corporate a gara', v: a.corpGame ?? 0, c: '#8f8f8f', t: '#fff' },
    { k: 'Gameday', v: a.gameday ?? 0, c: 'var(--red)', t: '#fff' },
    { k: 'Posti liberi', v: free, c: '#e3e3e3', t: '#222' },
  ];
  const total = segs.reduce((s, x) => s + x.v, 0) || 1;
  return `<div class="fix">${segs.map(s => `<div style="width:${s.v / total * 100}%;background:${s.c};color:${s.t}">${s.v / total > 0.06 ? `<b>${n0(s.v)}</b><small>${p1(s.v / cap)}</small>` : ''}</div>`).join('')}</div>
    <div class="leg fixleg">${segs.map(s => `<span><i style="background:${s.c}"></i>${s.k} ${n0(s.v)}</span>`).join('')}</div>`;
}

function page2(r: TicketingReport) {
  const c = r.current; const p = r.previousAvg;
  const prev = seasonLabel(r.previous ?? ''); const cur = seasonLabel(r.season);
  const fix = (c.abb ?? 0) + (c.corpFix ?? 0) + (c.prot ?? 0);
  const cap = c.capacity ?? 0; const att = c.attendance ?? 0;
  const gmax = Math.max(c.tix ?? 0, p?.tix ?? 0);
  const grow = (label: string, pv: number | null, cv: number | null, bold = false, bars = true) =>
    `<tr class="${bold ? 'b' : ''}"><td>${label}${bars ? rowBars(pv, cv, gmax) : ''}</td><td class="pv">${n0(pv)}</td><td class="cv">${n0(cv)}</td><td>${delta(growth(cv, pv))}</td></tr>`;
  const gShareP = p && p.gameday ? (p.gaFree ?? 0) / p.gameday : null;
  const gShareC = c.gameday ? (c.gaFree ?? 0) / c.gameday : null;
  const tTot = (a: Aggregate | null) => (a ? (a.fullTix ?? 0) + (a.discTix ?? 0) + (a.gaFree ?? 0) : null);
  const tRow = (label: string, f: (a: Aggregate) => number | null) => {
    const pv = p ? f(p) : null; const cv = f(c);
    const ps = pv !== null && tTot(p) ? pv / tTot(p)! : null; const cs = cv !== null && tTot(c) ? cv / tTot(c)! : null;
    return `<tr><td>${label}${rowBars(pv, cv, Math.max(c.fullTix ?? 0, c.discTix ?? 0, p?.fullTix ?? 0, p?.discTix ?? 0, c.gaFree ?? 0, p?.gaFree ?? 0))}</td><td class="pv">${n0(pv)}</td><td class="cv">${n0(cv)}</td><td class="pv">${p1(ps)}</td><td class="cv">${p1(cs)}</td><td>${delta(pp(cs, ps), 'pp')}</td></tr>`;
  };
  const prior = r.seasons.filter(s => s !== r.season);
  const gRows = r.gamedayRows.map(g => `<tr><td>${esc(g.label)} <small>${shortDay(g.day)}</small></td>${prior.map(s => `<td class="pv">${n0(g.prevBySeason[s])}</td>`).join('')}
    <td>${n0(g.prevAvg)}</td><td class="cv">${n0(g.current)}</td><td>${delta(growth(g.current, g.prevAvg))}</td><td>${e0(g.prevRevenueAvg)}</td><td class="cv">${e0(g.currentRevenue)}</td><td>${delta(growth(g.currentRevenue, g.prevRevenueAvg))}</td></tr>`).join('');
  const prevMean = (rec: Record<string, number | null>) => {
    const v = prior.map(s => rec[s]).filter((x): x is number => x !== null);
    return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
  };
  const seasonRow = `<tr class="b"><td>${r.scope.kind === 'ytd' ? 'Media stagione' : 'Media periodo / stagioni prec.'}</td>${prior.map(s => `<td class="pv">${n0(r.gamedaySeasonAvg[s])}</td>`).join('')}
    <td>${n0(prevMean(r.gamedaySeasonAvg))}</td><td class="cv">${n0(r.gamedaySeasonAvg[r.season])}</td><td>${delta(growth(r.gamedaySeasonAvg[r.season], prevMean(r.gamedaySeasonAvg)))}</td>
    <td>${e0(prevMean(r.gamedaySeasonRevenue))}</td><td class="cv">${e0(r.gamedaySeasonRevenue[r.season])}</td><td>${delta(growth(r.gamedaySeasonRevenue[r.season], prevMean(r.gamedaySeasonRevenue)))}</td></tr>`;
  const so = r.sameOpponents;
  const sameRow = so && r.gamedayRows.length > 1 ? `<tr class="b"><td>Stessi avversari <small>${so.games} gare prec.</small></td>${prior.map(() => '<td></td>').join('')}
    <td>${n0(so.prevAvg)}</td><td class="cv">${n0(so.currentAvg)}</td><td>${delta(growth(so.currentAvg, so.prevAvg))}</td><td>${e0(so.prevRevenue)}</td><td class="cv">${e0(so.currentRevenue)}</td><td>${delta(growth(so.currentRevenue, so.prevRevenue))}</td></tr>` : '';
  const scopeText = `media ${r.primaryLeague} ${cur} · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`;
  return `<article class="page p2">${header('Fix Capacity & Gameday', r.title === 'Ticketing Report' ? '' : r.subtitle)}
    <div class="cards">
      ${card('GAMEDAY A GARA', n0(c.gameday), p ? growth(c.gameday, p.gameday) : null, p ? `${n0(p.gameday)} nel ${prev}` : '', `di cui paganti ${n0(c.gamedayPaid)}${p ? ` (vs ${n0(p.gamedayPaid)})` : ''}`)}
      ${card('INCASSO GAMEDAY A GARA', e0(c.gamedayRevenue), p ? growth(c.gamedayRevenue, p.gamedayRevenue) : null, p ? `${e0(p.gamedayRevenue)} nel ${prev}` : '', 'Tix + Miniplan + Varese Basketball')}
      ${card('PREZZO MEDIO TIX', e2(c.tixPrice), p ? growth(c.tixPrice, p.tixPrice) : null, p ? `${e2(p.tixPrice)} nel ${prev}` : '', 'incasso Tix ÷ biglietti Tix')}
    </div>
    ${legend([r.previous ?? '', r.season])}
    <section class="box flat"><h3><span>Fix capacity · capienza ${n0(cap)}</span><small>${scopeText}</small></h3>${fixBar(c)}
      <div class="tiles four">
        <div class="tile"><b>${n0(fix)}</b><span>Fix capacity<br>${n0(c.abb)} abb. + ${n0(c.corpFix)} corp + ${n0(c.prot)} protocol</span></div>
        <div class="tile"><b>${p1(cap ? fix / cap : null)}</b><span>Capienza già venduta<br>prima di ogni gara</span></div>
        <div class="tile"><b>${p1(att ? fix / att : null)}</b><span>Quota fix sull’avg<br>attendance (${n0(att)})</span></div>
        <div class="tile"><b>${p1(cap ? att / cap : null)}</b><span>Riempimento medio<br>${n0(Math.max(0, cap - att))} posti liberi a gara</span></div>
      </div></section>
    <div class="row2">
      <section class="box"><h3><span>Composizione gameday</span><small>media per gara</small></h3>
        <table class="t"><thead><tr><th>Tipologia</th><th>${prev}</th><th>${cur}</th><th>Δ</th></tr></thead><tbody>
        ${grow('Tix', p?.tix ?? null, c.tix)}${grow('Miniplan', p?.mp ?? null, c.mp)}${grow('Giveaway', p?.gaFree ?? null, c.gaFree)}${grow('Varese Basketball', p?.vb ?? null, c.vb)}
        ${grow('Totale gameday', p?.gameday ?? null, c.gameday, true, false)}
        <tr><td>Quota Giveaway sul gameday</td><td class="pv">${p1(gShareP)}</td><td class="cv">${p1(gShareC)}</td><td>${delta(pp(gShareC, gShareP), 'pp')}</td></tr>
        </tbody></table></section>
      <section class="box"><h3><span>Tariffe · Tix + Giveaway</span><small>media per gara · quota %</small></h3>
        <table class="t"><thead><tr><th>Tariffa</th><th>${prev}</th><th>${cur}</th><th>% ${prev}</th><th>% ${cur}</th><th>Δ</th></tr></thead><tbody>
        ${tRow('Full price', a => a.fullTix)}${tRow('Discounted', a => a.discTix)}${tRow('Giveaway', a => a.gaFree)}
        <tr class="b"><td>Totale</td><td class="pv">${n0(tTot(p))}</td><td class="cv">${n0(tTot(c))}</td><td class="pv">${p ? '100,0%' : DASH}</td><td class="cv">100,0%</td><td></td></tr>
        </tbody></table><p class="muted">Full price / discounted dei Tix stimati in proporzione ai paganti a prezzo pieno della gara.</p></section>
    </div>
    <section class="box flat"><h3><span>Gameday per gara</span><small>· stesso avversario, ultime ${r.seasons.length} stagioni · media = gare precedenti disponibili</small></h3>
      <table class="t gd"><thead><tr><th>Gara ${cur}</th>${prior.map(s => `<th>${seasonLabel(s)}</th>`).join('')}<th>Media prec.</th><th>${cur}</th><th>Δ</th><th>Incasso media prec.</th><th>Incasso ${cur}</th><th>Δ</th></tr></thead>
      <tbody>${gRows}${seasonRow}${sameRow}</tbody></table></section>
    <p class="fine">Corporate fix = posti fissi ${cur} della mappa capienze − abbonamenti − protocol; il resto del corporate è “a gara”. Gameday = Tix + Miniplan + Varese Basketball + giveaway (protocol escluso).</p>
    ${footer('Ticketing', r.generatedOn)}</article>`;
}

export function ticketingReportHtml(r: TicketingReport, heat?: HeatMap) {
  return reportDocument(r.fileName, page1(r) + page2(r) + (heat ? heatPage(r,heat) : ''));
}

export function printTicketingReport(r: TicketingReport): boolean {
  if (!r.heatGames.length) return printReportHtml(ticketingReportHtml(r));
  // Open synchronously during the click, before the authenticated report query.
  const popup = window.open('', '_blank');
  if (!popup) return false;
  popup.document.body.textContent = 'Preparazione della heat map…';
  void loadHeatMap(r).then(heat => {
    if (!popup.closed) printReportHtml(ticketingReportHtml(r,heat), popup);
  }).catch(() => {
    if (popup.closed) return;
    popup.document.body.textContent = 'Heat map non disponibile. Riprova oppure ';
    const button = popup.document.createElement('button');
    button.textContent = 'Stampa solo le prime due pagine';
    button.onclick = () => printReportHtml(ticketingReportHtml(r), popup);
    popup.document.body.append(button);
  });
  return true;
}
