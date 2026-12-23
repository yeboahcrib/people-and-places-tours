import assert from 'node:assert/strict';
import {loadHomepageContent, SECTION_KEYS, FLEX_LAYOUTS} from '../scripts/homepage-source.mjs';

// The homepage used to be assembled from Sanity documents, and most of this
// file tested that mapping. The homepage comes from the committed content with
// Storyblok over the top of it now — tests/storyblok-homepage.mjs covers the
// layer that can change it, and tests/homepage-layouts.mjs covers the renderer.
// What is left here is the loader's own contract.

const keys = [...SECTION_KEYS];
const localContent = Object.fromEntries(keys.map(key => [key, {
  eyebrow: 'Local eyebrow', headline: 'Local headline', title: 'Local title',
  titleLines: ['Local title'], body: 'Local body', intro: 'Local intro',
}]));

const loaded = await loadHomepageContent({localContent});
assert.equal(loaded.source, 'local');
assert.equal(loaded.content, localContent, 'the committed content is handed on as it is');

// The catalogue and every page of copy were once gated on an environment
// variable, and a stale one failed a production deploy in December 2026. No
// environment may change what this loader returns.
for (const env of [
  {},
  {SANITY_STUDIO_PROJECT_ID: 'project-123', SANITY_STUDIO_DATASET: 'production'},
  {SANITY_STUDIO_PROJECT_ID: 'REPLACE_WITH_PROJECT_ID'},
]) {
  const result = await loadHomepageContent({localContent, env});
  assert.equal(result.source, 'local', 'no environment may introduce another source');
  assert.equal(result.content, localContent);
}

// The seven built-in sections are the spine of the page, and the four editor
// layouts are what an added section may be. Both lists are read elsewhere.
assert.equal(keys.length, 7, 'the homepage spine is seven sections');
assert.deepEqual([...FLEX_LAYOUTS].sort(), ['cards', 'invitation', 'photoBeside', 'quote']);

console.log(`Homepage source contract tests passed (${keys.length} sections, ${FLEX_LAYOUTS.length} layouts).`);
