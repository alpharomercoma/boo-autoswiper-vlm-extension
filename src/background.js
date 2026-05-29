import './browser-polyfill.js';
import { buildRequestBody, parseDecision, backoffDelay, classifyStatus, extractUsage } from './gemini.js';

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
        const decision = parseDecision(json);
        return { ...decision, usage: extractUsage(json), imageCount: images.length,
          requestedImages: (profile.imageUrls || []).length };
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
  if (msg && msg.type === 'openOptions') {
    browser.runtime.openOptionsPage();
    return Promise.resolve({ ok: true });
  }
});

// Toolbar icon opens the settings/dashboard page (no popup).
if (browser.action && browser.action.onClicked) {
  browser.action.onClicked.addListener(() => browser.runtime.openOptionsPage());
}
