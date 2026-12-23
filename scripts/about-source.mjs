import {readFile} from 'node:fs/promises';
import {join} from 'node:path';


const TEXT_KEYS = [
  'heroTitle', 'heroSubtitle',
  'storyEyebrow', 'storyTitle',
  'missionEyebrow', 'missionTitle', 'missionLede', 'missionBody',
  'differenceEyebrow', 'differenceTitle', 'differenceIntro',
  'teamEyebrow', 'teamTitle', 'teamIntro', 'teamNote',
  // ctaBody and ctaNote were retired in August 2026: the block asked the
  // same question the homepage closing block asks, and the note repeated a
  // promise the booking form already makes where it matters.
  'ctaEyebrow', 'ctaTitle',
];

const LIST_SHAPES = {
  missionProof: ['place', 'craft'],
  differenceItems: ['title', 'text'],
  team: ['name', 'role', 'bio'],
  impactStats: ['value', 'label'],
  faqs: ['question', 'answer'],
};

function validateAbout(about, source) {
  if (!about || typeof about !== 'object') throw new Error(`${source} is missing About content`);
  for (const key of TEXT_KEYS) {
    if (typeof about[key] !== 'string' || !about[key].trim()) {
      throw new Error(`${source} is missing About copy for "${key}"`);
    }
  }
  if (!Array.isArray(about.storyParagraphs) || about.storyParagraphs.length === 0) {
    throw new Error(`${source} is missing the origin story paragraphs`);
  }
  for (const [list, fields] of Object.entries(LIST_SHAPES)) {
    if (!Array.isArray(about[list]) || about[list].length === 0) {
      throw new Error(`${source} is missing About "${list}"`);
    }
    for (const [index, entry] of about[list].entries()) {
      for (const field of fields) {
        if (!entry?.[field]) throw new Error(`${source} ${list}[${index}] is missing "${field}"`);
      }
      // A photo is optional, but a published one needs alt text and both
      // approval states, matching the gate the homepage already applies.
      if (list === 'team' && entry.photo?.src) {
        if (!entry.photo.alt) throw new Error(`${source} team[${index}] has a photo with no alt text`);
      }
    }
  }
  return about;
}

export async function loadLocalAboutContent(projectRoot) {
  const file = JSON.parse(await readFile(join(projectRoot, 'src/content/about.json'), 'utf8'));
  return validateAbout(file?.aboutPage, 'Local About content');
}

export async function loadAboutContent({localContent}) {
  return {content: localContent, source: 'local'};
}

export {TEXT_KEYS, LIST_SHAPES};
