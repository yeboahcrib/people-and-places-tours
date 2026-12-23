const SECTION_KEYS = [
  'hero', 'founderStory', 'waysToExperience', 'tripMoments',
  'reviewsAndTrust', 'planningProcess', 'finalInvitation',
];

const clone = value => structuredClone(value);

function safeCta(cta, sectionKey) {
  if (!cta) return undefined;
  const href = String(cta.destination || '').trim();
  if (!cta.label || !/^(?:[a-z0-9][a-z0-9-]*\.html(?:\?[^\s]*)?|https:\/\/[^\s]+)$/i.test(href)) {
    throw new Error(`Sanity homepage section ${sectionKey} has an invalid CTA`);
  }
  return {label: cta.label, href, external: Boolean(cta.external)};
}

/**
 * Copy the fields an editor actually filled in over the committed ones.
 *
 * A blank field in the Studio means "I have not written this yet", never "make
 * this empty on the website". Only defined, non-empty values are copied, so a
 * half-finished entry keeps the rest of its committed text.
 */
function overlay(base, fields) {
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === null || value === '') continue;
    base[key] = value;
  }
  return base;
}

/**
 * A photo is only usable once the editor has confirmed it is real and approved
 * for the website. Anything else returns undefined, which `overlay` skips —
 * so the committed photo stays until the new one is ready.
 */
// What each slot measures at its widest.
// and never asks for more than the uploaded master holds.
const SLOT_WIDTH = {
  hero: 1440,
  banner: 1440,
  pathway: 660,
  moment: 520,
  portrait: 320,
  flexible: 720,
};

export const FLEX_LAYOUTS = ['photoBeside', 'cards', 'quote', 'invitation'];

/**
 * Turn the sections an editor added into the homepage's render plan.
 *
 * The seven built-in sections are fixed and ordered; an added section says
 * where it goes relative to them ("top", or "after:waysToExperience"). Two sections
 * claiming the same slot are separated by `positionWithinPlacement`, and then
 * by name, so the order is always deterministic rather than dependent on the
 * order Sanity happened to return them in.
 *
 * A section is only planned in if it is switched on, uses a layout this site
 * can render, and has the content that layout needs — an editor part-way
 * through writing one has it invisible rather than half-published.
 */
function planSections(flexible) {
  const bySlot = new Map([['top', []], ...SECTION_KEYS.map(key => [`after:${key}`, []])]);

  for (const entry of flexible || []) {
    if (!entry?.visible) continue;
    if (!FLEX_LAYOUTS.includes(entry.layout)) {
      console.warn(`Extra homepage section "${entry?.title || 'untitled'}" uses a layout this site cannot render (${entry?.layout || 'none'}) — leaving it off.`);
      continue;
    }
    const slot = bySlot.get(entry.placement);
    if (!slot) {
      console.warn(`Extra homepage section "${entry.title}" has no valid position on the page — leaving it off.`);
      continue;
    }
    const section = {
      layout: entry.layout,
      title: entry.title,
      tone: entry.tone === 'dark' ? 'dark' : 'light',
      eyebrow: entry.eyebrow || undefined,
      headline: entry.headline || undefined,
      body: entry.body || undefined,
      image: usablePhoto(entry.image),
      imageSide: entry.imageSide === 'left' ? 'left' : 'right',
      quote: entry.quote || undefined,
      attribution: entry.attribution || undefined,
      reassurance: entry.reassurance || undefined,
      cards: (entry.cards || [])
        .filter(card => card?.title)
        .map(card => ({title: card.title, text: card.text || '', href: card.href || undefined, image: usablePhoto(card.image)})),
      // A malformed button is the editor's mistake to fix, not a reason to
      // fail the deploy — drop the button, keep the section, say so.
      ctas: (entry.ctas || []).map(cta => {
        try {
          return safeCta(cta, `extra section "${entry.title}"`);
        } catch {
          console.warn(`Extra homepage section "${entry.title}" has a button with an invalid link — leaving that button off.`);
          return undefined;
        }
      }).filter(Boolean),
    };
    if (!isFlexSectionRenderable(section)) {
      console.warn(`Extra homepage section "${entry.title}" is switched on but has nothing to show yet — leaving it off. ${FLEX_NEEDS[section.layout]}`);
      continue;
    }
    slot.push({...section, sortKey: [entry.positionWithinPlacement ?? 1, entry.title || '']});
  }

  const plan = [];
  const drain = slot => {
    for (const section of (bySlot.get(slot) || []).sort((a, b) =>
      a.sortKey[0] - b.sortKey[0] || String(a.sortKey[1]).localeCompare(String(b.sortKey[1])))) {
      const {sortKey, ...rest} = section;
      plan.push(rest);
    }
  };
  drain('top');
  for (const key of SECTION_KEYS) {
    plan.push({key});
    drain(`after:${key}`);
  }
  return plan;
}

const FLEX_NEEDS = {
  photoBeside: 'It needs a heading or an approved photo.',
  cards: 'It needs at least one card with a heading.',
  quote: 'It needs the quote itself.',
  invitation: 'It needs a heading.',
};

function isFlexSectionRenderable(section) {
  if (section.layout === 'photoBeside') return Boolean(section.headline || section.image?.src);
  if (section.layout === 'cards') return section.cards.length > 0;
  if (section.layout === 'quote') return Boolean(section.quote);
  if (section.layout === 'invitation') return Boolean(section.headline);
  return false;
}

export async function loadHomepageContent({localContent}) {
  return {content: localContent, source: 'local'};
}

export {SECTION_KEYS};
