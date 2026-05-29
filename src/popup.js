const DEFAULTS = {
  prefs: '', apiKey: '', model: 'gemini-3.1-flash-lite', delay: 2000,
  limitMode: 'continuous', limitValue: 20,
};
const KNOWN_MODELS = [
  'gemini-3.5-flash', 'gemini-3.1-flash-lite', 'gemini-2.5-pro',
  'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash',
];
const $ = (id) => document.getElementById(id);

async function activeBooTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

// The model id actually in effect (dropdown value, or the custom box).
function effectiveModel() {
  return $('model').value === 'custom'
    ? ($('customModel').value.trim() || DEFAULTS.model)
    : $('model').value;
}

function syncModelUi() {
  $('customModel').hidden = $('model').value !== 'custom';
}

function syncLimitUi() {
  $('limitValue').hidden = $('limitMode').value === 'continuous';
}

async function load() {
  const s = await browser.storage.local.get(DEFAULTS);
  $('apiKey').value = s.apiKey;
  $('prefs').value = s.prefs;
  $('delay').value = s.delay;
  $('limitMode').value = s.limitMode;
  $('limitValue').value = s.limitValue;
  if (KNOWN_MODELS.includes(s.model)) {
    $('model').value = s.model;
  } else {
    $('model').value = 'custom';
    $('customModel').value = s.model;
  }
  syncModelUi();
  syncLimitUi();
}

function persist() {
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
  $(id).addEventListener('change', persist)
);
$('model').addEventListener('change', () => { syncModelUi(); persist(); });
$('limitMode').addEventListener('change', () => { syncLimitUi(); persist(); });

$('startBtn').addEventListener('click', async () => {
  persist();
  if (!$('apiKey').value) { renderStatus('error', 'Enter your Gemini API key first.'); return; }
  if (!$('prefs').value.trim()) { renderStatus('error', 'Enter your preferences first.'); return; }
  if ($('limitMode').value !== 'continuous' && !(parseInt($('limitValue').value, 10) > 0)) {
    renderStatus('error', 'Enter how many swipes / minutes to run.'); return;
  }
  const tab = await activeBooTab();
  if (!tab || !/https:\/\/boo\.world\/match/.test(tab.url || '')) {
    renderStatus('error', 'Open boo.world/match in this tab first.');
    return;
  }
  await browser.tabs.sendMessage(tab.id, { type: 'start' });
});

$('stopBtn').addEventListener('click', async () => {
  const tab = await activeBooTab();
  if (tab) await browser.tabs.sendMessage(tab.id, { type: 'stop' }).catch(() => {});
});

function renderStatus(kind, text) {
  const el = $('status');
  el.className = 'status ' + (kind || '');
  el.textContent = text;
}

function setRunningUi(running) {
  $('startBtn').disabled = !!running;
  $('startBtn').textContent = running ? '▶ Running…' : '▶ Start';
}

function renderLog(log = []) {
  const list = $('log');
  list.replaceChildren(); // clear safely
  for (const e of log) {
    // Build with textContent only — name/reason are untrusted (another user's
    // profile text + model output), so never use innerHTML here.
    const li = document.createElement('li');

    const icon = document.createElement('span');
    icon.className = e.decision === 'right' ? 'like' : 'pass';
    icon.textContent = e.decision === 'right' ? '❤️' : '✖️';

    const name = document.createElement('b');
    name.textContent = e.name || '?';

    li.append(icon, ' ', name, ` — ${e.reason || ''}`);
    list.appendChild(li);
  }
}

async function refresh() {
  const { status, statusDetail, log, running } = await browser.storage.local.get(
    { status: 'idle', statusDetail: '', log: [], running: false }
  );
  renderStatus(status, statusDetail || status);
  setRunningUi(running);
  renderLog(log);
}

browser.storage.onChanged.addListener(refresh);
load();
refresh();
