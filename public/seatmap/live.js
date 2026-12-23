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
  const colors = { absent: '#8999b9', arena: '#55d9ff', in: '#c296ff' };
  const totals = {
    inVip: states.in,
    inArena: states.arena,
    notArrived: states.absent,
    expected: text('Expected', 'Attesi', 'Esperados'),
  };
  const byUid = new Map(),
    positions = new Map();
  let fixture = '',
    gameId = '',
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
  function appendList(group, inside) {
    for (const p of group.people || []) {
      const i = seatFor(p),
        item = el('button', 'livePerson');
      item.disabled = i == null || unavailable.has(i) || (active && !positions.has(i));
      item.append(
        el('strong', null, p.name || '—'),
        el('small', null, p.company || '—'),
        el('small', null, p.seat || '—'),
      );
      if (active)
        item.append(
          el(
            'small',
            'personState',
            inside
              ? `${states.in} · ${clock(p.enteredAt)}`
              : p.room
                ? `${p.room} · ${clock(p.enteredAt)}`
                : states[p.status],
          ),
        );
      item.onclick = () => {
        highlight = i;
        hover = -1;
        showTip(-1);
        draw();
      };
      directory.append(item);
    }
    for (const p of group.companies || []) {
      const line = el('p', 'liveRow', p.company || '—');
      line.append(el('b', null, p.count));
      directory.append(line);
    }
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
      return { company: row.company, count };
    }).filter(row => row.count).sort((a,b) => b.count - a.count);
    return { companies, count: companies.reduce((n,row) => n + row.count, 0) };
  }
  function statusButtons(name, counts) {
    const bar = el('div', 'presenceFilters');
    for (const [status, label] of Object.entries(labels)) {
      const button = el('button', null, `${label} (${counts[status]})`);
      button.type = 'button';
      button.setAttribute('aria-pressed', String(status === 'all' ? !filters.size : filters.has(status)));
      button.onclick = () => {
        if (status === 'all') filters.clear();
        else if (!filters.delete(status)) filters.add(status);
        open(name, true);
      };
      bar.append(button);
    }
    return bar;
  }
  function open(name, resetScroll = false) {
    const room = snapshot?.rooms[name];
    if (!room) return;
    const counts = { all: room.count + (room.remaining?.count || 0), in: 0, arena: 0, absent: 0 };
    const group = active ? filteredGroup(room, counts) : room.listed;
    const remaining = active && room.remaining ? filteredGroup(room.remaining, counts) : null;
    if (!group) return;
    roomSeats.clear();
    for (const person of [...(group.people || []), ...(remaining?.people || [])]) {
      const seat = seatFor(person);
      if (seat != null && !unavailable.has(seat) && (!active || positions.has(seat))) roomSeats.add(seat);
    }
    if (name !== selected || !roomSeats.has(highlight)) highlight = -1;
    const chipScroll = directory.querySelectorAll('.presenceFilters')[0]?.scrollLeft || 0;
    const scroll = !resetScroll && selected === name ? directory.scrollTop : 0;
    selected = name;
    directory.hidden = false;
    const shown = group.count + (remaining?.count || 0);
    const header = el('div', 'liveHeader', name + ' · ' + shown),
      exit = el('button', null, '×');
    exit.setAttribute('aria-label', text('Close', 'Chiudi', 'Cerrar'));
    exit.onclick = close;
    header.append(exit);
    directory.replaceChildren(header);
    if (active) {
      const chips = statusButtons(name, counts);
      directory.append(chips);
      chips.scrollLeft = chipScroll;
    }
    if (!shown) directory.append(el('p', null, active
      ? text('No matching guests', 'Nessun ospite corrispondente', 'Sin coincidencias')
      : text('No guests listed', 'Lista vuota', 'Lista vacía')));
    appendList(group, true);
    if (remaining?.count) {
      directory.append(el('h4', null,
        text('Listed, not inside', 'In lista, fuori sala', 'En lista, fuera de sala') + ' · ' + remaining.count));
      appendList(remaining, false);
    }
    directory.scrollTop = scroll;
    draw();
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
    const line = el('span', null, label),
      dot = el('i');
    dot.style.borderColor = colors[status];
    if (status !== 'absent') dot.style.background = colors[status];
    line.prepend(dot);
    $('liveKey').append(line);
  }
  function render(value, message = '') {
    snapshot = value;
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
      const i = seatFor(p);
      if (i != null && !unavailable.has(i)) positions.set(i, p);
    }
    if (value && !assignments.has(highlight) && !positions.has(highlight)) highlight = -1;
    $('premiumMessage').textContent =
      message ||
      (!value
        ? T('cargando…')
        : active
          ? text('Inside / on the list', 'Presenti / in lista', 'Dentro / en lista')
          : onList);
    const age = value?.lastScanAt
      ? (Date.parse(value.generatedAt) - Date.parse(value.lastScanAt)) / 60000
      : null;
    stamp.textContent = value
      ? `${text('updated', 'aggiornato', 'actualizado')} ${clock(value.generatedAt)}`
      : message
        ? ''
        : T('cargando…');
    notice.textContent =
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
            : '');
    notice.hidden = !notice.textContent;
    $('liveKey').hidden = !value?.seats;
    $('liveTotals').replaceChildren(
      ...Object.entries(totals).map(([key, label]) => {
        const line = el('div', 'liveRow', label);
        line.append(el('b', null, value?.totals?.[key] ?? '—'));
        return line;
      }),
    );
    buttons.forEach((b, i) => {
      const group = value?.rooms[rooms[i]];
      const premium = premiumButtons.get(rooms[i]);
      premium.disabled = b.disabled = !group;
      premium.children[1].textContent = group
        ? active
          ? `${group.inside} / ${group.expected}`
          : group.expected
        : '—';
      b.children[1].textContent = group ? (active ? group.inside : group.expected) : '—';
      b.children[2].textContent = group
        ? active
          ? text(
              `of ${group.expected} on the list`,
              `su ${group.expected} in lista`,
              `de ${group.expected} en lista`,
            )
          : onList
        : '—';
    });
    if (!value && (message || !gameId)) close();
    else if (value && selected) open(selected);
    else draw();
    if (tip.style.display === 'block') showTip(hover >= 0 ? hover : pinned, ...lastPointer);
  }
  async function refresh() {
    if (controller || !gameId) return;
    const request = new AbortController();
    controller = request;
    try {
      const r = await fetch(
        '/api/hospitality/live?' +
          new URLSearchParams({ game_id: gameId, ...(active ? {} : { mode: 'list' }) }),
        {
          credentials: 'include',
          cache: 'no-store',
          signal: request.signal,
        },
      );
      const value = await r.json().catch(() => null);
      if (request.signal.aborted) return;
      if (r.ok && value?.success && value.game?.id === gameId) render(value);
      else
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
      if (!request.signal.aborted) render(null, unavailableText);
    } finally {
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
      gameId = String(capacity?.gameId || rows.find((r) => r.game_id)?.game_id || '').trim();
      byUid.clear();
      for (const row of rows) {
        const index = seatIdx.get((row.seat_old || '').trim());
        if (index != null && row.uid) byUid.set(String(row.uid).trim(), index);
      }
      toggle.disabled = false;
      if (!same)
        switchMode(isoDay(g) === new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }));
      else if (active && snapshot) render(snapshot);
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
      rows.push(
        [text('Status', 'Stato', 'Estado'), states[p.status]],
        [text('Arrival', 'Arrivo', 'Llegada'), clock(p.arrival)],
        [text('VIP room', 'Sala VIP', 'Sala VIP'), p.room ? `${p.room} · ${clock(p.since)}` : '—'],
        [text('VIP entries', 'Ingressi VIP', 'Entradas VIP'), p.entries],
      );
    },
  };
}
