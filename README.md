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

The popup is identical in Chrome and Firefox. Top to bottom:

1. Open https://boo.world/match and log in, then click the extension icon.
2. **Gemini API key** — paste your key (the "Get a key" link opens
   https://aistudio.google.com/apikey). Stored locally on your machine only.
3. **Gemini model** — pick from the dropdown of current vision-capable models:
   - `gemini-3.5-flash` — most capable
   - `gemini-3.1-flash-lite` — fast & cheap (**default**)
   - `gemini-2.5-pro`, `gemini-2.5-flash`, `gemini-2.5-flash-lite`, `gemini-2.0-flash`
   - **Custom…** — type any other model id (e.g. a new release). See the
     [official model list](https://ai.google.dev/gemini-api/docs/models).
4. **Your preferences** — describe what you want, e.g.
   *"I like creative, kind people aged 20–28 who love dogs and gaming. Pass on smokers."*
5. **Run** — choose how long to go:
   - *Until I press Stop* (continuous)
   - *Stop after N swipes*
   - *Stop after N minutes*
6. **Min swipe delay** — default 2000ms; keep it ≥ ~1500ms so swipes don't outrun the
   card animation.
7. Click **▶ Start**. The button shows **Running…** while active. The extension decides
   + swipes each profile, waits for the next card, and continues until the limit is
   reached, you click **■ Stop**, the stack is empty, or a fatal error.
8. **Recent decisions** shows each call: ❤️ liked / ✖️ passed, the name, and Gemini's
   reason. In swipe-limit mode the status line shows progress (e.g. `(3/20)`).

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
- `docs/superpowers/` — design spec and implementation plan
