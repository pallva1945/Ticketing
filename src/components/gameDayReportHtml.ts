import { growth, seasonLabel, STREAMS, type GameDayAggregate, type GameDayReport, type GameDayPosition, type StreamKey } from '../utils/gameDayBoardReport';
import { shortDay } from '../utils/ticketingBoardReport';
import { PHASE_GOAL_SHARE } from '../utils/corpVerticals';
import { card, columnChart, DASH, delta, e0, e2, esc, footer, header, it, legend, mainGoalPanel, n0, p1, printReportHtml, reportDocument, rowBars, sideGoalPanel } from './boardReportKit';

/** Two A4 pages for the GameDay board report, same layout family as the Ticketing one. */

const STREAM_COLORS: Record<StreamKey, string> = {
  sponsorship: '#141414', hospitality: '#e30613', merch: '#f0717a', fb: '#9e9e9e', parking: '#c4c4c4', exp: '#e3e3e3', tv: '#5b5b5b',
};

/** Streams with any value in the report (TV is usually empty). */
const shownStreams = (r: GameDayReport) => STREAMS.filter(s => s.key !== 'tv'
  || [r.current, r.previousAvg].some(a => (a?.tv ?? 0) > 0) || r.scopeGames.some(g => g.tv > 0));

const chart = (r: GameDayReport, title: string, unit: string, value: (s: GameDayPosition) => number | null, fmt: (v: number | null) => string,
  sub?: (s: GameDayPosition) => string, deltaOf?: (s: GameDayPosition) => number | null) => columnChart(r.positions, r.season, r.previous, title, unit, value, fmt, sub, deltaOf);

function baseNote(r: GameDayReport) {
  if (!r.previous || !r.previousAvg) return 'Nessuna gara della stagione precedente a confronto';
  return `Media ${seasonLabel(r.previous)} su ${r.previousCount} gare${r.previousExcluded.length ? `, ${esc(r.previousExcluded.join(', '))} ${r.previousExcluded.length === 1 ? 'esclusa' : 'escluse'}` : ''}`;
}

function composition(r: GameDayReport) {
  const c = r.current; const p = r.previousAvg;
  const streams = shownStreams(r);
  const max = Math.max(0, ...streams.map(s => Math.max(c[s.key] ?? 0, p?.[s.key] ?? 0)));
  const row = (label: string, pv: number | null, cv: number | null, bars: boolean, bold = false) =>
    `<tr class="${bold ? 'b' : ''}"><td>${label}${bars ? rowBars(pv, cv, max) : ''}</td><td class="pv">${e0(pv)}</td><td class="cv">${e0(cv)}</td><td>${delta(growth(cv, pv))}</td></tr>`;
  return `<section class="box"><h3><span>Composizione ricavi ${esc(r.primaryLeague)}</span><small>media per gara · ${seasonLabel(r.previous ?? '')} vs ${seasonLabel(r.season)}</small></h3>
    <table class="t"><thead><tr><th>Flusso</th><th>${seasonLabel(r.previous ?? '')}</th><th>${seasonLabel(r.season)}</th><th>Δ</th></tr></thead><tbody>
    ${streams.map(s => row(s.label, p?.[s.key] ?? null, c[s.key], true)).join('')}
    ${row('Spesa operativa', p?.operational ?? null, c.operational, false, true)}
    ${row('Ricavi GameDay', p?.revenue ?? null, c.revenue, false, true)}
    </tbody></table>${legend([r.previous ?? '', r.season])}</section>`;
}

function opponentTable(r: GameDayReport) {
  if (!r.opponents.length) {
    return `<section class="box"><h3><span>Stessi avversari</span></h3><p class="muted">Nessun avversario del periodo affrontato nel ${seasonLabel(r.previous ?? '')}.</p></section>`;
  }
  const block = (title: string, key: 'revenue' | 'perHead', fmt: (v: number | null) => string) => {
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
  return `<section class="box"><h3><span>Stessi avversari · ultime ${r.seasons.length} stagioni</span><small>${r.opponentsWithoutHistory.length ? `${esc(r.opponentsWithoutHistory.join(', '))} ${r.opponentsWithoutHistory.length === 1 ? 'esclusa' : 'escluse'} (nessuna gara ${seasonLabel(r.previous ?? '')})` : ''}</small></h3>
    <table class="t"><thead><tr><th>Avversario</th>${r.seasons.map(s => `<th>${seasonLabel(s)}</th>`).join('')}<th>Δ</th></tr></thead><tbody>
    ${block('Ricavi GameDay', 'revenue', e0)}${block('Spesa operativa per spettatore', 'perHead', e2)}</tbody></table></section>`;
}

function pendingNote(r: GameDayReport) {
  return r.pending.length
    ? `<p class="muted">Dati operativi non ancora inseriti: ${r.pending.map(g => `${esc(g.opponent)} ${shortDay(g.day)}`).join(', ')}. ${r.pending.length === 1 ? 'La gara conta' : 'Le gare contano'} nell’incassato verso l’obiettivo ma non nelle medie e nei confronti.</p>` : '';
}

function page1(r: GameDayReport) {
  const c = r.current; const p = r.previousAvg; const pp_ = r.previousPositions;
  const prev = seasonLabel(r.previous ?? '');
  const single = r.scope.kind === 'game';
  const main = r.goals.find(g => g.league === r.primaryLeague) ?? r.goals[0];
  const others = r.goals.filter(g => g !== main);
  const sub = (s: GameDayPosition, f: (v: number | null) => string, v: number | null) => s.games > 1 ? `media ${f(v)}` : '';
  const noData = !c.games;
  return `<article class="page">${header(r.title, r.subtitle)}
    <div class="cards">
      ${card(`${single ? 'RICAVI GAMEDAY' : 'RICAVI GAMEDAY MEDI'} ${r.primaryLeague} ${seasonLabel(r.season)}`, noData ? DASH : e0(c.revenue), p ? growth(c.revenue, p.revenue) : null, p ? `${e0(p.revenue)} nel ${prev}` : '', `${baseNote(r)} · Ticketing escluso`)}
      ${card('SPESA OPERATIVA PER SPETTATORE', noData ? DASH : e2(c.perHead), pp_ ? growth(c.perHead, pp_.perHead) : null, pp_ ? `${e2(pp_.perHead)} nel ${prev}` : `nessuna gara ${prev} a confronto`,
        `F&amp;B, merch, hospitality, parking, experience${pp_ ? ` · stesse posizioni in calendario` : ''}`)}
      ${card(`${single ? 'ATTENDANCE' : 'AVG ATTENDANCE'} ${r.primaryLeague}`, noData ? DASH : n0(c.attendance), p ? growth(c.attendance, p.attendance) : null, p ? `${n0(p.attendance)} nel ${prev}` : '', baseNote(r))}
    </div>
    <div class="row2">${main ? mainGoalPanel(main, r.previous, r.seasonToDateTotal, `Ricavi GameDay YTD<br>${esc(r.seasonToDateLeagues.join(' + '))}`, pendingNote(r)) : ''}${composition(r)}</div>
    <section class="wk"><h3><span>${r.scope.kind === 'ytd' ? 'YTD a confronto' : 'Stessa posizione in calendario'}</span><small>· ${esc(r.positionsLabel)}</small></h3>
      <div class="charts">
        ${chart(r, single ? 'Ricavi GameDay' : 'Ricavi GameDay totali', `€ · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`, s => s.revenue, e0, s => sub(s, e0, s.avgRevenue), s => s.avgRevenue)}
        ${chart(r, 'Spesa operativa', '€ / spettatore', s => s.perHead, e2)}
        ${chart(r, single ? 'Attendance' : 'Attendance totale', `spettatori · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`, s => s.attendance, n0, s => sub(s, n0, s.avgAttendance), s => s.avgAttendance)}
      </div></section>
    <div class="row3">${opponentTable(r)}<div class="stack">${others.map(g => sideGoalPanel(g, r.previous, `<div class="tile"><b>${e0(g.avg)}</b><span>Ricavi GameDay<br>medi per gara</span></div>
        <div class="tile"><b>${e2(g.perHead)}</b><span>Spesa operativa<br>per spettatore</span></div>`)).join('')}</div></div>
    <p class="fine">Obiettivi dai libri contabili: quota GameDay (${it(PHASE_GOAL_SHARE.gameday * 100, 3)}%) delle fasi in corso. Ricavi GameDay = totale gara senza Ticketing; il merchandising venduto in arena è incluso. Proiezione = media per gara × gare della fase. Solo gare giocate.</p>
    ${footer('GameDay', r.generatedOn)}</article>`;
}

function mixBar(a: GameDayAggregate, streams: ReturnType<typeof shownStreams>) {
  const segs = streams.map(s => ({ label: s.label, v: a[s.key] ?? 0, c: STREAM_COLORS[s.key] })).filter(s => s.v > 0);
  const total = segs.reduce((x, s) => x + s.v, 0);
  if (!(total > 0)) return '<p class="muted">Nessun dato.</p>';
  const dark = (c: string) => ['#141414', '#e30613', '#5b5b5b', '#9e9e9e'].includes(c);
  return `<div class="fix">${segs.map(s => `<div style="width:${s.v / total * 100}%;background:${s.c};color:${dark(s.c) ? '#fff' : '#141414'}">${s.v / total > 0.07 ? `<b>${e0(s.v)}</b><small>${p1(s.v / total)}</small>` : ''}</div>`).join('')}</div>
    <div class="leg fixleg">${segs.map(s => `<span><i style="background:${s.c}"></i>${esc(s.label)} ${p1(s.v / total)}</span>`).join('')}</div>`;
}

function gamesTable(r: GameDayReport) {
  const streams = shownStreams(r);
  const rows = r.scopeGames.map(g => `<tr><td>${shortDay(g.day)} · ${esc(g.opponent)} <small>${esc(g.league)}</small></td><td>${n0(g.attendance)}</td>
    ${streams.map(s => `<td>${!g.complete && s.key !== 'sponsorship' ? DASH : e0(g[s.key])}</td>`).join('')}
    <td class="cv">${e0(g.revenue)}</td><td>${g.complete ? e2(g.attendance > 0 ? g.operational / g.attendance : null) : 'da inserire'}</td></tr>`).join('');
  const complete = r.scopeGames.filter(g => g.complete);
  const att = complete.reduce((s, g) => s + g.attendance, 0);
  const avg = (fn: (g: typeof complete[number]) => number) => complete.length ? complete.reduce((s, g) => s + fn(g), 0) / complete.length : null;
  const media = complete.length > 1 ? `<tr class="b"><td>Media gare complete</td><td>${n0(avg(g => g.attendance))}</td>${streams.map(s => `<td>${e0(avg(g => g[s.key]))}</td>`).join('')}
    <td>${e0(avg(g => g.revenue))}</td><td>${e2(att > 0 ? complete.reduce((s, g) => s + g.operational, 0) / att : null)}</td></tr>` : '';
  return `<section class="box"><h3><span>Gara per gara</span><small>€ · Ticketing escluso</small></h3>
    <table class="t gd"><thead><tr><th>Gara</th><th>Spett.</th>${streams.map(s => `<th>${esc(s.label)}</th>`).join('')}<th>Ricavi GD</th><th>€/spett. op.</th></tr></thead>
    <tbody>${rows}${media}</tbody></table></section>`;
}

function perHeadTable(r: GameDayReport) {
  const streams = shownStreams(r).filter(s => s.operational);
  const cell = (s: string, v: number | null) => `<td class="${s === r.season ? 'cv' : 'pv'}">${e2(v)}</td>`;
  const rowOf = (label: string, fn: (a: GameDayAggregate) => number | null, bold = false) => {
    const cur = r.seasonPerHead[r.season]; const prev = r.previous ? r.seasonPerHead[r.previous] : null;
    return `<tr class="${bold ? 'b' : ''}"><td>${label}</td>${r.seasons.map(s => cell(s, r.seasonPerHead[s] ? fn(r.seasonPerHead[s]!) : null)).join('')}
      <td>${delta(growth(cur ? fn(cur) : null, prev ? fn(prev) : null))}</td></tr>`;
  };
  return `<section class="box"><h3><span>Spesa per spettatore per flusso</span><small>€ / spettatore · ${r.primaryLeague} · stagioni intere${r.scope.kind === 'ytd' ? '' : `, ${seasonLabel(r.season)} = periodo del report`}</small></h3>
    <table class="t"><thead><tr><th>Flusso</th>${r.seasons.map(s => `<th>${seasonLabel(s)}</th>`).join('')}<th>Δ</th></tr></thead><tbody>
    ${streams.map(s => rowOf(s.label, a => a.perHeadBy[s.key])).join('')}
    ${rowOf('Spesa operativa', a => a.perHead, true)}
    ${rowOf('Ricavi GameDay (con Sponsorship)', a => a.revenuePerHead)}
    </tbody></table></section>`;
}

function page2(r: GameDayReport) {
  const streams = shownStreams(r);
  const c = r.current; const p = r.previousAvg;
  return `<article class="page p2">${header('Flussi GameDay', r.subtitle)}
    ${gamesTable(r)}
    <section class="box"><h3><span>Mix ricavi per gara · ${seasonLabel(r.season)}</span><small>media per gara · ${esc(r.primaryLeague)}</small></h3>${mixBar(c, streams)}</section>
    ${p ? `<section class="box"><h3><span>Mix ricavi per gara · ${seasonLabel(r.previous ?? '')}</span><small>${esc(baseNote(r))}</small></h3>${mixBar(p, streams)}</section>` : ''}
    ${perHeadTable(r)}
    <div class="tiles four">
      <div class="tile"><b>${e0(c.revenueTotal)}</b><span>Ricavi GameDay<br>${c.games} ${c.games === 1 ? 'gara' : 'gare'} ${esc(r.primaryLeague)} complete</span></div>
      <div class="tile"><b>${e0(c.operationalTotal)}</b><span>Spesa operativa<br>totale</span></div>
      <div class="tile"><b>${n0(c.attendanceTotal)}</b><span>Spettatori<br>totali</span></div>
      <div class="tile"><b>${e2(c.revenuePerHead)}</b><span>Ricavi GameDay<br>per spettatore</span></div>
    </div>
    <p class="fine">La Sponsorship è una quota dei contratti attribuita alla gara, non spesa degli spettatori. Spesa operativa = F&amp;B + Merchandising + Hospitality + Parking + Experience; per spettatore = totale ÷ spettatori totali.</p>
    ${footer('GameDay', r.generatedOn)}</article>`;
}

/** The two report pages without the document wrapper (used by the monthly board report). */
export function gameDayReportPages(r: GameDayReport) {
  return `${page1(r)}${page2(r)}`;
}

export function gameDayReportHtml(r: GameDayReport) {
  return reportDocument(r.fileName, gameDayReportPages(r));
}

export function printGameDayReport(r: GameDayReport): boolean {
  return printReportHtml(gameDayReportHtml(r));
}
