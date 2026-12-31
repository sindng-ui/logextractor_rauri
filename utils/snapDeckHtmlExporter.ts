export interface HtmlSlidePayload {
  title: string;
  note?: string;
  afterDataUrl: string;
  beforeDataUrl?: string;
  beforeLabel?: string;
  afterLabel?: string;
  initialSplit?: number;
  width: number;
  height: number;
}

export function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function safeJsonForScript(obj: unknown): string {
  return JSON.stringify(obj)
    .replace(/<\//g, '<\\/')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

/**
 * Generates a 100% self-contained, Zero-Blur, offline interactive HTML slideshow file.
 * Supports keyboard navigation, F fullscreen, G grid overview, B blackout, L laser pointer,
 * Ctrl+Wheel/+/-/0 zoom & pan, 2s auto-hide HUD, and interactive Before/After curtain dragging.
 */
export function generateStandaloneSlideshowHtml(
  deckTitle: string,
  slides: HtmlSlidePayload[]
): string {
  const safeTitle = escapeHtml(deckTitle || 'Snap Studio Presentation');
  const payloadJson = safeJsonForScript({ title: deckTitle, slides });

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0" />
<title>${safeTitle}</title>
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 100%; height: 100%; overflow: hidden; background: #05070e; color: #f8fafc; font-family: "Segoe UI", system-ui, -apple-system, sans-serif; user-select: none; }
  #progress { position: fixed; top: 0; left: 0; right: 0; height: 3px; background: #0f172a; z-index: 40; }
  #progress-bar { height: 100%; width: 0%; background: #6366f1; transition: width 150ms ease; }
  #stage { position: fixed; inset: 0; display: flex; align-items: center; justify-content: center; overflow: hidden; }
  #viewport { position: relative; transform-origin: center center; display: flex; align-items: center; justify-content: center; }
  #slide-wrap { position: relative; display: inline-block; max-width: calc(100vw - 40px); max-height: calc(100vh - 40px); }
  #after-img { display: block; max-width: calc(100vw - 40px); max-height: calc(100vh - 40px); object-fit: contain; pointer-events: none; }
  #before-wrap { position: absolute; inset: 0; overflow: hidden; display: none; pointer-events: none; }
  #before-img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: contain; background: #080d1a; }
  #divider { position: absolute; top: 0; bottom: 0; width: 2px; background: #f8fafc; box-shadow: 0 0 0 1px rgba(2,6,23,0.8); display: none; cursor: ew-resize; z-index: 15; }
  #divider-handle { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 34px; height: 34px; border-radius: 999px; background: #0f172a; border: 2px solid #f8fafc; color: #f8fafc; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 700; }
  .cmp-badge { position: absolute; top: 12px; padding: 4px 10px; border-radius: 6px; background: rgba(8,13,26,0.92); font-size: 11px; font-weight: 700; letter-spacing: 0.04em; display: none; pointer-events: none; z-index: 16; }
  #badge-before { left: 12px; border: 1px solid rgba(244,63,94,0.8); color: #fecdd3; }
  #badge-after { right: 12px; border: 1px solid rgba(16,185,129,0.8); color: #a7f3d0; }
  #caption { position: fixed; bottom: 20px; left: 20px; z-index: 30; max-width: 440px; padding: 6px 12px; border-radius: 10px; background: rgba(13,20,36,0.94); border: 1px solid #334155; font-size: 12px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #hud { position: fixed; bottom: 16px; left: 50%; transform: translateX(-50%); z-index: 35; height: 40px; padding: 0 10px; border-radius: 14px; background: rgba(13,20,36,0.95); border: 1px solid #334155; display: flex; align-items: center; gap: 6px; transition: opacity 200ms ease; }
  #hud.hidden { opacity: 0; pointer-events: none; }
  .btn { height: 28px; min-width: 28px; padding: 0 8px; border-radius: 8px; border: 1px solid transparent; background: transparent; color: #e2e8f0; font-size: 12px; font-weight: 600; cursor: pointer; display: inline-flex; align-items: center; justify-content: center; }
  .btn:hover { background: #1e293b; }
  .btn.active { background: #4f46e5; color: #fff; }
  .sep { width: 1px; height: 18px; background: #334155; margin: 0 2px; }
  #counter { font-family: ui-monospace, Consolas, monospace; font-size: 12px; font-weight: 700; padding: 0 6px; }
  #blackout { position: fixed; inset: 0; background: #000; z-index: 60; display: none; align-items: flex-end; justify-content: center; padding-bottom: 24px; color: #334155; font-size: 11px; font-family: monospace; }
  #overview { position: fixed; inset: 0; background: rgba(5,8,17,0.96); z-index: 70; display: none; flex-direction: column; }
  #overview-head { height: 52px; padding: 0 24px; border-bottom: 1px solid #1e293b; display: flex; align-items: center; justify-content: space-between; }
  #overview-grid { flex: 1; overflow-y: auto; padding: 24px; display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 16px; align-content: start; }
  .ov-card { border-radius: 12px; background: #0d1424; border: 1px solid #1e293b; overflow: hidden; cursor: pointer; text-align: left; }
  .ov-card.active { border-color: #818cf8; }
  .ov-card img { width: 100%; height: 124px; object-fit: contain; background: #020617; display: block; }
  .ov-meta { padding: 8px 10px; font-size: 12px; color: #e2e8f0; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  #laser { position: fixed; width: 14px; height: 14px; border-radius: 999px; background: #f43f5e; border: 2px solid #fff; pointer-events: none; z-index: 50; display: none; transform: translate(-50%, -50%); }
</style>
</head>
<body>
<div id="progress"><div id="progress-bar"></div></div>
<div id="stage">
  <div id="viewport">
    <div id="slide-wrap">
      <img id="after-img" alt="Slide" />
      <div id="before-wrap"><img id="before-img" alt="Before" /></div>
      <div id="divider"><div id="divider-handle">&harr;</div></div>
      <div id="badge-before" class="cmp-badge">BEFORE</div>
      <div id="badge-after" class="cmp-badge">AFTER</div>
    </div>
  </div>
</div>
<div id="caption"></div>
<div id="hud">
  <button class="btn" id="btn-prev" title="Previous (&larr;)">&larr;</button>
  <span id="counter">1 / 1</span>
  <button class="btn" id="btn-next" title="Next (&rarr; / Space)">&rarr;</button>
  <span class="sep"></span>
  <button class="btn" id="btn-laser" title="Laser Pointer (L)">Laser</button>
  <button class="btn" id="btn-grid" title="Overview Grid (G)">Grid</button>
  <button class="btn" id="btn-black" title="Black Screen (B)">Black</button>
  <button class="btn" id="btn-zoom" title="Reset Zoom (0)">100%</button>
  <button class="btn" id="btn-fs" title="Fullscreen (F)">Full</button>
</div>
<div id="blackout">Black screen &middot; Press B or Esc to resume</div>
<div id="overview">
  <div id="overview-head">
    <strong>${safeTitle}</strong>
    <button class="btn" id="btn-ov-close">Close (G / Esc)</button>
  </div>
  <div id="overview-grid"></div>
</div>
<div id="laser"></div>
<script>
(function () {
  var DATA = ${payloadJson};
  var slides = DATA.slides || [];
  var idx = 0, zoom = 1, panX = 0, panY = 0, split = 0.5;
  var laserOn = false, blackout = false, overview = false, draggingSplit = false, panning = false;
  var panStart = { x: 0, y: 0, px: 0, py: 0 }, hudTimer = null;

  var afterImg = document.getElementById('after-img');
  var beforeWrap = document.getElementById('before-wrap');
  var beforeImg = document.getElementById('before-img');
  var divider = document.getElementById('divider');
  var badgeBefore = document.getElementById('badge-before');
  var badgeAfter = document.getElementById('badge-after');
  var slideWrap = document.getElementById('slide-wrap');
  var viewport = document.getElementById('viewport');
  var captionEl = document.getElementById('caption');
  var counterEl = document.getElementById('counter');
  var progressBar = document.getElementById('progress-bar');
  var hud = document.getElementById('hud');
  var blackoutEl = document.getElementById('blackout');
  var overviewEl = document.getElementById('overview');
  var overviewGrid = document.getElementById('overview-grid');
  var laserEl = document.getElementById('laser');
  var zoomBtn = document.getElementById('btn-zoom');
  var laserBtn = document.getElementById('btn-laser');

  function applyTransform() {
    viewport.style.transform = 'translate(' + panX + 'px,' + panY + 'px) scale(' + zoom + ')';
    zoomBtn.textContent = Math.round(zoom * 100) + '%';
  }
  function applySplit(r) {
    split = Math.min(0.95, Math.max(0.05, r));
    var pct = (split * 100).toFixed(2) + '%';
    beforeWrap.style.clipPath = 'inset(0 ' + (100 - split * 100).toFixed(2) + '% 0 0)';
    divider.style.left = pct;
  }
  function render() {
    if (!slides.length) return;
    var s = slides[idx];
    zoom = 1; panX = 0; panY = 0; applyTransform();
    afterImg.src = s.afterDataUrl;
    counterEl.textContent = (idx + 1) + ' / ' + slides.length;
    progressBar.style.width = (((idx + 1) / slides.length) * 100) + '%';
    captionEl.textContent = s.title ? (String(idx + 1).padStart(2, '0') + '  ' + s.title) : '';
    captionEl.style.display = s.title ? 'block' : 'none';
    if (s.beforeDataUrl) {
      beforeImg.src = s.beforeDataUrl;
      beforeWrap.style.display = 'block';
      divider.style.display = 'block';
      badgeBefore.style.display = 'block';
      badgeAfter.style.display = 'block';
      badgeBefore.textContent = s.beforeLabel || 'BEFORE';
      badgeAfter.textContent = s.afterLabel || 'AFTER';
      applySplit(typeof s.initialSplit === 'number' ? s.initialSplit : 0.5);
    } else {
      beforeWrap.style.display = 'none';
      divider.style.display = 'none';
      badgeBefore.style.display = 'none';
      badgeAfter.style.display = 'none';
    }
  }
  function showHud() {
    hud.classList.remove('hidden');
    clearTimeout(hudTimer);
    hudTimer = setTimeout(function () { hud.classList.add('hidden'); }, 2000);
  }
  function buildOverview() {
    overviewGrid.innerHTML = '';
    slides.forEach(function (s, i) {
      var card = document.createElement('button');
      card.className = 'ov-card' + (i === idx ? ' active' : '');
      var img = document.createElement('img');
      img.src = s.afterDataUrl;
      var meta = document.createElement('div');
      meta.className = 'ov-meta';
      meta.textContent = String(i + 1).padStart(2, '0') + ' ' + (s.title || 'Slide');
      card.appendChild(img); card.appendChild(meta);
      card.onclick = function () { idx = i; overview = false; overviewEl.style.display = 'none'; render(); };
      overviewGrid.appendChild(card);
    });
  }
  function next() { if (idx < slides.length - 1) { idx++; render(); } }
  function prev() { if (idx > 0) { idx--; render(); } }
  function toggleFs() {
    if (!document.fullscreenElement) document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
    else document.exitFullscreen && document.exitFullscreen();
  }

  document.getElementById('btn-prev').onclick = prev;
  document.getElementById('btn-next').onclick = next;
  document.getElementById('btn-fs').onclick = toggleFs;
  document.getElementById('btn-black').onclick = function () { blackout = !blackout; blackoutEl.style.display = blackout ? 'flex' : 'none'; };
  blackoutEl.onclick = function () { blackout = false; blackoutEl.style.display = 'none'; };
  document.getElementById('btn-grid').onclick = function () { overview = !overview; if (overview) buildOverview(); overviewEl.style.display = overview ? 'flex' : 'none'; };
  document.getElementById('btn-ov-close').onclick = function () { overview = false; overviewEl.style.display = 'none'; };
  zoomBtn.onclick = function () { zoom = 1; panX = 0; panY = 0; applyTransform(); };
  laserBtn.onclick = function () { laserOn = !laserOn; laserBtn.classList.toggle('active', laserOn); laserEl.style.display = laserOn ? 'block' : 'none'; };

  window.addEventListener('pointerdown', function (e) {
    showHud();
    if (overview || blackout || e.target.closest('#hud')) return;
    var s = slides[idx];
    if (s && s.beforeDataUrl) {
      var rect = slideWrap.getBoundingClientRect();
      if (e.clientX >= rect.left && e.clientX <= rect.right && e.clientY >= rect.top && e.clientY <= rect.bottom) {
        draggingSplit = true;
        applySplit((e.clientX - rect.left) / Math.max(1, rect.width));
        return;
      }
    }
    if (zoom > 1) { panning = true; panStart = { x: e.clientX, y: e.clientY, px: panX, py: panY }; }
  });
  window.addEventListener('pointermove', function (e) {
    showHud();
    if (laserOn) { laserEl.style.left = e.clientX + 'px'; laserEl.style.top = e.clientY + 'px'; }
    if (draggingSplit) {
      var rect = slideWrap.getBoundingClientRect();
      applySplit((e.clientX - rect.left) / Math.max(1, rect.width));
    } else if (panning) {
      panX = panStart.px + (e.clientX - panStart.x);
      panY = panStart.py + (e.clientY - panStart.y);
      applyTransform();
    }
  });
  window.addEventListener('pointerup', function () { draggingSplit = false; panning = false; });
  window.addEventListener('wheel', function (e) {
    if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom = Math.min(5, Math.max(1, zoom + (e.deltaY < 0 ? 0.25 : -0.25))); if (zoom === 1) { panX = 0; panY = 0; } applyTransform(); return; }
    if (zoom === 1 && !overview && !blackout) { if (e.deltaY > 24) next(); else if (e.deltaY < -24) prev(); }
  }, { passive: false });
  window.addEventListener('keydown', function (e) {
    showHud();
    if (e.key === 'Escape') {
      if (overview) { overview = false; overviewEl.style.display = 'none'; }
      else if (blackout) { blackout = false; blackoutEl.style.display = 'none'; }
      else if (laserOn) { laserOn = false; laserBtn.classList.remove('active'); laserEl.style.display = 'none'; }
      return;
    }
    if (e.key === 'b' || e.key === 'B') { blackout = !blackout; blackoutEl.style.display = blackout ? 'flex' : 'none'; return; }
    if (blackout) { blackout = false; blackoutEl.style.display = 'none'; return; }
    if (e.key === 'g' || e.key === 'G') { overview = !overview; if (overview) buildOverview(); overviewEl.style.display = overview ? 'flex' : 'none'; return; }
    if (overview) return;
    if (e.key === 'f' || e.key === 'F') { toggleFs(); return; }
    if (e.key === 'l' || e.key === 'L') { laserOn = !laserOn; laserBtn.classList.toggle('active', laserOn); laserEl.style.display = laserOn ? 'block' : 'none'; return; }
    if (e.key === '0') { zoom = 1; panX = 0; panY = 0; applyTransform(); return; }
    if (e.key === '+' || e.key === '=') { zoom = Math.min(5, zoom + 0.25); applyTransform(); return; }
    if (e.key === '-') { zoom = Math.max(1, zoom - 0.25); if (zoom === 1) { panX = 0; panY = 0; } applyTransform(); return; }
    if (['ArrowRight', 'ArrowDown', ' ', 'Enter', 'PageDown'].includes(e.key)) { e.preventDefault(); next(); }
    else if (['ArrowLeft', 'ArrowUp', 'Backspace', 'PageUp'].includes(e.key)) { e.preventDefault(); prev(); }
    else if (e.key === 'Home') { idx = 0; render(); }
    else if (e.key === 'End') { idx = slides.length - 1; render(); }
  });
  render();
  showHud();
})();
</script>
</body>
</html>`;
}
