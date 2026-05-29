import './browser-polyfill.js';
import { scrapeProfile, hasProfileCard } from './scraper.js';
import { SELECTORS } from './selectors.js';

const DEFAULTS = {
  running: false, prefs: '', apiKey: '', model: 'gemini-3.1-flash-lite', delay: 2000,
  limitMode: 'continuous', limitValue: 20, swipeCount: 0, runDeadline: null,
};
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
  await browser.storage.local.set({ log: log.slice(0, 50) });
}

// Wait until the visible card changes (new name or new first image) or timeout.
async function waitForNextCard(prevKey, timeoutMs = 8000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    await sleep(300);
    if (cardKey() !== prevKey) return true;
  }
  return false;
}

function cardKey() {
  const name = document.querySelector(SELECTORS.name)?.textContent || '';
  const img = document.querySelector(SELECTORS.imageUrl)?.getAttribute('src') || '';
  return name + '|' + img;
}

function click(selector) {
  const el = document.querySelector(selector);
  if (!el) return false;
  el.click();
  return true;
}

async function runLoop() {
  if (loopActive) return;
  loopActive = true;
  try {
    while (true) {
      const settings = await getSettings();
      if (!settings.running) break;

      // Enforce the run limit ("go only for how long").
      if (settings.limitMode === 'swipes' && settings.swipeCount >= settings.limitValue) {
        await setStatus('idle', `Done — reached ${settings.limitValue} swipes.`);
        await stop();
        break;
      }
      if (settings.limitMode === 'minutes' && settings.runDeadline && Date.now() >= settings.runDeadline) {
        await setStatus('idle', `Done — ${settings.limitValue} minute(s) elapsed.`);
        await stop();
        break;
      }

      if (!hasProfileCard(document)) {
        await setStatus('idle', 'No more profiles found.');
        await stop();
        break;
      }

      await setStatus('thinking', 'Asking Gemini…');
      const profile = scrapeProfile(document);
      const result = await browser.runtime.sendMessage({
        type: 'decide',
        payload: { prefs: settings.prefs, profile, model: settings.model, apiKey: settings.apiKey },
      });

      if (result && result.error) {
        if (result.kind === 'auth' || result.kind === 'bad_request' || result.kind === 'parse') {
          await setStatus('error', result.message);
          await stop();
          break;
        }
        // rate_limit / server / network → pause + backoff, then retry SAME card.
        const wait = result.retryAfterMs || 5000;
        await setStatus('paused', `${result.message} Retrying in ${Math.round(wait / 1000)}s…`);
        await sleep(wait);
        continue;
      }

      const prevKey = cardKey();
      const selector = result.decision === 'right' ? SELECTORS.loveButton : SELECTORS.passButton;
      const clicked = click(selector);
      await appendLog({
        name: profile.name, decision: result.decision, reason: result.reason,
        ok: clicked, t: new Date().toISOString(),
      });

      if (!clicked) {
        await setStatus('error', `Could not find the ${result.decision} button.`);
        await stop();
        break;
      }

      const count = (settings.swipeCount || 0) + 1;
      await browser.storage.local.set({ swipeCount: count });
      const progress = settings.limitMode === 'swipes' ? ` (${count}/${settings.limitValue})` : '';
      await setStatus('running',
        `${result.decision === 'right' ? '❤️ Liked' : '✖️ Passed'} ${profile.name || ''}${progress}`);

      await sleep(settings.delay);
      await waitForNextCard(prevKey);
    }
  } finally {
    loopActive = false;
  }
}

async function start() {
  const s = await getSettings();
  const runDeadline =
    s.limitMode === 'minutes' ? Date.now() + s.limitValue * 60000 : null;
  // Reset progress for a fresh run and arm any time limit.
  await browser.storage.local.set({ running: true, swipeCount: 0, runDeadline });
  runLoop();
}

async function stop() {
  await browser.storage.local.set({ running: false });
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg?.type === 'start') { start(); return Promise.resolve({ ok: true }); }
  if (msg?.type === 'stop') { stop(); return Promise.resolve({ ok: true }); }
});

// Resume automatically if the page reloads mid-run.
getSettings().then((s) => { if (s.running) runLoop(); });
