# Boo Gemini Auto-Swiper Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build a cross-browser (Chrome + Firefox) MV3 extension that auto-swipes on `boo.world/match`, using Gemini to decide right (Love) / left (Pass) per profile from photos + extracted text, with graceful rate-limit handling.

**Architecture:** Single shared `src/` directory; a zero-dependency `build.js` assembles `dist/chrome` and `dist/firefox` with per-browser manifests. A popup is the control panel (prefs prompt, start/stop, settings, status). A content script runs the automation loop on the page (survives popup close). A background service worker does all network I/O (image fetch → base64, Gemini call, backoff). Pure logic (`scraper.js`, `gemini.js`) is unit-tested with `node:test` + `linkedom`.

**Tech Stack:** Vanilla JS, WebExtensions MV3, `webextension-polyfill` (vendored, runtime), Gemini `generateContent` REST API, `node:test` + `linkedom` (dev/test only). No build-time npm needed to run the extension.

---

## File Structure

| File | Responsibility |
|------|----------------|
| `src/manifest.chrome.json` | Chrome MV3 manifest (`service_worker` background) |
| `src/manifest.firefox.json` | Firefox MV3 manifest (`scripts` background + gecko id) |
| `src/selectors.js` | All DOM selectors, centralized |
| `src/scraper.js` | Pure: `scrapeProfile(doc)` → profile object |
| `src/gemini.js` | Pure: `buildRequestBody`, `parseDecision`, `backoffDelay`, `classifyStatus`, `SCHEMA` |
| `src/background.js` | Service worker: image fetch→base64, Gemini call + retry/backoff, message handler |
| `src/content.js` | Automation loop: scrape → decide → swipe → wait; start/stop messaging |
| `src/popup.html` / `src/popup.css` / `src/popup.js` | Control panel + settings + status/log |
| `src/browser-polyfill.js` | Vendored webextension-polyfill |
| `src/icons/icon.png` | Extension icon |
| `build.js` | Zero-dep assembler → `dist/chrome`, `dist/firefox` |
| `test/fixtures/profile.html` | Saved profile markup for scraper tests |
| `test/scraper.test.js` | Scraper unit tests |
| `test/gemini.test.js` | Gemini pure-function unit tests |
| `package.json` | `test` script + `linkedom` devDependency |
| `README.md` | Setup/usage for both browsers |

---

## Task 1: Project scaffolding

**Files:**
- Create: `.gitignore`, `package.json`, `src/browser-polyfill.js`, `src/icons/icon.png`

- [ ] **Step 1: Create `.gitignore`**

```
node_modules/
dist/
*.zip
```

- [ ] **Step 2: Create `package.json`**

```json
{
  "name": "boo-autoswiper-vlm-extension",
  "version": "0.1.0",
  "private": true,
  "description": "Gemini-powered auto-swiper extension for boo.world",
  "scripts": {
    "test": "node --test",
    "build": "node build.js"
  },
  "devDependencies": {
    "linkedom": "^0.18.5"
  }
}
```

- [ ] **Step 3: Vendor the webextension-polyfill (runtime dep, no npm)**

Run:
```bash
mkdir -p src/icons
curl -sL https://unpkg.com/webextension-polyfill@0.12.0/dist/browser-polyfill.min.js -o src/browser-polyfill.js
test -s src/browser-polyfill.js && head -c 60 src/browser-polyfill.js
```
Expected: a non-empty file; first bytes look like minified JS (e.g. `(function (global...`).

- [ ] **Step 4: Create a simple icon**

Run (writes a 128×128 solid-pink PNG decoded from base64):
```bash
node -e "const fs=require('fs');const b64='iVBORw0KGgoAAAANSUhEUgAAAIAAAACAAQMAAAD58POIAAAABlBMVEX/AGb///9CqWWtAAAAH0lEQVR4nO3BAQ0AAADCoPdPbQ43oAAAAAAAAAAAvg0hAAABmmDh1QAAAABJRU5ErkJggg==';fs.writeFileSync('src/icons/icon.png',Buffer.from(b64,'base64'));"
test -s src/icons/icon.png && echo "icon written"
```
Expected: `icon written`.

- [ ] **Step 5: Install test dependency**

Run:
```bash
npm install
```
Expected: `linkedom` installed, no errors.

- [ ] **Step 6: Commit**

```bash
git add .gitignore package.json package-lock.json src/browser-polyfill.js src/icons/icon.png
git commit -m "chore: scaffold extension project (polyfill, icon, test deps)"
```

---

## Task 2: Centralized selectors

**Files:**
- Create: `src/selectors.js`

- [ ] **Step 1: Create `src/selectors.js`**

```javascript
// All brittle DOM lookups live here. Boo uses hashed utility classes, so we
// prefer stable ids and aria-labels. If the site markup changes, update THIS file.

export const SELECTORS = {
  // Profile image CDN. We collect every <img> whose src matches this.
  imageUrl: 'img[src*="images.prod.boo.dating"]',

  name: '#profileFirstName',
  location: '#profileLocation',

  // Gender + age badge: an icon (female_icon/male_icon) followed by the age <p>.
  genderIcon: 'img[src*="female_icon"], img[src*="male_icon"]',
  mbtiIcon: 'img[src*="mbti"]',
  zodiacIcon: 'img[src*="horoscopes"]',

  // Swipe actions.
  loveButton: '#loveButton button[aria-label="Love"]',
  passButton: '#passButton button[aria-label="Pass"]',
};

// Helper: find the value <p> that immediately follows a small icon <img>.
export function valueAfterIcon(doc, iconSelector) {
  const icon = doc.querySelector(iconSelector);
  if (!icon) return null;
  const sib = icon.nextElementSibling;
  return sib ? sib.textContent.trim() : null;
}
```

- [ ] **Step 2: Commit**

```bash
git add src/selectors.js
git commit -m "feat: add centralized DOM selectors"
```

---

## Task 3: Profile scraper (TDD)

**Files:**
- Create: `test/fixtures/profile.html`, `src/scraper.js`
- Test: `test/scraper.test.js`

- [ ] **Step 1: Create the test fixture `test/fixtures/profile.html`**

This trimmed fixture contains every element the scraper reads.

```html
<div id="card">
  <img alt="Profile picture of Angie" class="rounded-3xl object-cover"
       src="https://images.prod.boo.dating/abc/16919419858423.jpg/lg.webp">
  <p id="profileFirstName">Angie</p>
  <p id="profileLocation">Tacloban, Eastern Visayas 🇵🇭</p>
  <div class="badge">
    <img src="/icons/female_icon.svg"><p class="text-xs">22</p>
  </div>
  <div class="badge">
    <img src="/icons/mbti-blue.svg"><p>INFJ</p>
  </div>
  <div class="badge">
    <img src="/icons/horoscopes/Aquarius.svg"><p>Aquarius</p>
  </div>
  <div class="shadow looking-for">
    <p class="text-2xs">LOOKING FOR</p>
    <div class="chip">Dating</div>
    <div class="opacity-100">
      <p class="text-sm whitespace-pre-wrap">Life goes on and on</p>
    </div>
  </div>
  <div class="shadow interests">
    <p class="font-medium">Interests</p>
    <div class="flex flex-wrap">
      <div class="chip">#gaming</div>
      <div class="chip">#history</div>
      <div class="chip">#movies</div>
      <div class="chip">#dogs</div>
      <div class="chip">#music</div>
    </div>
    <p class="font-medium">Languages</p>
    <div class="flex flex-wrap">
      <p class="text-accent">ENGLISH</p>
    </div>
  </div>
</div>
```

- [ ] **Step 2: Write the failing test `test/scraper.test.js`**

```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseHTML } from 'linkedom';
import { scrapeProfile } from '../src/scraper.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const html = readFileSync(join(__dirname, 'fixtures', 'profile.html'), 'utf8');

function docFrom(markup) {
  return parseHTML(`<!doctype html><html><body>${markup}</body></html>`).document;
}

test('scrapeProfile extracts all fields from a profile card', () => {
  const profile = scrapeProfile(docFrom(html));
  assert.equal(profile.name, 'Angie');
  assert.equal(profile.age, '22');
  assert.equal(profile.gender, 'female');
  assert.equal(profile.location, 'Tacloban, Eastern Visayas 🇵🇭');
  assert.equal(profile.mbti, 'INFJ');
  assert.equal(profile.zodiac, 'Aquarius');
  assert.equal(profile.lookingFor, 'Dating');
  assert.equal(profile.bio, 'Life goes on and on');
  assert.deepEqual(profile.interests, ['gaming', 'history', 'movies', 'dogs', 'music']);
  assert.deepEqual(profile.languages, ['ENGLISH']);
  assert.deepEqual(profile.imageUrls, [
    'https://images.prod.boo.dating/abc/16919419858423.jpg/lg.webp',
  ]);
});

test('scrapeProfile is null-safe on an empty document', () => {
  const profile = scrapeProfile(docFrom('<div></div>'));
  assert.equal(profile.name, null);
  assert.deepEqual(profile.imageUrls, []);
  assert.deepEqual(profile.interests, []);
});

test('hasProfileCard reflects card presence', async () => {
  const { hasProfileCard } = await import('../src/scraper.js');
  assert.equal(hasProfileCard(docFrom(html)), true);
  assert.equal(hasProfileCard(docFrom('<div></div>')), false);
});
```

- [ ] **Step 3: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `scrapeProfile` / module not found.

- [ ] **Step 4: Implement `src/scraper.js`**

```javascript
import { SELECTORS, valueAfterIcon } from './selectors.js';

// Pure: takes a Document, returns a plain profile object. No globals.
export function scrapeProfile(doc) {
  const text = (sel) => {
    const el = doc.querySelector(sel);
    return el ? el.textContent.trim() : null;
  };

  const genderIcon = doc.querySelector(SELECTORS.genderIcon);
  let gender = null;
  if (genderIcon) {
    const src = genderIcon.getAttribute('src') || '';
    gender = src.includes('female') ? 'female' : 'male';
  }

  const imageUrls = [
    ...new Set(
      Array.from(doc.querySelectorAll(SELECTORS.imageUrl))
        .map((img) => img.getAttribute('src'))
        .filter(Boolean)
    ),
  ];

  return {
    name: text(SELECTORS.name),
    age: valueAfterIcon(doc, SELECTORS.genderIcon),
    gender,
    location: text(SELECTORS.location),
    mbti: valueAfterIcon(doc, SELECTORS.mbtiIcon),
    zodiac: valueAfterIcon(doc, SELECTORS.zodiacIcon),
    lookingFor: scrapeLookingFor(doc),
    bio: scrapeBio(doc),
    interests: scrapeInterests(doc),
    languages: scrapeLanguages(doc),
    imageUrls,
  };
}

export function hasProfileCard(doc) {
  return !!doc.querySelector(SELECTORS.name);
}

// "LOOKING FOR" label -> the next chip element's text.
function scrapeLookingFor(doc) {
  const label = findByText(doc, 'p', 'LOOKING FOR');
  const chip = label && label.nextElementSibling;
  return chip ? chip.textContent.trim() : null;
}

// Bio lives inside the same card as the LOOKING FOR label.
function scrapeBio(doc) {
  const label = findByText(doc, 'p', 'LOOKING FOR');
  const card = label && label.closest('.shadow, div');
  if (!card) return null;
  const p = card.querySelector('.whitespace-pre-wrap');
  return p ? p.textContent.trim() : null;
}

function scrapeInterests(doc) {
  const heading = findByText(doc, 'p', 'Interests');
  const container = heading && heading.nextElementSibling;
  if (!container) return [];
  return Array.from(container.querySelectorAll('div'))
    .map((d) => d.textContent.trim().replace(/^#/, ''))
    .filter(Boolean);
}

function scrapeLanguages(doc) {
  const heading = findByText(doc, 'p', 'Languages');
  const container = heading && heading.nextElementSibling;
  if (!container) return [];
  return Array.from(container.querySelectorAll('p'))
    .map((p) => p.textContent.trim())
    .filter(Boolean);
}

// Find the first element of `tag` whose trimmed text exactly equals `value`.
function findByText(doc, tag, value) {
  return (
    Array.from(doc.querySelectorAll(tag)).find(
      (el) => el.textContent.trim() === value
    ) || null
  );
}
```

- [ ] **Step 5: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — all scraper tests green.

- [ ] **Step 6: Commit**

```bash
git add src/scraper.js test/scraper.test.js test/fixtures/profile.html
git commit -m "feat: profile scraper with unit tests"
```

---

## Task 4: Gemini pure helpers (TDD)

**Files:**
- Create: `src/gemini.js`
- Test: `test/gemini.test.js`

- [ ] **Step 1: Write the failing test `test/gemini.test.js`**

```javascript
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRequestBody,
  parseDecision,
  backoffDelay,
  classifyStatus,
  DECISION_SCHEMA,
} from '../src/gemini.js';

const profile = { name: 'Angie', age: '22', interests: ['gaming'] };
const images = [{ mimeType: 'image/webp', data: 'QkFTRTY0' }];

test('buildRequestBody puts text first, then one inlineData per image', () => {
  const body = buildRequestBody({ prefs: 'likes gamers', profile, images });
  const parts = body.contents[0].parts;
  assert.equal(parts[0].text.includes('likes gamers'), true);
  assert.equal(parts[0].text.includes('Angie'), true);
  assert.deepEqual(parts[1].inline_data, { mime_type: 'image/webp', data: 'QkFTRTY0' });
  assert.equal(body.generationConfig.responseMimeType, 'application/json');
  assert.deepEqual(body.generationConfig.responseSchema, DECISION_SCHEMA);
});

test('buildRequestBody works with zero images (text-only fallback)', () => {
  const body = buildRequestBody({ prefs: 'x', profile, images: [] });
  assert.equal(body.contents[0].parts.length, 1);
});

test('parseDecision extracts decision and reason from a Gemini response', () => {
  const resp = {
    candidates: [
      { content: { parts: [{ text: '{"decision":"right","reason":"loves gaming"}' }] } },
    ],
  };
  assert.deepEqual(parseDecision(resp), { decision: 'right', reason: 'loves gaming' });
});

test('parseDecision throws on malformed JSON', () => {
  const resp = { candidates: [{ content: { parts: [{ text: 'not json' }] } }] };
  assert.throws(() => parseDecision(resp), /parse/i);
});

test('parseDecision throws on an invalid decision value', () => {
  const resp = {
    candidates: [{ content: { parts: [{ text: '{"decision":"maybe","reason":"x"}' }] } }],
  };
  assert.throws(() => parseDecision(resp), /decision/i);
});

test('backoffDelay honors retryAfterMs when provided', () => {
  assert.equal(backoffDelay(0, 12000), 12000);
});

test('backoffDelay grows exponentially and caps at 60s', () => {
  assert.equal(backoffDelay(0, null), 5000);
  assert.equal(backoffDelay(1, null), 10000);
  assert.equal(backoffDelay(2, null), 20000);
  assert.equal(backoffDelay(10, null), 60000);
});

test('classifyStatus maps HTTP statuses to error kinds', () => {
  assert.equal(classifyStatus(429), 'rate_limit');
  assert.equal(classifyStatus(401), 'auth');
  assert.equal(classifyStatus(403), 'auth');
  assert.equal(classifyStatus(500), 'server');
  assert.equal(classifyStatus(503), 'server');
  assert.equal(classifyStatus(400), 'bad_request');
});
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `npm test`
Expected: FAIL — `src/gemini.js` not found.

- [ ] **Step 3: Implement `src/gemini.js`**

```javascript
export const DECISION_SCHEMA = {
  type: 'object',
  properties: {
    decision: { type: 'string', enum: ['right', 'left'] },
    reason: { type: 'string' },
  },
  required: ['decision', 'reason'],
};

// Build the generateContent request body. Text part first, then images.
export function buildRequestBody({ prefs, profile, images }) {
  const instruction =
    `You are screening dating-app profiles for a user.\n` +
    `The user's preferences:\n${prefs}\n\n` +
    `Decide "right" to LIKE this profile or "left" to PASS, based on the photos ` +
    `and the profile details below. Be decisive.\n\n` +
    `Profile details (JSON):\n${JSON.stringify(profile, null, 2)}`;

  const parts = [{ text: instruction }];
  for (const img of images) {
    parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } });
  }

  return {
    contents: [{ parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: DECISION_SCHEMA,
    },
  };
}

// Extract and validate {decision, reason} from a generateContent response.
export function parseDecision(resp) {
  const text = resp?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (typeof text !== 'string') {
    throw new Error('parse error: no text in Gemini response');
  }
  let obj;
  try {
    obj = JSON.parse(text);
  } catch {
    throw new Error(`parse error: response was not JSON: ${text.slice(0, 120)}`);
  }
  if (obj.decision !== 'right' && obj.decision !== 'left') {
    throw new Error(`invalid decision: ${obj.decision}`);
  }
  return { decision: obj.decision, reason: String(obj.reason ?? '') };
}

const BASE_MS = 5000;
const CAP_MS = 60000;

// Exponential backoff with a hard cap; prefers a server-provided retryAfterMs.
export function backoffDelay(attempt, retryAfterMs) {
  if (retryAfterMs && retryAfterMs > 0) return retryAfterMs;
  return Math.min(BASE_MS * 2 ** attempt, CAP_MS);
}

export function classifyStatus(status) {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'server';
  if (status >= 400) return 'bad_request';
  return 'ok';
}
```

- [ ] **Step 4: Run the test to verify it passes**

Run: `npm test`
Expected: PASS — all gemini + scraper tests green.

- [ ] **Step 5: Commit**

```bash
git add src/gemini.js test/gemini.test.js
git commit -m "feat: Gemini request builder, parser, and backoff with tests"
```

---

## Task 5: Background service worker

**Files:**
- Create: `src/background.js`

- [ ] **Step 1: Implement `src/background.js`**

```javascript
import './browser-polyfill.js';
import { buildRequestBody, parseDecision, backoffDelay, classifyStatus } from './gemini.js';

const ENDPOINT = (model) =>
  `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;

const MAX_SERVER_RETRIES = 3;

// Fetch an image and return { mimeType, data(base64) }, or null on failure.
async function fetchImageAsBase64(url) {
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const mimeType = resp.headers.get('content-type') || 'image/webp';
    const buf = new Uint8Array(await resp.arrayBuffer());
    let binary = '';
    const chunk = 0x8000;
    for (let i = 0; i < buf.length; i += chunk) {
      binary += String.fromCharCode.apply(null, buf.subarray(i, i + chunk));
    }
    return { mimeType, data: btoa(binary) };
  } catch {
    return null;
  }
}

// Returns { decision, reason } OR { error, kind, retryAfterMs, message }.
async function decide({ prefs, profile, model, apiKey }) {
  if (!apiKey) return { error: true, kind: 'auth', message: 'No API key set.' };

  const images = (
    await Promise.all((profile.imageUrls || []).map(fetchImageAsBase64))
  ).filter(Boolean);

  const body = buildRequestBody({ prefs, profile, images });

  let attempt = 0;
  while (true) {
    let resp;
    try {
      resp = await fetch(ENDPOINT(model), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
        body: JSON.stringify(body),
      });
    } catch (e) {
      // Network error: retry with backoff, then give up.
      if (attempt < MAX_SERVER_RETRIES) {
        attempt += 1;
        continue;
      }
      return { error: true, kind: 'network', retryAfterMs: backoffDelay(attempt, null),
        message: `Network error: ${e.message}` };
    }

    if (resp.ok) {
      try {
        const json = await resp.json();
        return parseDecision(json);
      } catch (e) {
        return { error: true, kind: 'parse', message: e.message };
      }
    }

    const kind = classifyStatus(resp.status);
    const retryAfterHeader = parseInt(resp.headers.get('retry-after') || '', 10);
    const retryAfterMs = Number.isFinite(retryAfterHeader) ? retryAfterHeader * 1000 : null;

    if (kind === 'rate_limit') {
      return { error: true, kind, retryAfterMs: backoffDelay(0, retryAfterMs),
        message: 'Rate limited (429).' };
    }
    if (kind === 'auth') {
      return { error: true, kind, message: `Auth error (${resp.status}). Check your API key.` };
    }
    if (kind === 'server' && attempt < MAX_SERVER_RETRIES) {
      attempt += 1;
      continue;
    }
    const errText = await resp.text().catch(() => '');
    return { error: true, kind, retryAfterMs: backoffDelay(attempt, retryAfterMs),
      message: `API error ${resp.status}: ${errText.slice(0, 200)}` };
  }
}

browser.runtime.onMessage.addListener((msg) => {
  if (msg && msg.type === 'decide') {
    return decide(msg.payload); // returning a Promise replies asynchronously
  }
});
```

- [ ] **Step 2: Sanity-check syntax with Node**

Run: `node --check src/background.js`
Expected: no output (valid syntax). Note: `browser`/`fetch` are provided by the browser at runtime; `--check` only validates parsing.

- [ ] **Step 3: Commit**

```bash
git add src/background.js
git commit -m "feat: background worker (image fetch, Gemini call, backoff)"
```

---

## Task 6: Content script (automation loop)

**Files:**
- Create: `src/content.js`

- [ ] **Step 1: Implement `src/content.js`**

```javascript
import './browser-polyfill.js';
import { scrapeProfile, hasProfileCard } from './scraper.js';
import { SELECTORS } from './selectors.js';

const DEFAULTS = { running: false, prefs: '', apiKey: '', model: 'gemini-3.1-flash-lite', delay: 2000 };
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
      await setStatus('running', `${result.decision === 'right' ? '❤️ Liked' : '✖️ Passed'} ${profile.name || ''}`);

      if (!clicked) {
        await setStatus('error', `Could not find the ${result.decision} button.`);
        await stop();
        break;
      }

      await sleep(settings.delay);
      await waitForNextCard(prevKey);
    }
  } finally {
    loopActive = false;
  }
}

async function start() {
  await browser.storage.local.set({ running: true });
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
```

- [ ] **Step 2: Sanity-check syntax**

Run: `node --check src/content.js`
Expected: no output.

- [ ] **Step 3: Commit**

```bash
git add src/content.js
git commit -m "feat: content script automation loop (scrape, decide, swipe, pause)"
```

---

## Task 7: Popup control panel

**Files:**
- Create: `src/popup.html`, `src/popup.css`, `src/popup.js`

- [ ] **Step 1: Create `src/popup.html`**

```html
<!doctype html>
<html>
<head>
  <meta charset="utf-8">
  <link rel="stylesheet" href="popup.css">
</head>
<body>
  <h1>Boo Auto-Swiper</h1>

  <label for="prefs">Your preferences</label>
  <textarea id="prefs" rows="4" placeholder="e.g. I like creative, kind gamers aged 20-28 who love dogs. Pass on smokers."></textarea>

  <div class="row">
    <button id="startBtn">Start</button>
    <button id="stopBtn">Stop</button>
  </div>

  <div id="status" class="status">Idle</div>

  <details id="settings">
    <summary>Settings</summary>
    <label for="apiKey">Gemini API key</label>
    <input id="apiKey" type="password" placeholder="AIza…">
    <label for="model">Model</label>
    <input id="model" type="text">
    <label for="delay">Min swipe delay (ms)</label>
    <input id="delay" type="number" min="1500" step="500">
  </details>

  <h2>Recent decisions</h2>
  <ul id="log"></ul>

  <script src="browser-polyfill.js"></script>
  <script src="popup.js"></script>
</body>
</html>
```

- [ ] **Step 2: Create `src/popup.css`**

```css
body { font-family: system-ui, sans-serif; width: 320px; padding: 12px; margin: 0; }
h1 { font-size: 16px; margin: 0 0 8px; }
h2 { font-size: 13px; margin: 12px 0 4px; }
label { display: block; font-size: 12px; margin: 8px 0 2px; color: #444; }
textarea, input { width: 100%; box-sizing: border-box; font-size: 13px; padding: 6px; }
.row { display: flex; gap: 8px; margin-top: 10px; }
button { flex: 1; padding: 8px; font-size: 14px; cursor: pointer; border: 0; border-radius: 6px; }
#startBtn { background: #ff4466; color: #fff; }
#stopBtn { background: #eee; }
.status { margin-top: 10px; padding: 8px; border-radius: 6px; background: #f4f4f4; font-size: 12px; min-height: 16px; }
.status.error { background: #ffe3e3; color: #b00020; }
.status.paused { background: #fff4cc; }
.status.running, .status.thinking { background: #e6f7ee; }
ul#log { list-style: none; padding: 0; margin: 0; max-height: 160px; overflow-y: auto; font-size: 12px; }
ul#log li { padding: 4px 0; border-bottom: 1px solid #eee; }
.like { color: #c2185b; } .pass { color: #555; }
details { margin-top: 10px; } summary { cursor: pointer; font-size: 13px; }
```

- [ ] **Step 3: Create `src/popup.js`**

```javascript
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
```

- [ ] **Step 4: Sanity-check syntax**

Run: `node --check src/popup.js`
Expected: no output.

- [ ] **Step 5: Commit**

```bash
git add src/popup.html src/popup.css src/popup.js
git commit -m "feat: popup control panel (prefs, start/stop, settings, status/log)"
```

---

## Task 8: Manifests

**Files:**
- Create: `src/manifest.chrome.json`, `src/manifest.firefox.json`

- [ ] **Step 1: Create `src/manifest.chrome.json`**

```json
{
  "manifest_version": 3,
  "name": "Boo Auto-Swiper (Gemini)",
  "version": "0.1.0",
  "description": "Auto-swipe on boo.world using Gemini to match your preferences.",
  "permissions": ["storage"],
  "host_permissions": [
    "https://boo.world/*",
    "https://images.prod.boo.dating/*",
    "https://generativelanguage.googleapis.com/*"
  ],
  "background": { "service_worker": "background.js", "type": "module" },
  "content_scripts": [
    { "matches": ["https://boo.world/match*"], "js": ["content.js"], "type": "module", "run_at": "document_idle" }
  ],
  "action": { "default_popup": "popup.html", "default_icon": "icons/icon.png" },
  "icons": { "128": "icons/icon.png" }
}
```

- [ ] **Step 2: Create `src/manifest.firefox.json`**

Note: Firefox does not support ES-module content scripts, so the build bundles the
content script for Firefox (handled in Task 9). Background uses `scripts`.

```json
{
  "manifest_version": 3,
  "name": "Boo Auto-Swiper (Gemini)",
  "version": "0.1.0",
  "description": "Auto-swipe on boo.world using Gemini to match your preferences.",
  "permissions": ["storage"],
  "host_permissions": [
    "https://boo.world/*",
    "https://images.prod.boo.dating/*",
    "https://generativelanguage.googleapis.com/*"
  ],
  "background": { "scripts": ["background.js"] },
  "content_scripts": [
    { "matches": ["https://boo.world/match*"], "js": ["content.js"], "run_at": "document_idle" }
  ],
  "action": { "default_popup": "popup.html", "default_icon": "icons/icon.png" },
  "icons": { "128": "icons/icon.png" },
  "browser_specific_settings": { "gecko": { "id": "boo-autoswiper@local", "strict_min_version": "121.0" } }
}
```

- [ ] **Step 3: Commit**

```bash
git add src/manifest.chrome.json src/manifest.firefox.json
git commit -m "feat: Chrome and Firefox MV3 manifests"
```

---

## Task 9: Build script (bundling + per-browser assembly)

**Files:**
- Create: `build.js`

Background and content use ES `import`. Chrome MV3 supports module service workers
and module content scripts; Firefox MV3 does not support module content scripts and
its background module support is unreliable. To keep one source of truth, `build.js`
inlines local `import './x.js'` statements into a single self-contained file per
entrypoint (a tiny, dependency-free bundler) for BOTH targets. Vendored
`browser-polyfill.js` is concatenated at the top of each bundle.

- [ ] **Step 1: Implement `build.js`**

```javascript
// Zero-dependency assembler. Inlines local imports so each entrypoint becomes a
// single classic script that works identically on Chrome and Firefox.
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, 'src');
const OUT = path.join(__dirname, 'dist');

// Resolve and inline `import './file.js'` / `import { x } from './file.js'`,
// stripping `export` keywords. Order-preserving, deduped by file.
function bundle(entryFile) {
  const seen = new Set();
  const chunks = [];

  function walk(file) {
    const abs = path.join(SRC, file);
    if (seen.has(abs)) return;
    seen.add(abs);
    let code = fs.readFileSync(abs, 'utf8');

    // Find local imports (relative paths only).
    const importRe = /^\s*import\s+(?:[^'"]*\s+from\s+)?['"](\.\/[^'"]+)['"];?\s*$/gm;
    const deps = [];
    let m;
    while ((m = importRe.exec(code)) !== null) deps.push(m[1].replace(/^\.\//, ''));

    // Recurse into deps first (so definitions precede use).
    for (const dep of deps) walk(dep);

    // Strip local imports and export keywords; the inlined code shares one scope.
    code = code
      .replace(importRe, '')
      .replace(/^\s*export\s+(const|let|var|function|class)\s/gm, '$1 ')
      .replace(/^\s*export\s*\{[^}]*\};?\s*$/gm, '');

    chunks.push(`// ---- ${file} ----\n${code}`);
  }

  walk(entryFile);
  return chunks.join('\n\n');
}

function buildTarget(name, manifestFile) {
  const outDir = path.join(OUT, name);
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(path.join(outDir, 'icons'), { recursive: true });

  const polyfill = fs.readFileSync(path.join(SRC, 'browser-polyfill.js'), 'utf8');

  // Bundle the two entrypoints (polyfill prepended, its own import line removed).
  for (const entry of ['background.js', 'content.js']) {
    const code = bundle(entry).replace(/^\/\/ ---- browser-polyfill\.js ----[\s\S]*?(?=\n\n\/\/ ----|$)/m, '');
    fs.writeFileSync(path.join(outDir, entry), `${polyfill}\n\n${code}`);
  }

  // Static assets.
  for (const f of ['popup.html', 'popup.css', 'popup.js', 'browser-polyfill.js']) {
    fs.copyFileSync(path.join(SRC, f), path.join(outDir, f));
  }
  fs.copyFileSync(path.join(SRC, 'icons', 'icon.png'), path.join(outDir, 'icons', 'icon.png'));

  // Manifest (classic scripts, since we bundled).
  const manifest = JSON.parse(fs.readFileSync(path.join(SRC, manifestFile), 'utf8'));
  if (manifest.background.service_worker) delete manifest.background.type; // classic SW
  for (const cs of manifest.content_scripts) delete cs.type; // classic content script
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2));

  console.log(`built dist/${name}`);
}

buildTarget('chrome', 'manifest.chrome.json');
buildTarget('firefox', 'manifest.firefox.json');
```

- [ ] **Step 2: Run the build**

Run: `node build.js`
Expected: prints `built dist/chrome` and `built dist/firefox`.

- [ ] **Step 3: Verify the output is self-contained (no leftover import/export)**

Run:
```bash
grep -rnE "^\s*(import|export) " dist/chrome/background.js dist/chrome/content.js dist/firefox/background.js dist/firefox/content.js || echo "clean: no import/export"
```
Expected: `clean: no import/export`.

- [ ] **Step 4: Verify each bundle parses**

Run:
```bash
for f in dist/chrome/background.js dist/chrome/content.js dist/firefox/background.js dist/firefox/content.js; do node --check "$f" && echo "ok $f"; done
```
Expected: `ok` for all four.

- [ ] **Step 5: Commit**

```bash
git add build.js
git commit -m "feat: zero-dependency build script (inlining bundler + per-browser manifests)"
```

---

## Task 10: README

**Files:**
- Create: `README.md`

- [ ] **Step 1: Create `README.md`**

````markdown
# Boo Auto-Swiper (Gemini)

A Chrome + Firefox extension that auto-swipes on [boo.world/match](https://boo.world/match).
You describe your preferences in plain language; for each profile the extension sends
the photos and profile text to Google's Gemini API, which decides **swipe right (Love)**
or **swipe left (Pass)**.

> Use responsibly and in accordance with Boo's Terms of Service. This is for personal,
> educational use.

## Requirements

- [Node.js](https://nodejs.org/) 18+ (only to build; the extension itself ships as plain JS)
- A Google **Gemini API key** — create one free at https://aistudio.google.com/apikey

## Build

```bash
npm install      # installs linkedom (for tests only)
node build.js    # produces dist/chrome and dist/firefox
```

This generates two ready-to-load folders:

- `dist/chrome/`
- `dist/firefox/`

## Install in Chrome

1. Go to `chrome://extensions`.
2. Turn on **Developer mode** (top right).
3. Click **Load unpacked** and select the `dist/chrome` folder.

## Install in Firefox

1. Go to `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…**.
3. Select `dist/firefox/manifest.json`.

(Temporary add-ons are removed when Firefox restarts; reload it the same way next time.)

## Setup & Usage

1. Open https://boo.world/match and log in.
2. Click the extension icon to open the popup.
3. Expand **Settings** and paste your **Gemini API key**. Optionally change the
   **model** (default `gemini-3.1-flash-lite`) or **min swipe delay** (default 2000ms;
   keep it ≥ ~1500ms so swipes don't outrun the card animation).
4. In **Your preferences**, describe what you want, e.g.
   *"I like creative, kind people aged 20–28 who love dogs and gaming. Pass on smokers."*
5. Click **Start**. The extension decides + swipes each profile, waits for the next
   card, and continues until you click **Stop**, the stack is empty, or a fatal error.
6. **Recent decisions** shows each call: ❤️ liked / ✖️ passed, the name, and Gemini's reason.

## How it handles errors

- **No API key / no preferences** → it won't start and tells you why.
- **Rate limit (HTTP 429) / quota** → pauses, honors `Retry-After` (else exponential
  backoff capped at 60s), shows a countdown, then auto-resumes. No swipe happens on a
  failed call.
- **Invalid key (401/403)** → stops with a clear message.
- **Server (5xx) / network errors** → retries with backoff, then pauses.
- **Some photos fail to load** → proceeds with the ones that worked; if all fail, it
  decides from the profile text alone.

## Updating selectors

Boo's HTML uses hashed CSS classes that can change. If swiping or scraping breaks,
edit `src/selectors.js` (one central place), then rebuild with `node build.js`.

## Run the tests

```bash
npm test
```

Covers the profile scraper and the Gemini request builder / response parser / backoff.

## Project layout

- `src/` — single source of truth (shared by both browsers)
- `build.js` — inlines imports and writes `dist/chrome` + `dist/firefox`
- `test/` — `node:test` unit tests + an HTML fixture
````

- [ ] **Step 2: Commit**

```bash
git add README.md
git commit -m "docs: README with build and per-browser setup instructions"
```

---

## Task 11: Final verification

- [ ] **Step 1: Full test + build pass**

Run:
```bash
npm test && node build.js && echo "ALL GREEN"
```
Expected: all tests pass, both targets build, prints `ALL GREEN`.

- [ ] **Step 2: Manual smoke test (documented, not automated)**

1. `node build.js`, load `dist/chrome` in Chrome.
2. Open `boo.world/match`, set API key + preferences, click **Start**.
3. Confirm: profiles get liked/passed, reasons appear in the log, the loop waits for
   each card, and **Stop** halts it.
4. Temporarily set an invalid API key and confirm the loop stops with an auth message.
5. Load `dist/firefox` in Firefox via `about:debugging` and repeat steps 2–3.

- [ ] **Step 3: Final commit (if any tracked changes remain)**

```bash
git add -A && git commit -m "chore: final verification pass" || echo "nothing to commit"
```

---

## Notes for the implementer

- **Runtime has zero npm deps.** `linkedom` is dev-only (tests). The vendored
  `browser-polyfill.js` is committed, not installed.
- **Firefox content scripts can't be ES modules**, which is why `build.js` inlines
  imports into classic scripts for both targets — keeping `src/` as the single source.
- **A failed/ambiguous Gemini call must never swipe.** The content loop only clicks a
  button on a valid `{decision}`; every error path pauses or stops instead.
- **Selectors are the most fragile part.** They're all in `src/selectors.js` by design.
