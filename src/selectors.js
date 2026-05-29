// All brittle DOM lookups live here. Boo uses hashed utility classes, so we
// prefer stable ids and aria-labels. If the site markup changes, update THIS file.

export const SELECTORS = {
  // Profile image CDN. We collect every <img> whose src matches this.
  imageUrl: 'img[src*="images.prod.boo.dating"]',

  name: '#profileFirstName',
  location: '#profileLocation',

  // Gender + age badge: an icon (female_icon/male_icon) followed by the age <p>.
  genderIcon: 'img[src*="female_icon"], img[src*="male_icon"]',
  mbtiIcon: 'img[src*="mbti"]',
  zodiacIcon: 'img[src*="horoscopes"]',

  // Swipe actions.
  loveButton: '#loveButton button[aria-label="Love"]',
  passButton: '#passButton button[aria-label="Pass"]',
};

// Helper: find the value <p> that immediately follows a small icon <img>.
export function valueAfterIcon(doc, iconSelector, onlyVisible = false) {
  const isVisible = (el) => {
    if (!el || el.offsetParent === null) return false;
    const rect = el.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0 && 
           rect.right > 0 && rect.bottom > 0 && 
           rect.left < window.innerWidth && rect.top < window.innerHeight;
  };
  
  const icons = Array.from(doc.querySelectorAll(iconSelector));
  const icon = onlyVisible
    ? icons.find(isVisible)
    : icons[0];
  if (!icon) return null;
  const sib = icon.nextElementSibling;
  return sib ? sib.textContent.trim() : null;
}
