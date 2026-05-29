import './browser-polyfill.js';
import { scrapeProfile, hasProfileCard } from './scraper.js';
import { SELECTORS } from './selectors.js';
import { emptyStats, recordDecision, recordError } from './stats.js';
import { mountWidget, renderWidget } from './widget.js';

const DEFAULTS = {
  // settings
  prefs: '', apiKey: '', model: 'gemini-3.1-flash-lite', delay: 800,
  limitMode: 'continuous', limitValue: 20,
  // runtime / session state
  running: false, runOwner: null, swipeCount: 0, runDeadline: null,
  sessionStart: null, sessionLikes: 0, sessionPasses: 0,
  status: 'idle', statusDetail: '',
};

const MAX_SESSIONS = 100;
// Unique per page instance — used as a lock so only one tab drives the loop.
const INSTANCE = (self.crypto && crypto.randomUUID) ? crypto.randomUUID() : String(Date.now() + Math.random());
let loopActive = false;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function getSettings() {
  const s = await browser.storage.local.get(DEFAULTS);
  return { ...DEFAULTS, ...s };
}

async function setStatus(status, detail = '') {
  await browser.storage.local.set({ status, statusDetail: detail });
}

async function appendLog(entry) {
  const { log = [] } = await browser.storage.local.get({ log: [] });
  log.unshift(entry);
  await browser.storage.local.set({ log: log.slice(0, 200) });
}

async function updateStats(fn) {
  const { stats } = await browser.storage.local.get({ stats: null });
  const next = fn(stats || emptyStats());
  await browser.storage.local.set({ stats: next });
}

function isVisible(el) {
  if (!el || el.offsetParent === null) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && 
         rect.right > 0 && rect.bottom > 0 && 
         rect.left < window.innerWidth && rect.top < window.innerHeight;
}

function cardKey() {
  const nameEl = Array.from(document.querySelectorAll(SELECTORS.name)).find(isVisible);
  const name = nameEl?.textContent || '';
  const imgEl = Array.from(document.querySelectorAll(SELECTORS.imageUrl)).find(isVisible);
  const img = imgEl?.getAttribute('src') || '';
  return name + '|' + img;
}

function click(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.click();
  return true;
}

async function waitForNextCard(prevKey, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(50);
    if (cardKey() !== prevKey) return true;
  }
  return false;
}

// Close out the current run: archive the session into stats, clear running.
async function finalize(reason) {
  const s = await getSettings();
  if (s.sessionStart) {
    await updateStats((stats) => {
      stats.sessions = stats.sessions || [];
      stats.sessions.unshift({
        start: s.sessionStart, end: Date.now(), durationMs: Date.now() - s.sessionStart,
        likes: s.sessionLikes, passes: s.sessionPasses, model: s.model, stopReason: reason,
      });
      stats.sessions = stats.sessions.slice(0, MAX_SESSIONS);
      return stats;
    });
  }
  await browser.storage.local.set({ running: false, runOwner: null, sessionStart: null });
}

async function start() {
  const s = await getSettings();
  const runDeadline = s.limitMode === 'minutes' ? Date.now() + s.limitValue * 60000 : null;
  await browser.storage.local.set({
    running: true, runOwner: INSTANCE, swipeCount: 0,
    sessionStart: Date.now(), sessionLikes: 0, sessionPasses: 0, runDeadline,
    status: 'running', statusDetail: 'Starting…',
  });
  runLoop();
}

async function stop(reason = 'user') {
  await finalize(reason);
}

async function runLoop() {
  if (loopActive) return;
  loopActive = true;
  try {
    while (true) {
      const s = await getSettings();
      if (!s.running || s.runOwner !== INSTANCE) break;

      // Run limit ("go only for how long").
      if (s.limitMode === 'swipes' && s.swipeCount >= s.limitValue) {
        await setStatus('idle', `Done — reached ${s.limitValue} swipes.`);
        await stop('limit_swipes');
        break;
      }
      if (s.limitMode === 'minutes' && s.runDeadline && Date.now() >= s.runDeadline) {
        await setStatus('idle', `Done — ${s.limitValue} minute(s) elapsed.`);
        await stop('limit_minutes');
        break;
      }

      if (!hasProfileCard(document)) {
        await setStatus('idle', 'No more profiles found.');
        await stop('no_more');
        break;
      }

      await setStatus('thinking', 'Asking Gemini…');
      const profile = scrapeProfile(document);
      const result = await browser.runtime.sendMessage({
        type: 'decide',
        payload: { prefs: s.prefs, profile, model: s.model, apiKey: s.apiKey },
      });

      if (result && result.error) {
        await updateStats((stats) => recordError(stats, result.kind));
        if (result.kind === 'auth' || result.kind === 'bad_request' || result.kind === 'parse') {
          await setStatus('error', result.message);
          await stop('error:' + result.kind);
          break;
        }
        const wait = result.retryAfterMs || 5000;
        await setStatus('paused', `${result.message} Retrying in ${Math.round(wait / 1000)}s…`);
        await sleep(wait);
        continue;
      }

      const prevKey = cardKey();
      const selector = result.decision === 'right' ? SELECTORS.loveButton : SELECTORS.passButton;
      const clicked = click(selector);
      await appendLog({
        t: new Date().toISOString(), name: profile.name,
        decision: result.decision, reason: result.reason, model: s.model,
      });

      if (!clicked) {
        await setStatus('error', `Could not find the ${result.decision} button.`);
        await stop('error:no_button');
        break;
      }

      await updateStats((stats) =>
        recordDecision(stats, { decision: result.decision, profile, usage: result.usage })
      );

      const swipeCount = (s.swipeCount || 0) + 1;
      const sessionLikes = (s.sessionLikes || 0) + (result.decision === 'right' ? 1 : 0);
      const sessionPasses = (s.sessionPasses || 0) + (result.decision === 'left' ? 1 : 0);
      await browser.storage.local.set({ swipeCount, sessionLikes, sessionPasses });

      const progress = s.limitMode === 'swipes' ? ` (${swipeCount}/${s.limitValue})` : '';
      await setStatus('running',
        `${result.decision === 'right' ? 'Liked' : 'Passed'} ${profile.name || ''}${progress}`);

      // Wait for the card to actually transition first, then a short politeness
      // gap — don't burn the full delay before even checking for the next card.
      await waitForNextCard(prevKey);
      if (s.delay) await sleep(s.delay);
    }
  } finally {
    loopActive = false;
  }
}

// ---- Widget wiring ----

async function onToggle() {
  const { running } = await browser.storage.local.get({ running: false });
  if (running) await stop('user');
  else await start();
}

function openSettings() {
  browser.runtime.sendMessage({ type: 'openOptions' });
}

async function renderFromStorage() {
  const s = await getSettings();
  const { stats } = await browser.storage.local.get({ stats: null });
  renderWidget({
    running: s.running,
    status: s.status, statusDetail: s.statusDetail,
    sessionLikes: s.sessionLikes, sessionPasses: s.sessionPasses,
    lifetime: (stats && stats.lifetime) || { likes: 0, passes: 0 },
  });
}

function onMatchPage() {
  return location.pathname.startsWith('/match');
}

let mounted = false;
function ensureWidget() {
  if (mounted || !onMatchPage() || !document.body) return;
  mountWidget({ onToggle, onOpenSettings: openSettings });
  mounted = true;
  renderFromStorage();
}

browser.storage.onChanged.addListener(() => { if (mounted) renderFromStorage(); });

// Boo is a single-page app: mount now, and keep checking so the panel also
// appears after in-app navigation into /match (no full page reload fires).
ensureWidget();
document.addEventListener('DOMContentLoaded', ensureWidget, { once: true });
setInterval(ensureWidget, 1000);

// If a run was active (e.g. page reloaded), reclaim ownership and resume.
getSettings().then((s) => {
  if (s.running && onMatchPage()) {
    browser.storage.local.set({ runOwner: INSTANCE }).then(runLoop);
  }
});
