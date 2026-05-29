import { SELECTORS, valueAfterIcon } from './selectors.js';

function isVisible(el) {
  if (!el || el.offsetParent === null) return false;
  const rect = el.getBoundingClientRect();
  return rect.width > 0 && rect.height > 0 && 
         rect.right > 0 && rect.bottom > 0 && 
         rect.left < window.innerWidth && rect.top < window.innerHeight;
}

function getVisible(doc, sel) {
  return Array.from(doc.querySelectorAll(sel)).find(isVisible);
}

// Pure: takes a Document, returns a plain profile object. No globals.
export function scrapeProfile(doc) {
  const text = (sel) => {
    const el = getVisible(doc, sel);
    return el ? el.textContent.trim() : null;
  };

  const genderIcon = getVisible(doc, SELECTORS.genderIcon);
  let gender = null;
  if (genderIcon) {
    const src = genderIcon.getAttribute('src') || '';
    gender = src.includes('female') ? 'female' : 'male';
  }

  return {
    name: text(SELECTORS.name),
    age: valueAfterIcon(doc, SELECTORS.genderIcon, true),
    gender,
    location: text(SELECTORS.location),
    mbti: valueAfterIcon(doc, SELECTORS.mbtiIcon, true),
    zodiac: valueAfterIcon(doc, SELECTORS.zodiacIcon, true),
    lookingFor: scrapeLookingFor(doc),
    bio: scrapeBio(doc),
    interests: scrapeInterests(doc),
    languages: scrapeLanguages(doc),
    imageUrls: profileImages(doc),
  };
}

export function hasProfileCard(doc) {
  return !!getVisible(doc, SELECTORS.name);
}

// Only the ACTIVE card's photos.
export function profileImages(doc) {
  let root = doc;
  const name = getVisible(doc, SELECTORS.name);
  if (name) {
    let el = name;
    while (el && el !== doc.body && el.parentElement) {
      if (el.querySelector && el.querySelector(SELECTORS.imageUrl)) {
        root = el;
        break;
      }
      el = el.parentElement;
    }
  }
  return [
    ...new Set(
      Array.from(root.querySelectorAll(SELECTORS.imageUrl))
        .filter(isVisible)
        .map((img) => img.getAttribute('src'))
        .filter(Boolean)
    ),
  ];
}

function findByText(doc, tag, value) {
  const lowerValue = value.toLowerCase();
  return Array.from(doc.querySelectorAll(tag)).find(
    (el) => el.textContent.trim().toLowerCase() === lowerValue && isVisible(el)
  ) || null;
}

// "LOOKING FOR" label -> the next element's text.
function scrapeLookingFor(doc) {
  const label = findByText(doc, 'p', 'looking for');
  const chip = label && label.nextElementSibling;
  return chip ? chip.textContent.trim() : null;
}

// Extract all visible user-written text sections, including prompt questions and answers.
function scrapeBio(doc) {
  const bios = [];
  const textNodes = Array.from(doc.querySelectorAll('p.whitespace-pre-wrap')).filter(isVisible);
  
  for (const node of textNodes) {
    let block = '';
    // Check if it's inside a prompt card with a bold title above it
    const card = node.closest('.shadow, div');
    if (card) {
      const boldTitle = card.querySelector('p.font-bold');
      if (boldTitle && isVisible(boldTitle)) {
        block += boldTitle.textContent.trim() + '\n';
      }
    }
    block += node.textContent.trim();
    if (block && !bios.includes(block)) { // Avoid duplicates if structure is weird
      bios.push(block);
    }
  }
  
  return bios.length > 0 ? bios.join('\n\n---\n\n') : null;
}

function scrapeInterests(doc) {
  const heading = findByText(doc, 'p', 'interests');
  const container = heading && heading.nextElementSibling;
  if (!container) return [];
  return Array.from(container.querySelectorAll('div[role="button"], .chip'))
    .filter(isVisible)
    .map((d) => d.textContent.trim().replace(/^#/, ''))
    .filter(Boolean);
}

function scrapeLanguages(doc) {
  const heading = findByText(doc, 'p', 'languages');
  const container = heading && heading.nextElementSibling;
  if (!container) return [];
  return Array.from(container.querySelectorAll('p'))
    .filter(isVisible)
    .map((p) => p.textContent.trim())
    .filter(Boolean);
}
