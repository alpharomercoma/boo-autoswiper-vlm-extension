import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  buildRequestBody,
  parseDecision,
  backoffDelay,
  classifyStatus,
  extractUsage,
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

test('extractUsage pulls token counts from usageMetadata', () => {
  const resp = { usageMetadata: { promptTokenCount: 10, candidatesTokenCount: 4, totalTokenCount: 14 } };
  assert.deepEqual(extractUsage(resp), { prompt: 10, candidates: 4, total: 14 });
});

test('extractUsage defaults to zeros when absent', () => {
  assert.deepEqual(extractUsage({}), { prompt: 0, candidates: 0, total: 0 });
});

test('classifyStatus maps HTTP statuses to error kinds', () => {
  assert.equal(classifyStatus(429), 'rate_limit');
  assert.equal(classifyStatus(401), 'auth');
  assert.equal(classifyStatus(403), 'auth');
  assert.equal(classifyStatus(500), 'server');
  assert.equal(classifyStatus(503), 'server');
  assert.equal(classifyStatus(400), 'bad_request');
});
