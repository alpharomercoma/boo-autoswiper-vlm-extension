// Pure analytics helpers. No globals — callers read/write storage around these.

function emptyAttr() {
  return { mbti: {}, zodiac: {}, gender: {}, ageBucket: {}, location: {}, interests: {} };
}

export function emptyStats() {
  return {
    lifetime: { swipes: 0, likes: 0, passes: 0 },
    tokens: { prompt: 0, candidates: 0, total: 0, calls: 0 },
    errors: { rateLimit: 0, auth: 0, parse: 0, imageFail: 0, other: 0 },
    attributes: { liked: emptyAttr(), passed: emptyAttr() },
    sessions: [],
  };
}

export function ageBucket(age) {
  const n = parseInt(age, 10);
  if (!Number.isFinite(n)) return 'unknown';
  if (n < 18) return '<18';
  if (n <= 24) return '18-24';
  if (n <= 29) return '25-29';
  if (n <= 39) return '30-39';
  return '40+';
}

function bump(obj, key) {
  if (key == null || key === '') return;
  obj[key] = (obj[key] || 0) + 1;
}

// Apply one swipe decision to the stats object (mutates and returns it).
export function recordDecision(stats, { decision, profile = {}, usage } = {}) {
  const s = stats || emptyStats();
  s.lifetime.swipes += 1;

  let bucket = null;
  if (decision === 'right') { s.lifetime.likes += 1; bucket = s.attributes.liked; }
  else if (decision === 'left') { s.lifetime.passes += 1; bucket = s.attributes.passed; }

  if (bucket) {
    bump(bucket.mbti, profile.mbti);
    bump(bucket.zodiac, profile.zodiac);
    bump(bucket.gender, profile.gender);
    bump(bucket.ageBucket, ageBucket(profile.age));
    bump(bucket.location, profile.location);
    for (const it of profile.interests || []) bump(bucket.interests, it);
  }

  if (usage) {
    s.tokens.prompt += usage.prompt || 0;
    s.tokens.candidates += usage.candidates || 0;
    s.tokens.total += usage.total || 0;
    s.tokens.calls += 1;
  }
  return s;
}

const ERROR_KIND_MAP = {
  rate_limit: 'rateLimit',
  auth: 'auth',
  parse: 'parse',
  image_fail: 'imageFail',
  network: 'other',
  server: 'other',
  bad_request: 'other',
};

export function recordError(stats, kind) {
  const s = stats || emptyStats();
  const key = ERROR_KIND_MAP[kind] || 'other';
  s.errors[key] = (s.errors[key] || 0) + 1;
  return s;
}

export function likeRate(stats) {
  const swipes = (stats && stats.lifetime && stats.lifetime.swipes) || 0;
  if (swipes === 0) return 0;
  return Math.round((stats.lifetime.likes / swipes) * 100);
}

// Highest-count [key, count] pairs, descending, capped to n.
export function topEntries(obj, n = 5) {
  return Object.entries(obj || {})
    .sort((a, b) => b[1] - a[1])
    .slice(0, n);
}
