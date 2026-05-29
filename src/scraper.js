import { SELECTORS, valueAfterIcon } from './selectors.js';

// Pure: takes a Document, returns a plain profile object. No globals.
export function scrapeProfile(doc) {
  const text = (sel) => {
    const el = doc.querySelector(sel);
    return el ? el.textContent.trim() : null;
  };

  const genderIcon = doc.querySelector(SELECTORS.genderIcon);
  let gender = null;
  if (genderIcon) {
    const src = genderIcon.getAttribute('src') || '';
    gender = src.includes('female') ? 'female' : 'male';
  }

  const imageUrls = [
    ...new Set(
      Array.from(doc.querySelectorAll(SELECTORS.imageUrl))
        .map((img) => img.getAttribute('src'))
        .filter(Boolean)
    ),
  ];

  return {
    name: text(SELECTORS.name),
    age: valueAfterIcon(doc, SELECTORS.genderIcon),
    gender,
    location: text(SELECTORS.location),
    mbti: valueAfterIcon(doc, SELECTORS.mbtiIcon),
    zodiac: valueAfterIcon(doc, SELECTORS.zodiacIcon),
    lookingFor: scrapeLookingFor(doc),
    bio: scrapeBio(doc),
    interests: scrapeInterests(doc),
    languages: scrapeLanguages(doc),
    imageUrls,
  };
}

export function hasProfileCard(doc) {
  return !!doc.querySelector(SELECTORS.name);
}

// "LOOKING FOR" label -> the next chip element's text.
function scrapeLookingFor(doc) {
  const label = findByText(doc, 'p', 'LOOKING FOR');
  const chip = label && label.nextElementSibling;
  return chip ? chip.textContent.trim() : null;
}

// Bio lives inside the same card as the LOOKING FOR label.
function scrapeBio(doc) {
  const label = findByText(doc, 'p', 'LOOKING FOR');
  const card = label && label.closest('.shadow, div');
  if (!card) return null;
  const p = card.querySelector('.whitespace-pre-wrap');
  return p ? p.textContent.trim() : null;
}

function scrapeInterests(doc) {
  const heading = findByText(doc, 'p', 'Interests');
  const container = heading && heading.nextElementSibling;
  if (!container) return [];
  return Array.from(container.querySelectorAll('div'))
    .map((d) => d.textContent.trim().replace(/^#/, ''))
    .filter(Boolean);
}

function scrapeLanguages(doc) {
  const heading = findByText(doc, 'p', 'Languages');
  const container = heading && heading.nextElementSibling;
  if (!container) return [];
  return Array.from(container.querySelectorAll('p'))
    .map((p) => p.textContent.trim())
    .filter(Boolean);
}

// Find the first element of `tag` whose trimmed text exactly equals `value`.
function findByText(doc, tag, value) {
  return (
    Array.from(doc.querySelectorAll(tag)).find(
      (el) => el.textContent.trim() === value
    ) || null
  );
}
