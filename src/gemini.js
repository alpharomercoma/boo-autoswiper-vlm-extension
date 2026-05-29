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
    `and the profile details below. Be decisive. Keep "reason" to at most 10 words.\n\n` +
    `Profile details (JSON):\n${JSON.stringify(profile)}`;

  const parts = [{ text: instruction }];
  for (const img of images) {
    parts.push({ inline_data: { mime_type: img.mimeType, data: img.data } });
  }

  return {
    contents: [{ parts }],
    generationConfig: {
      responseMimeType: 'application/json',
      responseSchema: DECISION_SCHEMA,
      maxOutputTokens: 150,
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

// Pull token usage from a generateContent response (zeros if missing).
export function extractUsage(resp) {
  const u = (resp && resp.usageMetadata) || {};
  return {
    prompt: u.promptTokenCount || 0,
    candidates: u.candidatesTokenCount || 0,
    total: u.totalTokenCount || 0,
  };
}

export function classifyStatus(status) {
  if (status === 429) return 'rate_limit';
  if (status === 401 || status === 403) return 'auth';
  if (status >= 500) return 'server';
  if (status >= 400) return 'bad_request';
  return 'ok';
}
