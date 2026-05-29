import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyStats,
  recordDecision,
  recordError,
  ageBucket,
  likeRate,
  topEntries,
} from '../src/stats.js';

test('emptyStats has the expected shape', () => {
  const s = emptyStats();
  assert.deepEqual(s.lifetime, { swipes: 0, likes: 0, passes: 0 });
  assert.deepEqual(s.tokens, { prompt: 0, candidates: 0, total: 0, calls: 0 });
  assert.equal(typeof s.attributes.liked.mbti, 'object');
  assert.deepEqual(s.sessions, []);
});

test('ageBucket maps ages to buckets', () => {
  assert.equal(ageBucket('22'), '18-24');
  assert.equal(ageBucket(27), '25-29');
  assert.equal(ageBucket('35'), '30-39');
  assert.equal(ageBucket('41'), '40+');
  assert.equal(ageBucket('16'), '<18');
  assert.equal(ageBucket(null), 'unknown');
  assert.equal(ageBucket('abc'), 'unknown');
});

test('recordDecision tallies a "right" into likes + liked attributes', () => {
  const profile = { mbti: 'INFJ', zodiac: 'Aquarius', gender: 'female', age: '22',
    location: 'Tacloban', interests: ['gaming', 'music'] };
  const s = recordDecision(emptyStats(), {
    decision: 'right', profile, model: 'gemini-3.1-flash-lite',
    usage: { prompt: 100, candidates: 5, total: 105 },
  });
  assert.equal(s.lifetime.swipes, 1);
  assert.equal(s.lifetime.likes, 1);
  assert.equal(s.lifetime.passes, 0);
  assert.equal(s.attributes.liked.mbti.INFJ, 1);
  assert.equal(s.attributes.liked.ageBucket['18-24'], 1);
  assert.equal(s.attributes.liked.interests.gaming, 1);
  assert.equal(s.attributes.liked.interests.music, 1);
  assert.equal(s.attributes.passed.mbti.INFJ, undefined);
  assert.deepEqual(s.tokens, { prompt: 100, candidates: 5, total: 105, calls: 1 });
});

test('recordDecision tallies a "left" into passes + passed attributes', () => {
  const s = recordDecision(emptyStats(), {
    decision: 'left', profile: { mbti: 'ENTP', interests: [] },
  });
  assert.equal(s.lifetime.passes, 1);
  assert.equal(s.attributes.passed.mbti.ENTP, 1);
  assert.equal(s.tokens.calls, 0); // no usage passed
});

test('recordDecision accumulates across calls', () => {
  let s = emptyStats();
  s = recordDecision(s, { decision: 'right', profile: { mbti: 'INFJ', interests: [] } });
  s = recordDecision(s, { decision: 'right', profile: { mbti: 'INFJ', interests: [] } });
  s = recordDecision(s, { decision: 'left', profile: { mbti: 'INFJ', interests: [] } });
  assert.equal(s.lifetime.swipes, 3);
  assert.equal(s.attributes.liked.mbti.INFJ, 2);
  assert.equal(s.attributes.passed.mbti.INFJ, 1);
});

test('recordError maps error kinds to counters', () => {
  let s = emptyStats();
  s = recordError(s, 'rate_limit');
  s = recordError(s, 'auth');
  s = recordError(s, 'image_fail');
  s = recordError(s, 'server'); // -> other
  assert.equal(s.errors.rateLimit, 1);
  assert.equal(s.errors.auth, 1);
  assert.equal(s.errors.imageFail, 1);
  assert.equal(s.errors.other, 1);
});

test('likeRate is a 0-100 percentage', () => {
  assert.equal(likeRate(emptyStats()), 0);
  const s = emptyStats();
  s.lifetime.swipes = 4;
  s.lifetime.likes = 1;
  assert.equal(likeRate(s), 25);
});

test('topEntries returns the highest-count keys, descending', () => {
  const obj = { a: 3, b: 9, c: 1, d: 5 };
  assert.deepEqual(topEntries(obj, 2), [['b', 9], ['d', 5]]);
  assert.deepEqual(topEntries({}, 3), []);
});
