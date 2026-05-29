# Boo Auto-Swiper v2 — Settings Page, Floating Widget & Analytics (Addendum)

**Date:** 2026-05-29
**Status:** Implemented
**Supersedes:** the popup-based control surface from the original design.

## Why

Make the extension professional and viable: move configuration to a dedicated page,
control the run from inside the website, and persist data worth analyzing.

## Surfaces (replaces the popup)

- **Settings & Analytics page** (`options.html`, opened in a tab) — all configuration
  *and* the analytics dashboard. The toolbar icon opens it (`action.onClicked` →
  `openOptionsPage`; `options_ui.open_in_tab = true`). No more browser-action popup.
- **Floating widget** (`widget.js`) — injected on `boo.world/match`, isolated in a
  **Shadow DOM** so Boo's CSS cannot affect it. Start/Stop toggle, live like/pass
  counters, status dot, settings (⚙) and collapse (▾) controls. Minimal dark theme.
- **Background worker** — unchanged role; additionally returns Gemini `usageMetadata`
  (token counts) per decision and opens the settings page on icon click.

## State & persistence (`storage.local`, site-wide)

Settings: `apiKey`, `model`, `prefs`, `delay`, `limitMode`, `limitValue`.

Runtime/session: `running`, `runOwner`, `swipeCount`, `runDeadline`, `sessionStart`,
`sessionLikes`, `sessionPasses`, `status`, `statusDetail`.

Analytics (`stats`) — produced by the pure `stats.js` module:

```
stats = {
  lifetime:   { swipes, likes, passes },              // likeRate() derived
  tokens:     { prompt, candidates, total, calls },
  errors:     { rateLimit, auth, parse, imageFail, other },
  attributes: { liked:  { mbti, zodiac, gender, ageBucket, location, interests },
                passed: { …same… } },                 // count maps
  sessions:   [ { start, end, durationMs, likes, passes, model, stopReason } ]  // cap 100
}
log = [ { t, name, decision, reason, model } ]          // rolling, cap 200
```

## Correctness: single runner

Each content-script instance gets a UUID (`INSTANCE`). `start()` writes
`runOwner = INSTANCE`; the loop exits if `runOwner` no longer matches (another tab took
over). On reload, an active run reclaims ownership and resumes. Prevents double-swiping
across tabs.

## Testing

`stats.js` is pure and unit-tested (`test/stats.test.js`): decision tallying into
lifetime + liked/passed attribute maps, token accumulation, error-kind mapping, age
bucketing, like-rate, and top-N entries. `gemini.js` gains a tested `extractUsage`.
Total suite: 21 `node:test` cases. Widget + page behavior is verified manually on the
live site (README documents the steps).

## Build changes

`build.js` now bundles three entrypoints (`background.js`, `content.js`, `options.js`)
and copies `options.html` / `options.css`. The popup files were removed. Both targets
still ship as classic scripts with the polyfill prepended once.
