import './browser-polyfill.js';
import { emptyStats, likeRate, topEntries } from './stats.js';

const DEFAULTS = {
  prefs: '', apiKey: '', model: 'gemini-3.1-flash-lite', delay: 2000,
  limitMode: 'continuous', limitValue: 20,
};
const KNOWN_MODELS = [
  'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-pro',
  'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash',
];
const ATTRS = [
  ['mbti', 'MBTI'], ['interests', 'Interests'], ['zodiac', 'Zodiac'],
  ['ageBucket', 'Age'], ['gender', 'Gender'], ['location', 'Location'],
];
const $ = (id) => document.getElementById(id);

// ---- small DOM helpers (textContent only — no innerHTML) ----
function el(tag, props = {}, children = []) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') node.className = v;
    else if (k === 'text') node.textContent = v;
    else node.setAttribute(k, v);
  }
  for (const c of [].concat(children)) if (c) node.appendChild(c);
  return node;
}

// ---- Settings ----
function effectiveModel() {
  return $('model').value === 'custom'
    ? ($('customModel').value.trim() || DEFAULTS.model)
    : $('model').value;
}
function syncModelUi() { $('customModel').hidden = $('model').value !== 'custom'; }

async function loadSettings() {
  const s = await browser.storage.local.get(DEFAULTS);
  $('apiKey').value = s.apiKey;
  $('prefs').value = s.prefs;
  $('delay').value = s.delay;
  $('limitMode').value = s.limitMode;
  $('limitValue').value = s.limitValue;
  if (KNOWN_MODELS.includes(s.model)) { $('model').value = s.model; }
  else { $('model').value = 'custom'; $('customModel').value = s.model; }
  syncModelUi();
}
function persistSettings() {
  browser.storage.local.set({
    apiKey: $('apiKey').value,
    prefs: $('prefs').value,
    model: effectiveModel(),
    delay: Math.max(1500, parseInt($('delay').value, 10) || DEFAULTS.delay),
    limitMode: $('limitMode').value,
    limitValue: Math.max(1, parseInt($('limitValue').value, 10) || DEFAULTS.limitValue),
  });
}
['apiKey', 'prefs', 'delay', 'limitValue', 'customModel'].forEach((id) =>
  $(id).addEventListener('change', persistSettings)
);
$('model').addEventListener('change', () => { syncModelUi(); persistSettings(); });
$('limitMode').addEventListener('change', persistSettings);

$('resetBtn').addEventListener('click', async () => {
  if (!confirm('Reset all analytics and decision history? This cannot be undone.')) return;
  await browser.storage.local.set({ stats: emptyStats(), log: [] });
  renderDashboard();
});

// ---- Dashboard ----
function fmtDuration(ms) {
  const sec = Math.round((ms || 0) / 1000);
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  return `${m}m ${sec % 60}s`;
}
function fmtTime(ts) {
  const d = new Date(ts);
  return `${d.toLocaleDateString()} ${d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
}

function kvTable(target, rows) {
  target.replaceChildren();
  for (const [label, value] of rows) {
    target.appendChild(el('tr', {}, [
      el('td', { text: label }),
      el('td', { text: String(value) }),
    ]));
  }
}

function breakdownCard(label, likedObj, passedObj) {
  const colList = (obj) => {
    const entries = topEntries(obj, 5);
    if (!entries.length) return el('div', { class: 'none', text: '—' });
    return el('ul', {}, entries.map(([k, n]) =>
      el('li', {}, [el('span', { text: k }), el('span', { text: String(n) })])
    ));
  };
  return el('div', { class: 'bd' }, [
    el('h4', { text: label }),
    el('div', { class: 'cols' }, [
      el('div', { class: 'col like' }, [el('div', { class: 'hd', text: 'Liked' }), colList(likedObj)]),
      el('div', { class: 'col' }, [el('div', { class: 'hd', text: 'Passed' }), colList(passedObj)]),
    ]),
  ]);
}

async function renderDashboard() {
  const { stats, log = [] } = await browser.storage.local.get({ stats: null, log: [] });
  const s = stats || emptyStats();

  $('s-swipes').textContent = s.lifetime.swipes;
  $('s-likes').textContent = s.lifetime.likes;
  $('s-passes').textContent = s.lifetime.passes;
  $('s-rate').textContent = likeRate(s) + '%';

  kvTable($('tokens'), [
    ['Total tokens', s.tokens.total],
    ['Prompt tokens', s.tokens.prompt],
    ['Candidate tokens', s.tokens.candidates],
    ['API calls', s.tokens.calls],
  ]);
  kvTable($('errors'), [
    ['Rate limits (429)', s.errors.rateLimit],
    ['Auth errors', s.errors.auth],
    ['Parse errors', s.errors.parse],
    ['Image fetch fails', s.errors.imageFail],
    ['Other', s.errors.other],
  ]);

  const bd = $('breakdowns');
  bd.replaceChildren();
  for (const [key, label] of ATTRS) {
    bd.appendChild(breakdownCard(label, s.attributes.liked[key], s.attributes.passed[key]));
  }

  // Sessions
  const sess = $('sessions');
  sess.replaceChildren(el('tr', {}, [
    el('th', { text: 'When' }), el('th', { text: 'Duration' }), el('th', { text: 'Model' }),
    el('th', { text: 'Likes' }), el('th', { text: 'Passes' }), el('th', { text: 'Stopped' }),
  ]));
  const sessions = (s.sessions || []).slice(0, 15);
  if (!sessions.length) {
    sess.appendChild(el('tr', {}, [el('td', { colspan: '6', class: 'muted', text: 'No sessions yet.' })]));
  } else {
    for (const r of sessions) {
      sess.appendChild(el('tr', {}, [
        el('td', { text: fmtTime(r.start) }),
        el('td', { text: fmtDuration(r.durationMs) }),
        el('td', { text: r.model || '—' }),
        el('td', { text: String(r.likes) }),
        el('td', { text: String(r.passes) }),
        el('td', { text: (r.stopReason || '').replace('_', ' ') }),
      ]));
    }
  }

  // Recent decisions
  const list = $('log');
  list.replaceChildren();
  if (!log.length) {
    list.appendChild(el('li', { class: 'muted', text: 'No decisions yet.' }));
  } else {
    for (const e of log.slice(0, 50)) {
      const dot = el('span', { class: e.decision === 'right' ? 'like' : 'pass', text: e.decision === 'right' ? '● ' : '○ ' });
      const name = el('span', { class: 'name', text: (e.name || '?') + ' ' });
      const reason = el('span', { text: e.reason || '' });
      const meta = el('div', { class: 'meta', text: `${e.model || ''} · ${e.t ? fmtTime(e.t) : ''}` });
      list.appendChild(el('li', {}, [dot, name, reason, meta]));
    }
  }
}

browser.storage.onChanged.addListener(renderDashboard);
loadSettings();
renderDashboard();
