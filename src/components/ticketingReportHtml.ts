import type { Aggregate, GoalBlock, TicketingReport } from '../utils/ticketingBoardReport';
import { growth, seasonLabel, shortDay } from '../utils/ticketingBoardReport';

/** Two A4 pages in the layout of the ticket office's board report, printed from a pop-up ("Save as PDF"). */

const esc = (v: string) => v.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] || c);
// Italian separators with grouping from four digits (Intl's it-IT skips it below 10.000).
const it = (v: number, digits = 0) => {
  const [whole, decimals] = Math.abs(v).toFixed(digits).split('.');
  return `${v < 0 && Number(Math.abs(v).toFixed(digits)) !== 0 ? '-' : ''}${whole.replace(/\B(?=(\d{3})+(?!\d))/g, '.')}${decimals ? `,${decimals}` : ''}`;
};
const DASH = '–';
const n0 = (v: number | null | undefined) => (v === null || v === undefined ? DASH : it(Math.round(v)));
const e0 = (v: number | null | undefined) => (v === null || v === undefined ? DASH : `€${it(Math.round(v))}`);
const e2 = (v: number | null | undefined) => (v === null || v === undefined ? DASH : `€${it(v, 2)}`);
const eM = (v: number | null | undefined) => (v === null || v === undefined ? DASH : `€${it(v / 1e6, 3)}M`);
const eK = (v: number) => `€${it(Math.round(v / 1000))}K`;
const p1 = (v: number | null | undefined) => (v === null || v === undefined ? DASH : `${it(v * 100, 1)}%`);
const signed = (v: number | null, unit = '%') => {
  if (v === null || !Number.isFinite(v)) return DASH;
  const x = unit === '%' ? v * 100 : v;
  const r = Math.round(x * 10) / 10;
  return `${r > 0 ? '+' : r < 0 ? '−' : ''}${it(Math.abs(r), 1)}${unit === '%' ? '%' : ' pp'}`;
};
const tone = (v: number | null) => (v === null || Math.round(v * 1000) === 0 ? '' : v > 0 ? 'up' : 'down');
const delta = (v: number | null, unit = '%') => `<span class="d ${tone(v)}">${signed(v, unit)}</span>`;
const pp = (a: number | null, b: number | null) => (a === null || b === null ? null : (a - b) * 100);

const LEAGUE_TITLES: Record<string, string> = { LBA: 'Obiettivo regular season', BCL: 'Basketball Champions League', FEC: 'FIBA Europe Cup' };

function card(label: string, value: string, d: number | null, base: string, note: string) {
  return `<div class="card"><div class="lab">${esc(label)}</div><div class="big">${value}</div>
    <div class="cmp">${d === null ? '' : `${delta(d)} vs `}${base}</div><div class="note">${note}</div></div>`;
}

function progress(goal: GoalBlock) {
  if (goal.goal === null || goal.homeGames === null) return '';
  const share = Math.min(1, goal.collected / goal.goal);
  const pace = Math.min(1, goal.played / goal.homeGames);
  return `<div class="legend"><span><i class="sq red"></i><b>Incassato ${goal.goal >= 1e6 ? eM(goal.collected) : e0(goal.collected)}</b></span>
      <span><i class="sq grey"></i><b>Da incassare ${goal.goal >= 1e6 ? eM(Math.max(0, goal.goal - goal.collected)) : e0(Math.max(0, goal.goal - goal.collected))}</b></span></div>
    <div class="bar"><div class="fill" style="width:${share * 100}%"></div><div class="pace" style="left:${pace * 100}%"></div></div>
    <div class="barnote"><span>${p1(goal.collected / goal.goal)} dell’obiettivo · ${goal.played} ${goal.played === 1 ? 'gara' : 'gare'} su ${goal.homeGames}</span><span>Passo gare ${p1(pace)} ┆</span></div>`;
}

function goalHead(goal: GoalBlock) {
  const right = goal.goal === null ? 'obiettivo non disponibile'
    : `${goal.league === 'LBA' ? eM(goal.goal) : `goal ${eK(goal.goal)}`}${goal.vsPrevious !== null ? ` · ${signed(goal.vsPrevious)} vs incasso ${goal.league} 25/26` : ''}`;
  return `<h3><span>${esc(LEAGUE_TITLES[goal.league] ?? goal.league)}</span><small>${right}</small></h3>`;
}

function qualifyNote(goal: GoalBlock) {
  return goal.ifQualify > 0 ? `<p class="muted">Se ci qualifichiamo alle fasi successive: + ${goal.ifQualify >= 1e6 ? eM(goal.ifQualify) : e0(goal.ifQualify)} (non incluso nell’obiettivo).</p>` : '';
}

function lbaGoal(goal: GoalBlock, r: TicketingReport) {
  if (goal.goal === null || goal.homeGames === null) {
    return `<section class="box">${goalHead(goal)}<p class="muted">Obiettivo non disponibile: le fasi dell’obiettivo non sono leggibili dai libri contabili. Nessun valore inventato.</p>
      <div class="tiles three"><div class="tile"><b>${e0(r.seasonToDateTotal)}</b><span>Incasso totale YTD<br>${esc(r.seasonToDateLeagues.join(' + '))}</span></div></div></section>`;
  }
  const projection = goal.avg !== null ? goal.avg * goal.homeGames : null;
  const remaining = goal.homeGames - goal.played;
  const needed = remaining > 0 ? Math.max(0, goal.goal - goal.collected) / remaining : null;
  return `<section class="box">${goalHead(goal)}${progress(goal)}
    <div class="tiles three">
      <div class="tile"><b>${eM(projection)}</b><span>Proiezione a fine RS<br>al passo attuale · ${delta(growth(projection, goal.goal))}</span></div>
      <div class="tile"><b>${needed === null ? DASH : e0(needed)}</b><span>Media necessaria<br>nelle ${remaining} gare restanti</span></div>
      <div class="tile"><b>${e0(r.seasonToDateTotal)}</b><span>Incasso totale YTD<br>${esc(r.seasonToDateLeagues.join(' + '))}</span></div>
    </div>${qualifyNote(goal)}</section>`;
}

function europeGoal(goal: GoalBlock) {
  const proj = goal.avg !== null && goal.homeGames !== null ? goal.avg * goal.homeGames : null;
  const remaining = goal.homeGames !== null ? goal.homeGames - goal.played : null;
  const needed = goal.goal !== null && remaining ? Math.max(0, goal.goal - goal.collected) / remaining : null;
  const games = goal.games.map(g => `${esc(g.opponent)} ${shortDay(g.day)}`).join(' · ');
  return `<section class="box euro">${goalHead(goal)}${progress(goal)}
    <div class="tiles two">
      <div class="tile"><b>${n0(goal.attendance)}</b><span>Attendance<br>${p1(goal.capacityShare)} capienza</span></div>
      <div class="tile"><b>${e2(goal.price)}</b><span>Prezzo medio<br>biglietto</span></div>
      <div class="tile"><b>${needed === null ? DASH : e0(needed)}</b><span>Media necessaria<br>${remaining ?? DASH} gare restanti</span></div>
      <div class="tile"><b>${e0(proj)}</b><span>Proiezione ${goal.homeGames ?? DASH} gare<br>${delta(goal.goal !== null ? growth(proj, goal.goal) : null)} vs obiettivo</span></div>
    </div>
    <p class="muted">${goal.played ? `Gare giocate: ${games}.` : 'Nessuna gara giocata finora.'}</p>${qualifyNote(goal)}</section>`;
}

function rowBars(prev: number | null, cur: number | null, max: number) {
  const w = (v: number | null) => (v === null || !(max > 0) ? 0 : Math.max(1, v / max * 100));
  return `<div class="rb"><i class="g" style="width:${w(prev)}%"></i><i class="r" style="width:${w(cur)}%"></i></div>`;
}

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

function legend(seasons: string[]) {
  const shades = ['#e3e3e3', '#c9c9c9', '#a3a3a3'];
  return `<div class="leg">${seasons.map((s, i) => `<span><i style="background:${i === seasons.length - 1 ? 'var(--red)' : shades[Math.max(0, shades.length - (seasons.length - 1) + i)]}"></i>${seasonLabel(s)}</span>`).join('')}</div>`;
}

function columnChart(r: TicketingReport, title: string, unit: string, value: (s: TicketingReport['positions'][number]) => number | null,
  fmt: (v: number | null) => string, sub?: (s: TicketingReport['positions'][number]) => string, deltaOf?: (s: TicketingReport['positions'][number]) => number | null) {
  const max = Math.max(1, ...r.positions.map(s => value(s) ?? 0)) * 1.14;
  const shades = ['#e0e0e0', '#c4c4c4', '#9e9e9e'];
  const prev = r.positions.find(s => s.season === r.previous);
  const cur = r.positions.find(s => s.season === r.season)!;
  const d = deltaOf ?? value;
  const change = prev && prev.games ? growth(d(cur), d(prev)) : null;
  const cols = r.positions.map((s, i) => {
    const v = s.games ? value(s) : null;
    const isCur = s.season === r.season;
    const bg = isCur ? 'var(--red)' : shades[Math.max(0, shades.length - (r.positions.length - 1) + i)];
    return `<div class="col"><div class="plot"><span class="val ${isCur ? 'b' : ''}" style="bottom:${(v ?? 0) / max * 100}%">${fmt(v)}</span>
      <div class="cbar" style="height:${(v ?? 0) / max * 100}%;background:${bg}"></div></div>
      <div class="cl ${isCur ? 'b' : ''}">${seasonLabel(s.season)}</div><div class="cs">${s.games && s.games < s.expected ? `${s.games}/${s.expected} gare · ` : ''}${s.games && sub ? sub(s) : s.games ? '' : 'nessuna gara'}</div></div>`;
  }).join('');
  return `<div class="chart"><h4><span>${title}</span><small>${unit}</small></h4><div class="cols">${cols}</div>
    <div class="cd">Δ vs ${seasonLabel(r.previous ?? '')} ${delta(change)}</div></div>`;
}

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
    <div class="row2">${lba ? lbaGoal(lba, r) : ''}${composition(r)}</div>
    <section class="wk"><h3><span>${r.scope.kind === 'ytd' ? 'YTD by week' : 'Stessa posizione in calendario'}</span><small>· ${esc(r.positionsLabel)}</small></h3>
      <div class="charts">
        ${columnChart(r, r.scope.kind === 'game' ? 'Incasso' : 'Incasso totale', `€ · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`, s => s.revenue, e0, s => sub(s, e0, s.avgRevenue), s => s.avgRevenue)}
        ${columnChart(r, r.scope.kind === 'game' ? 'Attendance' : 'Attendance totale', `spettatori · ${c.games} ${c.games === 1 ? 'gara' : 'gare'}`, s => s.attendance, n0, s => sub(s, n0, s.avgAttendance), s => s.avgAttendance)}
        ${columnChart(r, 'Prezzo medio biglietto', '€ / pagante', s => s.price, e2)}
      </div></section>
    <div class="row3">${opponentTable(r)}<div class="stack">${europe.map(europeGoal).join('')}</div></div>
    <p class="fine">Obiettivi dai libri contabili: quota Ticketing (${it(51.064, 3)}%) delle fasi in corso. Proiezione = media per gara × gare della fase. Solo gare giocate.</p>
    ${footer(r)}</article>`;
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
    ${footer(r)}</article>`;
}

function header(title: string, subtitle: string) {
  return `<header class="hd"><img src="/pv-logo.png" alt="Pallacanestro Varese"><div><h1>${esc(title)}</h1>${subtitle ? `<p>${esc(subtitle)}</p>` : ''}</div></header>`;
}

function footer(r: TicketingReport) {
  const [y, m, d] = r.generatedOn.split('-');
  return `<footer>Pallacanestro Varese · Ticketing · dati al ${d}/${m}/${y}</footer>`;
}

const CSS = `
  @page { size: A4 portrait; margin: 0; }
  :root { --red: #e30613; }
  * { box-sizing: border-box; print-color-adjust: exact; -webkit-print-color-adjust: exact; }
  body { margin: 0; font-family: Inter, 'Helvetica Neue', Arial, sans-serif; color: #141414; font-size: 9px; }
  .page { width: 210mm; height: 297mm; padding: 11mm 11mm 15mm; display: flex; flex-direction: column; gap: 3.2mm; position: relative; break-after: page; overflow: hidden; }
  .page:last-child { break-after: auto; }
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

export function ticketingReportHtml(r: TicketingReport) {
  return `<!doctype html><html lang="it"><head><meta charset="utf-8"><title>${esc(r.fileName)}</title><style>${CSS}</style></head>
    <body>${page1(r)}${page2(r)}</body></html>`;
}

/** Opens the report in a pop-up and starts printing once the crest has loaded (user picks "Save as PDF"). */
export function printTicketingReport(r: TicketingReport): boolean {
  const popup = window.open('', '_blank');
  if (!popup) return false;
  popup.document.write(ticketingReportHtml(r));
  popup.document.close();
  popup.setTimeout(() => {
    const ready = Promise.all(Array.from(popup.document.images).map(img => img.decode().catch(() => undefined)));
    Promise.race([ready, new Promise(resolve => popup.setTimeout(resolve, 4000))]).then(() => { popup.focus(); popup.print(); });
  }, 80);
  return true;
}
