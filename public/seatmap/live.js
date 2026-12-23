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
  function close() {
    clearTimeout(hoverTimer);
    selected = '';
    directory.hidden = true;
    directory.replaceChildren();
  }
  function open(name) {
    if (!snapshot) return;
    const group = snapshot.rooms[name],
      scroll = selected === name ? directory.scrollTop : 0;
    selected = name;
    directory.hidden = false;
    const header = el('div', 'liveHeader', name + ' · ' + group.inside),
      exit = el('button', null, '×');
    exit.setAttribute('aria-label', text('Close', 'Chiudi', 'Cerrar'));
    exit.onclick = close;
    header.append(exit);
    directory.replaceChildren(header);
    if (!group.count)
      directory.append(el('p', null, text('No guests inside', 'Nessun ospite presente', 'Sin invitados')));
    for (const p of group.people || []) {
      const i = seatFor(p),
        item = el('button', 'livePerson');
      item.disabled = i == null || !positions.has(i);
      item.append(
        el('strong', null, p.name || '—'),
        el('small', null, p.company || '—'),
        el('small', null, `${p.seat || '—'} · ${clock(p.enteredAt)}`),
      );
      item.onclick = () => {
        highlight = i;
        hover = -1;
        showTip(-1);
        if (window.innerWidth < 880) close();
        fit(boxOf([i]));
      };
      directory.append(item);
    }
    for (const p of group.companies || []) {
      const line = el('p', 'liveRow', p.company || '—');
      line.append(el('b', null, p.count));
      directory.append(line);
    }
    directory.scrollTop = scroll;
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
    for (const p of value?.seats || []) {
      const i = seatFor(p);
      if (i != null && !unavailable.has(i)) positions.set(i, p);
    }
    if (!positions.has(highlight)) highlight = -1;
    const age = value?.lastScanAt
      ? (Date.parse(value.generatedAt) - Date.parse(value.lastScanAt)) / 60000
      : null;
    stamp.textContent = value
      ? `Live · ${text('updated', 'aggiornato', 'actualizado')} ${clock(value.generatedAt)}`
      : message
        ? 'Live'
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
        line.append(el('b', null, value?.totals[key] ?? '—'));
        return line;
      }),
    );
    buttons.forEach((b, i) => {
      const group = value?.rooms[rooms[i]];
      b.disabled = !group;
      b.children[1].textContent = group?.inside ?? '—';
      b.children[2].textContent = group
        ? text(
            `of ${group.expected} expected`,
            `su ${group.expected} attesi`,
            `de ${group.expected} previstos`,
          )
        : '—';
    });
    if (!value) close();
    else if (selected) open(selected);
    draw();
    if (tip.style.display === 'block') showTip(hover >= 0 ? hover : pinned, ...lastPointer);
  }
  async function refresh() {
    if (controller || !gameId || !active) return;
    const request = new AbortController();
    controller = request;
    try {
      const r = await fetch('/api/hospitality/live?' + new URLSearchParams({ game_id: gameId }), {
        credentials: 'include',
        cache: 'no-store',
        signal: request.signal,
      });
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
                    'No scans yet for this game',
                    'Nessuna scansione per questa partita',
                    'Sin escaneos para este partido',
                  )
                : text('Live unavailable', 'Live non disponibile', 'Live no disponible')),
        );
    } catch {
      if (!request.signal.aborted)
        render(null, text('Live unavailable', 'Live non disponibile', 'Live no disponible'));
    } finally {
      if (controller === request) controller = null;
    }
  }
  function switchMode(on) {
    active = on;
    clearInterval(timer);
    controller?.abort();
    controller = null;
    toggle.checked = on;
    panel.hidden = !on;
    document.body.classList.toggle('isLive', on);
    positions.clear();
    snapshot = null;
    highlight = -1;
    close();
    showTip(-1);
    resize();
    if (on) {
      render(null);
      if (gameId) {
        refresh();
        timer = setInterval(refresh, 10000);
      } else render(null, text('No game ID available', 'Game ID non disponibile', 'Sin Game ID'));
    }
  }
  toggle.onchange = () => switchMode(toggle.checked);
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') close();
  });
  return {
    loading(gs) {
      if (gs.length !== 1 || keyOf(gs[0]) !== fixture) {
        if (active) switchMode(false);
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
      if (!same && isoDay(g) === new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Rome' }))
        switchMode(true);
      else if (active) switchMode(true);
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
      const p = positions.get(i);
      if (!p) return;
      rows.push(
        ['Live', states[p.status]],
        [text('Arrival', 'Arrivo', 'Llegada'), clock(p.arrival)],
        [text('VIP room', 'Sala VIP', 'Sala VIP'), p.room ? `${p.room} · ${clock(p.since)}` : '—'],
        [text('VIP entries', 'Ingressi VIP', 'Entradas VIP'), p.entries],
      );
    },
  };
}
