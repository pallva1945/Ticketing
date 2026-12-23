// Expand the existing map in place: never navigate, move or recreate the iframe.
(() => {
  const button = document.getElementById('screenToggle');
  const root = document.documentElement;
  const frame = window.frameElement;
  const host = frame?.ownerDocument;
  const labels = {
    en: ['Full screen', 'Exit full screen'],
    it: ['Schermo intero', 'Esci da schermo intero'],
    es: ['Pantalla completa', 'Salir de pantalla completa'],
  }[LANG];
  let expanded = false, restoreFallback, lock, requesting = false;

  async function keepAwake() {
    if (!expanded || document.hidden || lock || requesting || !navigator.wakeLock) return;
    requesting = true;
    try {
      const sentinel = await navigator.wakeLock.request('screen');
      if (!expanded || document.hidden) await sentinel.release();
      else {
        lock = sentinel;
        sentinel.addEventListener('release', () => { if (lock === sentinel) lock = null; });
      }
    } catch { /* Device policy and low battery may prevent wake locks. */ }
    finally { requesting = false; }
  }
  function releaseLock() {
    lock?.release().catch(() => {});
    lock = null;
  }
  function update() {
    expanded = !!(document.fullscreenElement || restoreFallback);
    root.classList.toggle('arenaTV', expanded);
    const label = labels[Number(expanded)];
    button.title = button.querySelector('span').textContent = label;
    button.setAttribute('aria-label', label);
    button.querySelector('path').setAttribute('d', expanded
      ? 'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5'
      : 'M8 3H3v5m13-5h5v5M3 16v5h5m13-5v5h-5');
    if (expanded) keepAwake(); else releaseLock();
    // ResizeObserver handles viewport changes; also refit if only the TV panels changed size.
    requestAnimationFrame(() => { viewportWidth = 0; resize(); });
  }
  function fallback() {
    const target = frame || root;
    const previous = target.style.cssText;
    const overflow = host?.documentElement.style.overflow;
    if (host) host.documentElement.style.overflow = 'hidden';
    target.style.cssText += ';position:fixed!important;inset:0!important;margin:0!important;padding:0!important;width:100%!important;height:100%!important;max-width:none!important;max-height:none!important;border-radius:0!important;z-index:2147483647!important';
    // Top layer avoids clipping by transformed or scrolling portal ancestors.
    if (frame?.showPopover) {
      frame.setAttribute('popover', 'manual');
      try { frame.showPopover(); } catch { frame.removeAttribute('popover'); }
    }
    restoreFallback = () => {
      frame?.removeAttribute('popover');
      target.style.cssText = previous;
      if (host) host.documentElement.style.overflow = overflow;
      restoreFallback = undefined;
    };
    update();
  }
  function exit() {
    if (restoreFallback) { restoreFallback(); update(); }
    else if (document.fullscreenElement) document.exitFullscreen().catch(update);
  }
  button.onclick = async () => {
    if (expanded) return exit();
    if (!document.fullscreenEnabled || !root.requestFullscreen) return fallback();
    try { await root.requestFullscreen(); } catch { fallback(); }
  };
  function escape(event) {
    if (!expanded || event.key !== 'Escape') return;
    event.preventDefault();
    event.stopImmediatePropagation(); // Escape exits TV mode, not the open room.
    exit();
  }
  document.addEventListener('fullscreenchange', update);
  document.addEventListener('visibilitychange', keepAwake);
  document.addEventListener('keydown', escape, true);
  host?.addEventListener('keydown', escape, true);
  window.addEventListener('pagehide', () => {
    restoreFallback?.();
    releaseLock();
    host?.removeEventListener('keydown', escape, true);
  });
  button.title = button.querySelector('span').textContent = labels[0];
  button.setAttribute('aria-label', labels[0]);
})();
