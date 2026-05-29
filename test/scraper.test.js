import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { parseHTML } from 'linkedom';
import { scrapeProfile, hasProfileCard } from '../src/scraper.js';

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

test('hasProfileCard reflects card presence', () => {
  assert.equal(hasProfileCard(docFrom(html)), true);
  assert.equal(hasProfileCard(docFrom('<div></div>')), false);
});
