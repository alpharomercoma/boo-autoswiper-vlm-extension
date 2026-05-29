// Floating in-page controller, isolated in a Shadow DOM so Boo's CSS can't reach
// it (and ours can't leak out). Minimal, professional, fixed bottom-right.

const CSS = `
:host { all: initial; }
.aw-card {
  position: fixed; bottom: 16px; left: 16px; width: 224px;
  background: #0f172a; color: #e2e8f0;
  font: 13px/1.4 -apple-system, "Segoe UI", Roboto, sans-serif;
  border: 1px solid #1e293b; border-radius: 12px;
  box-shadow: 0 8px 30px rgba(0,0,0,.35);
  z-index: 2147483647; overflow: hidden; user-select: none;
}
.aw-head { display: flex; align-items: center; justify-content: space-between; padding: 10px 12px; cursor: move; }
.aw-title { display: flex; align-items: center; gap: 8px; font-weight: 600; font-size: 12px; letter-spacing: .02em; }
.aw-dot { width: 8px; height: 8px; border-radius: 50%; background: #64748b; transition: background .2s, box-shadow .2s; }
.aw-card.aw-on .aw-dot { background: #22c55e; box-shadow: 0 0 0 3px rgba(34,197,94,.2); }
.aw-actions { display: flex; gap: 4px; }
.aw-icon { background: none; border: 0; color: #94a3b8; cursor: pointer; padding: 3px 5px; font-size: 13px; line-height: 1; border-radius: 5px; }
.aw-icon:hover { color: #e2e8f0; background: #1e293b; }
.aw-body { padding: 0 12px 10px; }
.aw-status { font-size: 11px; color: #94a3b8; min-height: 14px; margin-bottom: 8px; }
.aw-counts { display: flex; gap: 8px; }
.aw-count { flex: 1; background: #1e293b; border-radius: 8px; padding: 8px 6px; text-align: center; }
.aw-count .v { font-size: 18px; font-weight: 700; }
.aw-count .l { font-size: 9px; color: #94a3b8; text-transform: uppercase; letter-spacing: .05em; margin-top: 2px; }
.aw-count.like .v { color: #34d399; }
.aw-count.pass .v { color: #cbd5e1; }
.aw-sub { font-size: 10px; color: #64748b; margin-top: 8px; text-align: center; }
.aw-foot { padding: 0 12px 12px; }
.aw-toggle { width: 100%; padding: 9px; border: 0; border-radius: 8px; font-weight: 600; font-size: 13px; cursor: pointer; background: #2563eb; color: #fff; transition: background .15s; }
.aw-toggle:hover { background: #1d4ed8; }
.aw-card.aw-on .aw-toggle { background: #dc2626; }
.aw-card.aw-on .aw-toggle:hover { background: #b91c1c; }
.aw-card.aw-collapsed .aw-body, .aw-card.aw-collapsed .aw-foot { display: none; }
.aw-card.aw-collapsed { width: 150px; }
`;

const HTML = `
<div class="aw-card">
  <div class="aw-head">
    <div class="aw-title"><span class="aw-dot"></span><span>Auto-Swiper</span></div>
    <div class="aw-actions">
      <button class="aw-icon aw-settings" title="Settings &amp; analytics">&#9881;</button>
      <button class="aw-icon aw-collapse" title="Collapse">&#9662;</button>
    </div>
  </div>
  <div class="aw-body">
    <div class="aw-status">Idle</div>
    <div class="aw-counts">
      <div class="aw-count like"><div class="v" data-likes>0</div><div class="l">Likes</div></div>
      <div class="aw-count pass"><div class="v" data-passes>0</div><div class="l">Passes</div></div>
    </div>
    <div class="aw-sub" data-sub></div>
  </div>
  <div class="aw-foot"><button class="aw-toggle">Start</button></div>
</div>`;

let els = null;

export function mountWidget({ onToggle, onOpenSettings }) {
  if (els) return els;
  const host = document.createElement('div');
  host.id = 'boo-autoswiper-host';
  const root = host.attachShadow({ mode: 'open' });
  // CSS/HTML are static constants (no untrusted data) — safe to set directly.
  root.innerHTML = `<style>${CSS}</style>${HTML}`;
  (document.body || document.documentElement).appendChild(host);

  els = {
    card: root.querySelector('.aw-card'),
    status: root.querySelector('.aw-status'),
    likes: root.querySelector('[data-likes]'),
    passes: root.querySelector('[data-passes]'),
    sub: root.querySelector('[data-sub]'),
    toggle: root.querySelector('.aw-toggle'),
  };

  els.toggle.addEventListener('click', () => onToggle && onToggle());
  root.querySelector('.aw-settings').addEventListener('click', () => onOpenSettings && onOpenSettings());
  root.querySelector('.aw-collapse').addEventListener('click', () =>
    els.card.classList.toggle('aw-collapsed')
  );

  makeDraggable(els.card, root.querySelector('.aw-head'));
  restorePosition(els.card);
  return els;
}

// Drag by the header; clamp to the viewport; persist the position.
function makeDraggable(card, handle) {
  let dragging = false, startX = 0, startY = 0, baseLeft = 0, baseTop = 0;

  handle.addEventListener('mousedown', (e) => {
    if (e.target.closest('.aw-icon')) return; // let the buttons work
    const rect = card.getBoundingClientRect();
    baseLeft = rect.left; baseTop = rect.top;
    startX = e.clientX; startY = e.clientY;
    card.style.left = baseLeft + 'px';
    card.style.top = baseTop + 'px';
    card.style.right = 'auto';
    card.style.bottom = 'auto';
    dragging = true;
    e.preventDefault();
  });

  window.addEventListener('mousemove', (e) => {
    if (!dragging) return;
    const left = clamp(baseLeft + (e.clientX - startX), 0, window.innerWidth - card.offsetWidth);
    const top = clamp(baseTop + (e.clientY - startY), 0, window.innerHeight - card.offsetHeight);
    card.style.left = left + 'px';
    card.style.top = top + 'px';
  }, true);

  window.addEventListener('mouseup', () => {
    if (!dragging) return;
    dragging = false;
    browser.storage.local.set({
      widgetPos: { left: parseInt(card.style.left, 10), top: parseInt(card.style.top, 10) },
    });
  }, true);
}

function clamp(v, min, max) { return Math.max(min, Math.min(max, v)); }

function restorePosition(card) {
  browser.storage.local.get({ widgetPos: null }).then(({ widgetPos }) => {
    if (!widgetPos) return;
    card.style.left = clamp(widgetPos.left, 0, window.innerWidth - 60) + 'px';
    card.style.top = clamp(widgetPos.top, 0, window.innerHeight - 40) + 'px';
    card.style.right = 'auto';
    card.style.bottom = 'auto';
  });
}

export function renderWidget(state) {
  if (!els) return;
  const running = !!state.running;
  els.card.classList.toggle('aw-on', running);
  els.status.textContent = state.statusDetail || state.status || (running ? 'Running' : 'Idle');
  els.likes.textContent = state.sessionLikes || 0;
  els.passes.textContent = state.sessionPasses || 0;
  els.toggle.textContent = running ? 'Stop' : 'Start';
  const lt = state.lifetime || { likes: 0, passes: 0 };
  els.sub.textContent = `Lifetime: ${lt.likes} likes · ${lt.passes} passes`;
}
