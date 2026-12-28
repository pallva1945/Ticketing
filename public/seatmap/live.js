// Loaded before the seat map. The CRM seat index and the canvas stay owned by index.html.
function createHospitalityLive() {
  const $ = (id) => document.getElementById(id),
    text = (en, it, es) => (LANG === 'it' ? it : LANG === 'es' ? es : en);
  const toggle = $('liveSwitch'),
    panel = $('livePanel'),
    notice = $('liveWarning'),
    stamp = $('liveStamp'),
    directory = $('liveDirectory');
  const clock = (t) =>
    t ? new Date(t).toLocaleTimeString('it-IT', { timeZone: 'Europe/Rome', hourCycle: 'h23' }) : '—';
  const states = {
    absent: text('Not arrived', 'Non arrivati', 'Sin llegar'),
    arena: text('In the arena', 'Nello stadio', 'En el estadio'),
    in: text('In VIP', 'In VIP', 'En VIP'),
  };
  const attended = text('Attended', 'Presenti', 'Asistieron');
  const missed = text('Did not arrive', 'Non arrivati', 'No asistieron');
  const noScanner = text('No scanner', 'Senza scanner', 'Sin escáner');
  const extraLabel = text('Extras', 'Extra', 'Extras');
  const colors = { absent: '#8999b9', arena: '#55d9ff', in: '#c296ff' };
  const totals = {
    inVip: states.in,
    inArena: states.arena,
    notArrived: states.absent,
    expected: text('Expected', 'Attesi', 'Esperados'),
    extras: extraLabel,
  };
  const byUid = new Map(),
    positions = new Map();
  let fixture = '',
    gameId = '',
    tipOff = '',
    timer,
    controller,
    active = false,
    selected = '',
    snapshot = null,
    hoverTimer,
    highlight = -1;
  const rooms = ['Corporate', 'Skybox', 'Panorama', 'VIP Lounge'];
  const seatFor = (p) => (p.uid ? byUid.get(p.uid) : seatIdx.get((p.seat || '').trim()));
  const assignments = new Map(), roomSeats = new Set(), pulse = $('seatPulse');
  // The narrow layout has no sidebars. Expand the summary below, never above the canvas.
  if (window.matchMedia) {
    const narrow = window.matchMedia('(max-width: 879px)');
    const placePanel = () => (narrow.matches ? stage : $('gameTools')).after(panel);
    narrow.addEventListener('change',placePanel);
    placePanel();
  }
  const filters = new Set(); // Empty means All; keep this across room changes and polling.
  const labels = {
    all: text('All', 'Tutti', 'Todos'),
    in: states.in,
    arena: text('In the stadium', 'Nello stadio', 'En el estadio'),
    absent: states.absent,
  };
  function close() {
    filters.clear();
    highlight = -1;
    roomSeats.clear();
    clearTimeout(hoverTimer);
    selected = '';
    rows.clear();
    directory.hidden = true;
    directory.replaceChildren();
    draw();
  }
  const onList = text('on the list', 'in lista', 'en lista');
  const unavailableText = text('Premium unavailable', 'Premium non disponibile', 'Premium no disponible');
  $('premiumNote').textContent = text(
    'Live shows Premium guests only for now',
    'Per ora Live mostra solo gli ospiti Premium',
    'Por ahora Live solo muestra invitados Premium',
  );
  const premiumButtons = new Map();
  for (const name of ['Corporate', 'Panorama', 'Skybox', 'VIP Lounge']) {
    const row = el('button', 'premiumRoom');
    row.append(el('span', null, name), el('b', null, '—'));
    row.disabled = true;
    row.onclick = () => open(name);
    $('premiumRooms').append(row);
    premiumButtons.set(name, row);
  }
  function write(node, value) {
    if (node.textContent !== String(value)) node.textContent = value;
  }
  const rows = new Map();
  function listRows(group, inside, next) {
    for (const p of group.people || []) {
      const i = p.extra ? undefined : seatFor(p);
      const base = JSON.stringify([p.uid, p.seat, p.name, p.company]);
      let key = base, duplicate = 0;
      while (next.has(key)) key = base + ++duplicate;
      let item = rows.get(key);
      if (!item) {
        item = el('button', 'livePerson');
        item.append(el('strong', null, p.name || '—'), el('small', null, p.company || '—'), el('small', null, p.seat || '—'));
        item.onclick = () => {
          highlight = item.seatIndex;
          hover = -1;
          showTip(-1);
          draw();
        };
      }
      item.seatIndex = i;
      const disabled = i == null || unavailable.has(i) || (active && !positions.has(i));
      if (item.disabled !== disabled) item.disabled = disabled;
      if (active) {
        if (!item.children[3]) item.append(el('small', 'personState'));
        const status = !p.status ? noScanner : snapshot?.closed ? (p.status === 'absent' ? missed : attended) : inside ? `${states.in} · ${clock(p.enteredAt)}` :
          p.room ? `${p.room} · ${clock(p.enteredAt)}` : states[p.status];
        write(item.children[3], (p.extra ? 'Extra · ' : '') + status);
      } else if (item.children[3]) item.removeChild(item.children[3]);
      next.set(key, item);
    }
    for (const p of group.companies || []) {
      const key = `company:${inside}:${p.company}`;
      let line = rows.get(key);
      if (!line) {
        line = el('p', 'liveRow', p.company || '—');
        line.append(el('b'));
      }
      write(line.children[0], p.extras ? `${p.count} · ${extraLabel}: ${p.extras}` : p.count);
      next.set(key, line);
    }
  }
  function reconcile(next) {
    for (const [key, node] of rows) if (!next.has(key)) directory.removeChild(node);
    let index = 0;
    for (const node of next.values()) {
      const current = directory.children[index++];
      if (current !== node) directory.insertBefore(node, current || null);
    }
    rows.clear();
    for (const [key, node] of next) rows.set(key, node);
  }
  function filteredGroup(group, counts) {
    const matches = status => !filters.size || filters.has(status);
    if (group.people) {
      const people = group.people.filter(p => {
        counts[p.status]++;
        return matches(p.status);
      });
      return { people, count: people.length };
    }
    // Everyone inside the selected room is in VIP. Assigned guests elsewhere
    // can also be in VIP, so use the server's anonymous split for those rows.
    const companies = (group.companies || []).map(row => {
      let count = 0;
      for (const [status, n] of Object.entries(row.byStatus || { in: row.count })) {
        counts[status] += n;
        if (matches(status)) count += n;
      }
      return { company: row.company, count, extras: row.extras };
    }).filter(row => row.count).sort((a,b) => b.count - a.count);
    return { companies, count: companies.reduce((n,row) => n + row.count, 0) };
  }
  function statusButtons(name, counts) {
    const bar = rows.get('filters') || el('div', 'presenceFilters');
    let index = 0;
    for (const [status, label] of Object.entries(labels)) {
      const button = bar.children[index++] || el('button');
      const title = snapshot.closed && status === 'arena' ? attended : snapshot.closed && status === 'absent' ? missed : label;
      button.hidden = snapshot.closed && status === 'in';
      write(button, `${title} (${counts[status]})`);
      const pressed = String(status === 'all' ? !filters.size : filters.has(status));
      if (button.getAttribute('aria-pressed') !== pressed) button.setAttribute('aria-pressed', pressed);
      if (button.onclick) continue;
      button.type = 'button';
      button.onclick = () => {
        if (status === 'all') filters.clear();
        else if (!filters.delete(status)) filters.add(status);
        open(selected, true);
      };
      bar.append(button);
    }
    return bar;
  }
  function open(name, resetScroll = false, updating = false) {
    const room = snapshot?.rooms[name];
    if (!room) return;
    if (active && snapshot.closed) filters.delete('in');
    const rosterOnly = active && name === 'Skybox';
    const counts = { all: room.count + (room.remaining?.count || 0), in: 0, arena: 0, absent: 0 };
    const group = active && !rosterOnly ? filteredGroup(room, counts) : room.listed;
    const remaining = active && !rosterOnly && room.remaining ? filteredGroup(room.remaining, counts) : null;
    if (!group) return;
    roomSeats.clear();
    for (const person of [...(group.people || []), ...(remaining?.people || [])]) {
      const seat = person.extra ? undefined : seatFor(person);
      if (seat != null && !unavailable.has(seat) && (!active || positions.has(seat))) roomSeats.add(seat);
    }
    if (name !== selected || !roomSeats.has(highlight)) highlight = -1;
    const chipScroll = directory.querySelectorAll('.presenceFilters')[0]?.scrollLeft || 0;
    const scroll = !resetScroll && selected === name ? directory.scrollTop : 0;
    selected = name;
    directory.hidden = false;
    const shown = group.count + (remaining?.count || 0);
    const next = new Map();
    let header = rows.get('header');
    if (!header) {
      header = el('div', 'liveHeader');
      const exit = el('button', null, '×');
      exit.setAttribute('aria-label', text('Close', 'Chiudi', 'Cerrar'));
      exit.onclick = close;
      header.append(exit, el('span'));
    }
    write(header.children[1], name + ' · ' + shown);
    next.set('header', header);
    if (active && !rosterOnly) next.set('filters',statusButtons(name,counts));
    if (!shown) {
      const empty = rows.get('empty') || el('p');
      write(empty, active ? text('No matching guests', 'Nessun ospite corrispondente', 'Sin coincidencias')
        : text('No guests listed', 'Lista vuota', 'Lista vacía'));
      next.set('empty', empty);
    }
    listRows(group, true, next);
    if (remaining?.count) {
      const sub = rows.get('sub') || el('h4');
      write(sub, (snapshot.closed ? onList : text('Listed, not inside', 'In lista, fuori sala', 'En lista, fuera de sala')) + ' · ' + remaining.count);
      next.set('sub', sub);
      listRows(remaining, false, next);
    }
    reconcile(next);
    if (next.has('filters') && next.get('filters').scrollLeft !== chipScroll) next.get('filters').scrollLeft = chipScroll;
    if (directory.scrollTop !== scroll) directory.scrollTop = scroll;
    if (!updating) draw();
  }
  const buttons = rooms.map((name, i) => {
    const button = el('button', 'liveRoom');
    button.type = 'button';
    button.title = name;
    button.append(el('span', null, name), el('b'), el('small'));
    button.onclick = () => open(name);
    button.onmouseenter = () => {
      if (window.matchMedia('(hover:hover)').matches) hoverTimer = setTimeout(() => open(name), 250);
    };
    button.onmouseleave = () => clearTimeout(hoverTimer);
    $(i ? 'liveWest' : 'liveEast').append(button);
    return button;
  });
  for (const [status, label] of Object.entries(states)) {
    const line = el('span'),
      dot = el('i');
    dot.style.borderColor = colors[status];
    if (status !== 'absent') dot.style.background = colors[status];
    line.append(dot, el('span',null,label));
    $('liveKey').append(line);
  }
  const counters = Object.entries(totals).map(([key,label]) => {
    const row = el('div','liveRow'), number = el('b'), title = el('span',null,label);
    row.append(title,number);
    $('liveTotals').append(row);
    return {key,number,row,title};
  });
  function render(value, message = '', updating = false) {
    const previous = new Map(positions), oldRoom = new Set(roomSeats), oldHighlight = highlight;
    const hovered = hover >= 0 ? hover : pinned;
    const oldAssignment = assignments.get(hovered);
    snapshot = value;
    const closed = active && !!value?.closed;
    stamp.className = closed ? 'gameClosed' : '';
    positions.clear();
    // Assigned hospitality comes only from the authorized list, never from a tablet's actual room.
    if(value || message || !gameId) assignments.clear();
    for (const [room,group] of Object.entries(value?.rooms || {})) {
      for(const person of group.listed?.people || []) {
        const seat=seatFor(person);
        if(seat!=null && !unavailable.has(seat)) assignments.set(seat,room);
      }
    }
    for (const p of active ? value?.seats || [] : []) {
      const i = p.extra ? undefined : seatFor(p);
      if (i != null && !unavailable.has(i)) positions.set(i, p);
    }
    if (value && !assignments.has(highlight) && !positions.has(highlight)) highlight = -1;
    write($('premiumMessage'),
      message ||
      (!value
        ? T('cargando…')
        : active && value.skyboxScanned ? `Skybox · ${attended}: ${value.skyboxScanned}`
        : active
          ? text('Inside / on the list', 'Presenti / in lista', 'Dentro / en lista')
          : onList));
    const age = value?.lastScanAt
      ? (Date.parse(value.generatedAt) - Date.parse(value.lastScanAt)) / 60000
      : null;
    write(stamp, closed ? text('Game closed', 'Partita conclusa', 'Partido cerrado') : value
      ? `${text('updated', 'aggiornato', 'actualizado')} ${clock(value.generatedAt)}`
      : message
        ? ''
        : T('cargando…'));
    write(notice,
      message ||
      (!value
        ? ''
        : age === null
          ? text(
              'No scans yet for this game',
              'Nessuna scansione per questa partita',
              'Sin escaneos para este partido',
            )
          : age > 3
            ? text(
                `No scans received for ${Math.floor(age)} minutes`,
                `Nessuna scansione da ${Math.floor(age)} minuti`,
                `Sin escaneos desde hace ${Math.floor(age)} minutos`,
              )
            : ''));
    notice.hidden = !active || closed;
    $('liveKey').hidden = !value?.seats;
    if (active) {
      const key = $('liveKey').children;
      write(key[1].children[1], closed ? attended : states.arena);
      key[2].hidden = closed;
    }
    for (const { key, number, row, title } of counters) {
      row.hidden = closed && key === 'inVip';
      write(title,closed && key === 'inArena' ? attended : closed && key === 'notArrived' ? missed : totals[key]);
      write(number,value?.totals?.[key] ?? '—');
    }
    buttons.forEach((b, i) => {
      const group = value?.rooms[rooms[i]];
      const premium = premiumButtons.get(rooms[i]);
      const sky = active && rooms[i] === 'Skybox';
      if (rooms[i] === 'Skybox') write(premium.children[0], sky ? `Skybox · ${noScanner}` : 'Skybox');
      if (premium.disabled !== !group) premium.disabled = b.disabled = !group;
      write(premium.children[1], group
        ? active && !sky
          ? `${group.inside} / ${group.expected}`
          : group.expected
        : '—');
      write(b.children[1], group ? (active && !sky ? group.inside : group.expected) : '—');
      write(b.children[2], group
        ? sky ? noScanner : active
          ? text(
              `of ${group.expected} on the list`,
              `su ${group.expected} in lista`,
              `de ${group.expected} en lista`,
            )
          : onList
        : '—');
    });
    if (!value && (message || !gameId)) close();
    else {
      if (value && selected) open(selected, false, true);
      if (!updating) draw();
      else {
        const dirty = new Set();
        for (const i of new Set([...previous.keys(),...positions.keys(),...oldRoom,...roomSeats])) {
          if (previous.get(i)?.status !== positions.get(i)?.status || oldRoom.has(i) !== roomSeats.has(i)) dirty.add(i);
        }
        if (dirty.size) draw(dirty);
        if (oldHighlight !== highlight) pulse.hidden = highlight < 0;
      }
    }
    if (tip.style.display === 'block' && (!updating || oldAssignment !== assignments.get(hovered) ||
      JSON.stringify(previous.get(hovered)) !== JSON.stringify(positions.get(hovered)))) showTip(hovered, ...lastPointer);
  }
  function complete(value) {
    if (!value?.success || value.game?.id !== gameId || !value.rooms) return false;
    if (!active) return true;
    const validGroup = g => g && Number.isInteger(g.count) && (Array.isArray(g.people)
      ? g.people.length === g.count && g.people.every(p=>p.status in states || p.status == null)
      : Array.isArray(g.companies) && g.companies.reduce((n,c)=>n+c.count,0) === g.count);
    const t = value.totals;
    if (!t || !Number.isFinite(Date.parse(value.generatedAt)) || !Object.keys(totals).every(key=>Number.isInteger(t[key]) && t[key]>=0)) return false;
    let expected=0, inside=0;
    for (const name of rooms) {
      const r=value.rooms[name];
      if (!validGroup(r) || !validGroup(r.listed) || !validGroup(r.remaining) ||
          r.count !== r.inside || r.expected !== r.listed.count) return false;
      if (name !== 'Skybox') expected+=r.expected;
      inside+=r.inside;
    }
    if (Array.isArray(value.rooms.Corporate.people) && !Array.isArray(value.seats)) return false;
    return expected === t.expected && t.inVip+t.inArena+t.notArrived === expected &&
      inside >= t.inVip && inside <= t.inVip+t.extras+value.rooms.Skybox.expected &&
      (expected+value.rooms.Skybox.expected+t.extras > 0) && (!value.closed || inside === 0);
  }
  function checkDelay() {
    if (!active || !snapshot || snapshot.closed) return;
    const age = Date.now() - Date.parse(snapshot.generatedAt);
    if (age >= 60000) write(notice, text('Live data delayed · last update ',
      'Dati live in ritardo · ultimo aggiornamento ', 'Datos en vivo retrasados · última actualización ') + clock(snapshot.generatedAt));
  }
  async function refresh() {
    checkDelay();
    if (controller || !gameId) return;
    const request = new AbortController();
    controller = request;
    const timeout = setTimeout(() => request.abort(), 15000);
    try {
      const r = await fetch(
        '/api/hospitality/live?' +
          new URLSearchParams({ game_id: gameId, ...(active ? {tipOff} : { mode: 'list' }) }),
        {
          credentials: 'include',
          cache: 'no-store',
          signal: request.signal,
        },
      );
      const value = await r.json().catch(() => null);
      if (request.signal.aborted) return;
      if (r.ok && complete(value)) {
        // A normal response may legitimately have no scans. Only a fallback is stale.
        if (active && snapshot && !(value.closed && !snapshot.closed) && !!value.rooms.Corporate.people === !!snapshot.rooms.Corporate.people &&
            (r.headers?.get('X-Live-Stale') === '1' ||
             Date.parse(value.generatedAt) < Date.parse(snapshot.generatedAt))) return;
        render(value, '', !!snapshot);
        checkDelay();
      } else if (!snapshot || r.status === 401 || r.status === 403)
        render(
          null,
          value?.message ||
            (r.status === 403
              ? text('GameDay access required', 'Accesso GameDay richiesto', 'Se requiere acceso GameDay')
              : r.status === 404
                ? text(
                    'No Premium list for this game',
                    'Nessuna lista Premium per questa partita',
                    'Sin lista Premium para este partido',
                  )
                : unavailableText),
        );
    } catch {
      if (controller === request && !snapshot) render(null, unavailableText);
    } finally {
      clearTimeout(timeout);
      if (controller === request) controller = null;
    }
  }
  function switchMode(on) {
    if (!on) {
      filters.clear();
      if (selected && snapshot?.rooms[selected]?.listed) {
        active = false;
        open(selected, true);
      }
    }
    active = on;
    clearInterval(timer);
    controller?.abort();
    controller = null;
    toggle.checked = on;
    panel.hidden = !on;
    document.body.classList.toggle('isLive', on);
    positions.clear();
    snapshot = null;
    showTip(-1);
    render(
      null,
      gameId
        ? ''
        : text(
            'No Premium list for this game',
            'Nessuna lista Premium per questa partita',
            'Sin lista Premium para este partido',
          ),
    );
    if (gameId) {
      refresh();
      if (on) timer = setInterval(refresh, 10000);
    }
  }
  toggle.onchange = () => switchMode(toggle.checked);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  return {
    loading(gs) {
      if (gs.length !== 1 || keyOf(gs[0]) !== fixture) {
        gameId = '';
        switchMode(false);
        toggle.disabled = true;
        fixture = '';
      }
    },
    bind(list) {
      if (list.length !== 1) return;
      const { g, capacity, rows } = list[0],
        same = fixture === keyOf(g);
      fixture = keyOf(g);
      tipOff = g.date;
      gameId = String(capacity?.gameId || rows.find((r) => r.game_id)?.game_id || '').trim();
      byUid.clear();
      for (const row of rows) {
        const index = seatIdx.get((row.seat_old || '').trim());
        if (index != null && row.uid) byUid.set(String(row.uid).trim(), index);
      }
      toggle.disabled = false;
      if (!same)
        switchMode(isoDay(g) === new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }));
      else if (snapshot) render(snapshot, '', true);
    },
    drawSeat(i, s, r) {
      const p = positions.get(i);
      if (!p) return false;
      ctx.beginPath();
      ctx.arc(s[0], s[1], Math.max(r, 3 / k), 0, Math.PI * 2);
      if (p.status === 'absent') {
        ctx.strokeStyle = colors.absent;
        ctx.lineWidth = 1.3 / k;
        ctx.stroke();
      } else {
        ctx.fillStyle = colors[p.status];
        ctx.fill();
      }
      return true;
    },
    drawHighlights(ctx, radius) {
      if(roomSeats.size) {
        ctx.save();
        ctx.strokeStyle='rgba(154,225,255,.8)';
        ctx.lineWidth=1.6/k;
        ctx.beginPath();
        for(const index of roomSeats){
          const [x,y]=seats[index], ring=radius+1.8/k;
          ctx.moveTo(x+ring,y);ctx.arc(x,y,ring,0,2*Math.PI);
        }
        ctx.stroke();ctx.restore();
      }
      pulse.hidden = highlight < 0;
      if(highlight>=0){
        const [x,y]=seats[highlight];
        pulse.style.left=`${tx+k*x}px`;
        pulse.style.top=`${ty+k*y}px`;
        pulse.style.width=pulse.style.height=`${Math.max(21,2*k*radius+12)}px`;
      }
    },
    get active() {
      return active;
    },
    get highlight() {
      return highlight;
    },
    clearHighlight() {
      highlight = -1;
    },
    tooltip(i, rows) {
      if (occ[i] || assignments.has(i)) {
        // Company-only or unavailable lists cannot establish a negative assignment.
        const canCheck = Object.values(snapshot?.rooms || {}).some(room => Array.isArray(room.listed?.people));
        rows.push(['VIP:', assignments.get(i) ?? (canCheck ? 'No' : '—')]);
      }
      const p = positions.get(i);
      if (!p) return;
      const status = assignments.get(i) === 'Skybox' && p.status === 'absent' ? noScanner
        : snapshot?.closed ? (p.status === 'absent' ? missed : attended) : states[p.status];
      rows.push(
        [text('Status', 'Stato', 'Estado'), status],
        [text('Arrival', 'Arrivo', 'Llegada'), clock(p.arrival)],
        [text('VIP room', 'Sala VIP', 'Sala VIP'), p.room ? `${p.room} · ${clock(p.since)}` : '—'],
        [text('VIP entries', 'Ingressi VIP', 'Entradas VIP'), p.entries],
      );
    },
  };
}
