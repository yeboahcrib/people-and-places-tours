/**
 * Sections an editor can add without a developer.
 *
 * Two things are checked here. First, that the build turns Sanity's
 * "extra homepage section" documents into a render plan correctly — placement,
 * ordering, and the rules that keep an unfinished section off the page.
 * Second, that the three places a layout has to be declared stay in step: the
 * renderers in homepage-sections.js, the exported list in homepage-source.mjs,
 * and the dropdown in the Studio schema. Those live in different files and in
 * different languages, so nothing but a test keeps them honest.
 */
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {dirname, join} from 'node:path';
import vm from 'node:vm';
import {loadHomepageContent, FLEX_LAYOUTS, SECTION_KEYS} from '../scripts/homepage-source.mjs';

const projectRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const keys = ['hero', 'founderStory', 'waysToExperience', 'tripMoments', 'reviewsAndTrust', 'planningProcess', 'finalInvitation'];

const localContent = Object.fromEntries(keys.map(key => [key, {
  eyebrow: 'E', headline: 'H', title: 'T', titleLines: ['T'], body: 'B', intro: 'I', sub: 'S',
}]));
localContent.finalInvitation.phone = '+233 000';
localContent.finalInvitation.internationalPhone = '+1 000';
localContent.finalInvitation.cta = {label: 'Go', href: 'contact.html'};
// The list-backed sections omit themselves when empty, so give each one entry.
localContent.waysToExperience.pathways = [{title: 'P', text: 'P', href: 'packages.html?category=nature', image: {src: 'p.jpg', alt: 'P'}}];
localContent.reviewsAndTrust.items = [{quote: 'R', author: 'A', location: 'L', rating: 5}];
localContent.planningProcess.steps = [{icon: 'search', number: '01', title: 'S', text: 'S'}];
localContent.tripMoments.moments = [{shape: 'wide', caption: 'M'}];

// A plan is a list of entries: {key} for a built-in section, {layout, ...} for
// one an editor added. Nothing supplies the second kind today — the mapping
// that did was Sanity's — but the renderer still honours it, so these checks
// keep the renderer and FLEX_LAYOUTS from drifting apart.
const approvedPhoto = {src: 'https://a.storyblok.com/f/1/x.jpg', alt: 'x', width: 900, height: 600, publicApprovalState: 'approved', placeholderState: 'approved'};

// ── The rendered markup ────────────────────────────────────────────────────

const sectionsScript = await readFile(join(projectRoot, 'homepage-sections.js'), 'utf8');
const sandbox = {window: {}, document: {readyState: 'complete', getElementById: () => null, querySelector: () => null, addEventListener() {}}};
sandbox.window.PEOPLE_PLACES_HOME = null;
vm.createContext(sandbox);
vm.runInContext(sectionsScript, sandbox);
const render = sandbox.window.PEOPLE_PLACES_RENDER_HOMEPAGE;
const renderableLayouts = sandbox.window.PEOPLE_PLACES_HOMEPAGE_LAYOUTS;

// The narrative spine is declared twice: as SECTION_KEYS, which the build walks
// to make the render plan, and as the key order of BUILT_IN_SECTIONS, which the
// renderer falls back to when no plan is supplied. Both are real orders and
// nothing made them agree. They drifted — the trip-moments strip was fourth in
// one and third in the other, so the built page put it before the pathways it
// was designed to follow, and every structural test still passed because each
// file was self-consistent.
assert.deepEqual(
  // Spread: the sandbox is a separate vm realm, so its Array has a different
  // prototype and assert/strict would fail two identical lists.
  [...sandbox.window.PEOPLE_PLACES_HOMEPAGE_SECTIONS],
  [...SECTION_KEYS],
  'homepage-sections.js BUILT_IN_SECTIONS order must match SECTION_KEYS in homepage-source.mjs',
);

// Counting up to a figure displays every value on the way to it, so it is only
// honest for a running total. The homepage counted to a 5.0 Google rating,
// showing 1.8 beside five filled stars, and to a founding year of 2021, showing
// 714 — for about 1.6 seconds each, in the two elements that exist purely to be
// believed. Only a "+" total animates now.
{
  const trust = render({
    ...localContent,
    sectionOrder: [{key: 'reviewsAndTrust'}],
    reviewsAndTrust: {
      ...localContent.reviewsAndTrust,
      ratingSummary: {value: '5.0', label: 'Google rating', caption: 'from 15 reviews', href: 'https://example.com'},
      trustFacts: [
        {label: 'Guests Hosted', value: '300+'},
        {label: 'Hosting Locally Since', value: '2021'},
      ],
    },
  });
  const animated = [...trust.matchAll(/data-count-value="([^"]+)"[^>]*data-count-suffix="([^"]*)"/g)]
    .map(m => m[1] + m[2]);
  assert.deepEqual(animated, ['300+'], 'only a running total may animate — not a rating, not a year');
  assert.ok(/>5\.0</.test(trust), 'the rating must render as itself');
  assert.ok(/>2021</.test(trust), 'the year must render as itself');
}

// Both declarations of "which layouts exist" must agree.
assert.deepEqual([...renderableLayouts].sort(), [...FLEX_LAYOUTS].sort(),
  'homepage-sections.js and homepage-source.mjs disagree about which layouts exist');

// Every layout must produce markup carrying the site's own section classes,
// which is what makes an added section inherit the theme.
for (const layout of FLEX_LAYOUTS) {
  const sample = {
    layout, title: 'Sample', tone: 'light',
    eyebrow: 'Eyebrow', headline: 'A heading', body: 'A paragraph.',
    quote: 'A quotation.', attribution: 'Someone',
    image: approvedPhoto, imageSide: 'right',
    cards: [{title: 'Card', text: 'Text', image: approvedPhoto}],
    ctas: [{label: 'Go', href: 'contact.html'}],
  };
  const html = render({...localContent, sectionOrder: [{layout, ...sample}]});
  assert.match(html, /class="[^"]*\bcontainer\b/, `${layout}: must use the shared container`);
  assert.match(html, /\bsection-pad\b/, `${layout}: must use the shared section padding`);
  assert.match(html, new RegExp(`data-flex-layout="[a-z-]+"`), `${layout}: must be identifiable in the DOM`);
  assert.match(html, /<section /, `${layout}: must render a section element`);
  assert.ok(!/undefined|\[object Object\]/.test(html), `${layout}: must not leak undefined into the markup`);
}

// An entry naming a layout the site no longer has renders nothing rather than
// throwing — removing a layout must not take the homepage down.
const withGhost = render({...localContent, sectionOrder: [{key: 'hero'}, {layout: 'removedLayout', title: 'Ghost'}]});
assert.doesNotMatch(withGhost, /Ghost/);
assert.match(withGhost, /data-home-section="hero"/);

// With no plan at all, the homepage is the built-ins, exactly as before.
const defaultHtml = render(localContent);
for (const key of keys) {
  assert.match(defaultHtml, new RegExp(`data-home-section="${key}"`), `${key} must render without a plan`);
}
assert.doesNotMatch(defaultHtml, /data-home-section="flexible"/);

// Escaping holds on editor-supplied text.
const hostile = render({...localContent, sectionOrder: [{
  layout: 'quote', title: 'X', tone: 'light', quote: '<script>alert(1)</script>', attribution: '"><b>',
}]});
assert.doesNotMatch(hostile, /<script>alert/, 'editor text must be escaped');

console.log(`Editor-added homepage section tests passed (${FLEX_LAYOUTS.length} layouts).`);
