# Boo Auto-Swiper (Gemini) Browser Extension — Design

**Date:** 2026-05-29
**Status:** Approved (architecture)

## Summary

A cross-browser (Chrome + Firefox) Manifest V3 extension that automates swiping on
the Boo dating app (`https://boo.world/match`). The user enters their dating
preferences in a prompt box; for each profile the extension sends the profile's
photos and extracted text to the Gemini API, and Gemini decides **swipe right
(Love)** or **swipe left (Pass)**. Rate-limit and quota errors are handled
gracefully with auto-pause and exponential backoff.

## Goals

- One prompt box where the user describes their preferences in natural language.
- Gemini decides right/left per profile using **both** the profile photos and the
  extracted profile text.
- Fully autonomous loop: Start → repeatedly decide + swipe + wait for the ~1.5s
  card transition → continue until Stopped or paused by an error.
- Works on both Chrome and Firefox from generated per-browser folders.
- Graceful handling of rate-limit / quota / network / auth errors — a failed API
  call never causes a blind swipe.
- Clear README setup instructions for both browsers.

## Non-Goals

- Super Love, Boost, and DM actions (only Love = right, Pass = left).
- Messaging/DMing matches.
- Persisting decision history beyond an in-session log.
- Bypassing or evading any Boo anti-automation measures.

## Decisions (from brainstorming)

| Decision | Choice |
|----------|--------|
| Operation mode | Autonomous loop with Start/Stop |
| Swipe mapping | Right = `#loveButton` (Love), Left = `#passButton` (Pass) |
| Default model | `gemini-3.1-flash-lite` (configurable in settings) |
| Rate-limit behavior | Auto-pause + retry with exponential backoff, then auto-resume |
| Input to Gemini | Profile images **+** extracted profile text |
| Multi-photo handling | Collect every profile-image URL present in the card DOM at decision time |
| Cross-browser structure | Shared `src/` + zero-dependency `build.js` → `dist/chrome`, `dist/firefox` |

## Architecture

### Cross-browser layout (Option A)

```
boo-autoswiper-vlm-extension/
├── src/                      # single source of truth
│   ├── manifest.chrome.json
│   ├── manifest.firefox.json
│   ├── background.js         # network I/O: image fetch, Gemini call, backoff
│   ├── content.js            # automation loop: scrape, swipe, wait
│   ├── popup.html
│   ├── popup.js              # control panel: prefs prompt, start/stop, settings, status
│   ├── popup.css
│   ├── selectors.js          # all DOM selectors, centralized
│   ├── scraper.js            # pure: DOM -> profile object
│   ├── gemini.js             # pure: build request, parse response, backoff math
│   ├── browser-polyfill.js   # webextension-polyfill (vendored) for browser.* API
│   └── icons/
├── build.js                  # zero-dep Node: assemble dist/chrome + dist/firefox
├── test/                     # node:test unit tests + HTML fixture
│   ├── fixtures/profile.html
│   ├── scraper.test.js
│   └── gemini.test.js
├── dist/                     # generated (gitignored)
│   ├── chrome/
│   └── firefox/
├── docs/
└── README.md
```

`build.js` copies all shared files into `dist/chrome` and `dist/firefox`, renaming
the correct `manifest.*.json` to `manifest.json` for each target. No npm install
required to build or run; `webextension-polyfill` is vendored as a file so
`browser.*` (promise-based) works identically on both browsers.

### Manifest differences

- **Chrome** (`manifest.chrome.json`): `"background": { "service_worker": "background.js" }`.
- **Firefox** (`manifest.firefox.json`): `"background": { "scripts": ["background.js"] }`
  plus `"browser_specific_settings": { "gecko": { "id": "boo-autoswiper@local" } }`.
- Both: `manifest_version: 3`, `permissions: ["storage"]`,
  `host_permissions: ["https://boo.world/*", "https://images.prod.boo.dating/*",
  "https://generativelanguage.googleapis.com/*"]`,
  content script matching `https://boo.world/match*`, an `action` with the popup.

### Components

**Popup — control panel (`popup.html` / `popup.js`)**
- Textarea: the user's preferences prompt (persisted in `storage`).
- Start / Stop buttons.
- Live status line + a scrolling decision log (profile name → right/left + reason).
- Settings section: Gemini API key (stored locally), model name
  (default `gemini-3.1-flash-lite`), min swipe delay (default 2000ms).
- Reads running-state and log from `storage`/messages; it does **not** run the loop,
  so closing the popup does not stop automation.

**Content script — automation loop (`content.js`)**
- Holds the loop: while `running`, scrape the current card → request a decision from
  the background worker → click Love/Pass → wait `max(delay, transition)` → repeat.
- Detects card readiness via the presence of `#profileFirstName` + an active image;
  detects "no more profiles" when the card is absent after a swipe.
- Listens for `start` / `stop` messages from the popup; mirrors state to `storage`.
- Pauses (without swiping) when the background reports a retryable error, displays the
  countdown via storage/log, and resumes automatically.

**Background service worker (`background.js`)**
- Receives `{ prefs, profileText, imageUrls, model, apiKey }`.
- Fetches each image URL → base64 (host permission bypasses page CORS/CSP); drops
  images that fail, falls back to text-only if all fail.
- Builds the Gemini `generateContent` request with structured JSON output and calls
  `https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent`.
- Parses `{ decision: 'right' | 'left', reason: string }`.
- Implements backoff/classification and returns either a decision or a typed error
  (`{ error: 'rate_limit' | 'auth' | 'server' | 'network' | 'parse', retryAfterMs }`).

**`selectors.js`** — centralizes brittle selectors, preferring stable ids/aria-labels:
- Photos: `img[src*="images.prod.boo.dating"]`
- Name: `#profileFirstName`; Location: `#profileLocation`
- Love (right): `#loveButton button[aria-label="Love"]`
- Pass (left): `#passButton button[aria-label="Pass"]`
- Age, MBTI, zodiac, interests, "looking for", bio, languages via their containers.

## Data flow (per profile)

1. Content script scrapes the card into a `profile` object: `name`, `age`,
   `location`, `mbti`, `zodiac`, `interests[]`, `lookingFor`, `bio`, `languages[]`,
   and `imageUrls[]`.
2. Content script sends `{ prefs, profileText, imageUrls, model, apiKey }` to the
   background worker.
3. Background fetches images → base64, calls Gemini with the user's preferences as the
   instruction and a structured response schema.
4. Gemini returns `{ decision, reason }`.
5. Content script clicks `#loveButton` (right) or `#passButton` (left), appends the
   reason to the log, waits the configured delay, and loops.

### Gemini request contract

- Endpoint: `POST .../v1beta/models/{model}:generateContent`, key via
  `x-goog-api-key` header.
- Body `contents[0].parts`: one text part (instruction + serialized profile text)
  followed by one `inlineData` part per image (`{ mimeType, data: <base64> }`).
- `generationConfig.responseMimeType = "application/json"` with a `responseSchema`
  enforcing `{ decision: enum["right","left"], reason: string }`.
- Instruction template: the user's preferences, the rule "decide right (like) or left
  (pass)", and "base the decision on the photos and the profile details below".

## Error handling

| Condition | Behavior |
|-----------|----------|
| No API key | Loop refuses to start; popup prompts to add a key. |
| 429 / `RESOURCE_EXHAUSTED` | No swipe. Pause, honor `Retry-After` else exponential backoff (base 5s, ×2, cap 60s), show countdown, auto-resume. |
| 401 / 403 (invalid key / permission) | Stop the loop, surface a clear message. |
| 5xx / network failure | Retry with backoff up to N times (default 3), then pause and notify. |
| Response parse failure | No swipe; retry once, then pause and notify. |
| No card / end of stack | Pause with "No more profiles". |
| Some images fail to fetch | Proceed with the images that succeeded. |
| All images fail to fetch | Fall back to text-only for that card. |

A failed or ambiguous Gemini call **never** triggers a swipe.

## Safety / pacing

- Configurable minimum swipe delay (default 2000ms) ≥ the site's ~1.5s transition, so
  swipes never outrun the card animation.
- The loop only ever clicks Love or Pass; it does not touch Boost, Super Love, or DM.

## Testing

- **Unit (`node:test`, zero heavy deps):**
  - `scraper.test.js` — parse the saved `fixtures/profile.html` (the markup provided)
    into the expected `profile` object; assert each field and the image URL extraction.
  - `gemini.test.js` — request body shape (parts ordering, inlineData, responseSchema),
    response parsing (valid, malformed), and backoff progression / cap.
- **Manual (documented in README):** load `dist/chrome` (Chrome) / `dist/firefox`
  (Firefox), set an API key, run on `boo.world/match`, confirm decisions, swipes, the
  transition wait, and a forced 429 pause/resume.

## README contents

- What it does and the required Gemini API key (where to get one).
- Build step: `node build.js`.
- Chrome: `chrome://extensions` → Developer mode → Load unpacked → `dist/chrome`.
- Firefox: `about:debugging` → This Firefox → Load Temporary Add-on → pick
  `dist/firefox/manifest.json`.
- How to set the API key, model, preferences prompt, and swipe delay.
- Rate-limit behavior explanation and troubleshooting.
- A note that selectors may need updating if Boo changes its markup
  (point at `selectors.js`).

## Risks / open questions

- DOM selectors are brittle (hashed utility classes); mitigated by centralizing in
  `selectors.js` and preferring ids/aria-labels.
- Multi-photo access may require clicking to load additional photos; current design
  captures what is in the DOM and can be extended to cycle photos after live testing.
- `gemini-3.1-flash-lite` is the configured default; the model field is editable so it
  can be swapped if the name/availability differs in the user's API tier.
