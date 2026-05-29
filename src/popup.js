const DEFAULTS = { prefs: '', apiKey: '', model: 'gemini-3.1-flash-lite', delay: 2000 };
const $ = (id) => document.getElementById(id);

async function activeBooTab() {
  const tabs = await browser.tabs.query({ active: true, currentWindow: true });
  return tabs[0];
}

async function load() {
  const s = await browser.storage.local.get(DEFAULTS);
  $('prefs').value = s.prefs;
  $('apiKey').value = s.apiKey;
  $('model').value = s.model;
  $('delay').value = s.delay;
}

function persist() {
  browser.storage.local.set({
    prefs: $('prefs').value,
    apiKey: $('apiKey').value,
    model: $('model').value || DEFAULTS.model,
    delay: Math.max(1500, parseInt($('delay').value, 10) || DEFAULTS.delay),
  });
}

['prefs', 'apiKey', 'model', 'delay'].forEach((id) =>
  $(id).addEventListener('change', persist)
);

$('startBtn').addEventListener('click', async () => {
  persist();
  if (!$('apiKey').value) { renderStatus('error', 'Enter your Gemini API key first.'); return; }
  if (!$('prefs').value.trim()) { renderStatus('error', 'Enter your preferences first.'); return; }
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
  const { status, statusDetail, log } = await browser.storage.local.get(
    { status: 'idle', statusDetail: '', log: [] }
  );
  renderStatus(status, statusDetail || status);
  renderLog(log);
}

browser.storage.onChanged.addListener(refresh);
load();
refresh();
