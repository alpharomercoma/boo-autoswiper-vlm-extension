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

The extension has two surfaces, identical in Chrome and Firefox:

- **Settings & Analytics page** — click the toolbar icon to open it in a tab. This is
  where you configure everything and review your stats.
- **Floating panel** — a small controller injected onto `boo.world/match` (bottom-right)
  with Start/Stop and live like/pass counters. This is what you use while swiping.

### 1. Configure (toolbar icon → Settings)

- **Gemini API key** — paste your key (the "Get a key" link opens
  https://aistudio.google.com/apikey). Stored locally on your machine only.
- **Gemini model** — pick from the dropdown of current vision-capable models:
  - `gemini-3.5-flash` — most capable
  - `gemini-3.1-flash-lite` — fast & cheap (**default**)
  - `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash`
  - **Custom…** — type any other model id. See the
    [official model list](https://ai.google.dev/gemini-api/docs/models).
- **Your preferences** — e.g. *"I like creative, kind people aged 20–28 who love dogs
  and gaming. Pass on smokers."*
- **Run** — *Until I press Stop* / *Stop after N swipes* / *Stop after N minutes*.
- **Min swipe delay** — default 2000ms; keep it ≥ ~1500ms so swipes don't outrun the
  card animation.

Settings save automatically.

### 2. Run (floating panel on boo.world/match)

Open https://boo.world/match and log in. Use the floating panel:

- **Start / Stop** toggle. The status dot turns green while running.
- Live **Likes** / **Passes** counters for the current session, plus a lifetime line.
- ⚙ opens the Settings page; ▾ collapses the panel.

The loop decides + swipes each profile, waits for the next card, and stops when the
limit is reached, you press Stop, the stack is empty, or a fatal error occurs. State is
persisted, so it survives page reloads and is shared across tabs (only one tab drives
the loop at a time).

### 3. Analyze (Settings & Analytics page)

Everything is persisted site-wide so you can review it any time:

- **Lifetime**: swipes, likes, passes, like-rate.
- **Token usage**: prompt / candidate / total tokens and API call count (for cost).
- **Errors**: rate limits, auth, parse, image-fetch failures.
- **Your type — liked vs passed**: top MBTI, interests, zodiac, age bucket, gender, and
  location for the profiles you liked vs passed.
- **Recent sessions**: start time, duration, model, counts, and why each run stopped.
- **Recent decisions**: per-profile decision, reason, model, timestamp.
- **Reset analytics** clears all of the above.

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
  - `content.js` — automation engine + mounts the floating panel
  - `widget.js` — the in-page floating controller (Shadow DOM)
  - `options.html/.css/.js` — settings + analytics dashboard
  - `background.js` — image fetch, Gemini call, backoff, opens settings
  - `scraper.js` / `gemini.js` / `stats.js` — pure, unit-tested logic
  - `selectors.js` — all DOM selectors (edit here if Boo's markup changes)
- `build.js` — inlines imports and writes `dist/chrome` + `dist/firefox`
- `test/` — `node:test` unit tests + an HTML fixture
- `docs/superpowers/` — design spec, redesign addendum, and implementation plan
