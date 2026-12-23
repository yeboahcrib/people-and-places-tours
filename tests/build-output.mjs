import assert from 'node:assert/strict';
import {access, readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {INTERNAL_PAGES, SHELL_LESS_PAGES} from '../scripts/shared-shell.mjs';
import {loadLocalTours} from '../scripts/local-render-source.mjs';
import {STORYBLOK_MULTI_DAY_REGISTRY} from '../scripts/storyblok-tour-source.mjs';

const output = new URL('../dist/', import.meta.url);
const outputPath = decodeURIComponent(output.pathname);
const exists = path => access(join(outputPath, path)).then(() => true, () => false);

// In coming-soon mode the build deliberately emits one page, so the checks
// below — which describe the whole site — do not apply. This asserts what that
// mode actually promises: a holding page that is contactable, and that no
// crawler is invited to index.
if (process.env.COMING_SOON === 'true') {
  const page = await readFile(join(outputPath, 'index.html'), 'utf8');
  assert(/<meta name="robots" content="noindex/.test(page), 'the holding page must not be indexable');
  assert(/wa\.me\//.test(page), 'the holding page must offer WhatsApp');
  assert(/tel:\+?\d/.test(page), 'the holding page must offer a phone number');
  assert(/mailto:[^"]+@/.test(page), 'the holding page must offer an email address');
  assert(!(await exists('sitemap.xml')),
    'the holding page build must not ship a sitemap inviting a crawler in');
  const robots = await readFile(join(outputPath, 'robots.txt'), 'utf8');
  assert(/Disallow: \/$/m.test(robots), 'robots.txt must disallow crawling while the hold is up');
  console.log('Coming-soon holding page checks passed.');
  process.exit(0);
}

for (const required of [
  'index.html',
  'contact.html',
  'thanks.html',
  'style.css',
  'script.js',
  '_headers',
  'health.json',
  '.well-known/security.txt',
]) {
  assert(await exists(required), `Build output is missing ${required}`);
}

// The lightbox keeps visible next/previous controls on larger screens, but a
// phone uses a direct horizontal swipe instead. These strings live in the
// generated browser script, so checking dist catches an accidental removal
// during a later static build.
{
  const generatedScript = await readFile(join(outputPath, 'script.js'), 'utf8');
  assert.match(generatedScript, /@media \(max-width:640px\)\{\.lb-prev,\.lb-next\{display:none;\}\}/,
    'the mobile lightbox must hide its on-screen next/previous buttons');
  assert.match(generatedScript, /lb\.addEventListener\('pointerdown'/,
    'the lightbox must record the start of a swipe');
  assert.match(generatedScript, /lb\.addEventListener\('pointerup'/,
    'the lightbox must handle horizontal swipe navigation');
}

for (const privatePath of ['docs', 'tests', 'studio', 'functions', 'package.json', 'CLAUDE.md', 'README.md']) {
  assert(!(await exists(privatePath)), `Private source was published: ${privatePath}`);
}

const generatedHtmlFiles = (await readdir(outputPath)).filter(entry => entry.endsWith('.html'));
for (const file of generatedHtmlFiles) {
  const html = await readFile(join(outputPath, file), 'utf8');
  assert(!html.includes('{{'), `${file} contains an unresolved template token`);

  // The link-in-bio page is the one page deliberately outside the shell. The
  // exemption is asserted rather than skipped: it must carry no navigation and
  // no footer, and it must still render the phone number from site settings,
  // so it cannot drift into a half-shell state without this failing.
  /* The dashboard is not a page of the website. It carries no navigation and
     no footer for the same reason it carries no contact details: it is an
     internal tool that happens to share an origin, and every piece of the site
     it borrowed would be another piece to keep in step. Asserted rather than
     skipped, so it cannot quietly grow a shell. */
  if (INTERNAL_PAGES.has(file)) {
    assert.equal((html.match(/<!-- shared: navigation -->/g) || []).length, 0,
      `${file} is internal and should not carry the shared navigation`);
    assert.equal((html.match(/<!-- shared: footer -->/g) || []).length, 0,
      `${file} is internal and should not carry the shared footer`);
    assert.match(html, /name="robots"[^>]*noindex/i,
      `${file} is internal and must never be indexable`);
    continue;
  }

  if (SHELL_LESS_PAGES.has(file)) {
    assert.equal((html.match(/<!-- shared: navigation -->/g) || []).length, 0,
      `${file} is shell-less and should not carry the shared navigation`);
    assert.equal((html.match(/<!-- shared: footer -->/g) || []).length, 0,
      `${file} is shell-less and should not carry the shared footer`);
    assert(html.includes('href="tel:+233503673473"'),
      `${file} did not render site settings`);
    // Beside Instagram and TikTok: the same address the contact page shows,
    // opened in the visitor's own mail app rather than a new tab.
    const siteEmail = JSON.parse(await readFile(new URL('../src/content/site.json', import.meta.url), 'utf8')).siteSettings.email;
    const emailLink = html.match(/<a href="mailto:[^"]+"[^>]*data-go-link="email"[^>]*>/)?.[0] || '';
    assert(emailLink.includes(`href="mailto:${siteEmail}"`), `${file} does not link the site email (${siteEmail}) from its social strip`);
    assert(/aria-label="Email [^"]+"/.test(emailLink), `${file}'s email icon has no accessible name`);
    assert(!/target=/.test(emailLink), `${file}'s email link should open the mail app, not a new tab`);
    // Visitors arrive here from a phone. The two planning links land on what
    // they name, not on the top of a long page they then have to scroll.
    const landing = {experiences: ['packages.html', 'tours-grid'], custom: ['contact.html', 'booking-flow']};
    for (const [name, [page, anchor]] of Object.entries(landing)) {
      const href = html.match(new RegExp(`href="([^"]+)"[^>]*data-go-link="${name}"`))?.[1] || '';
      assert(href.endsWith(`#${anchor}`), `${file}: "${name}" should land on #${anchor}, got "${href}"`);
      const target = await readFile(new URL(page, output), 'utf8');
      assert(target.includes(`id="${anchor}"`), `${file}: #${anchor} is missing from ${page}`);
    }
    continue;
  }

  assert.equal((html.match(/<!-- shared: navigation -->/g) || []).length, 1, `${file} should contain one shared navigation`);
  assert(html.includes('href="tel:+233503673473"'), `${file} did not render site settings into navigation`);
  // Every page carries the footer, including thanks.html. A distraction-free
  // confirmation page is a legitimate design, but this one already carries the
  // full navigation and two onward links, so omitting only the footer gains no
  // focus and leaves the page ending in blank space below the hero.
  const footerCount = (html.match(/<!-- shared: footer -->/g) || []).length;
  assert.equal(footerCount, 1, `${file} should contain one canonical shared footer`);

  // `container` holds hero content inside the site's column. Without it the
  // heading and buttons sit flush against the window edge. It is a class on an
  // element rather than a rule in the stylesheet, so nothing else catches it
  // going missing.
  // Cloudflare serves /about and 308-redirects /about.html to it, so a link
  // written with the extension costs a redirect round trip.
  //
  // It also keeps one consistent style: script.js identifies the current page
  // from the URL, and mixing the two forms breaks the active navigation
  // highlight and the catalogue lookup on tour detail pages.
  const extensionLinks = (html.match(/\b(?:href|src)="[a-z0-9][a-z0-9-]*\.html(?:[?#][^"]*)?"/g) || []);
  assert.equal(extensionLinks.length, 0,
    `${file} still links to .html URLs, which redirect on Cloudflare: ${extensionLinks.slice(0, 3).join(', ')}`);

  const canonical = html.match(/rel="canonical" href="([^"]*)"/)?.[1];
  if (canonical) {
    assert(!canonical.endsWith('.html'),
      `${file} declares a canonical URL that redirects: ${canonical}`);
  }

  // Every stylesheet and script must carry a content hash.
  //
  // Cloudflare caches these for four hours and the _headers rule intended to
  // shorten that is not applied, so without a changing URL a returning visitor
  // runs stale JavaScript against new HTML after a deploy, with no error
  // raised.
  for (const asset of html.match(/\b(?:href|src)="[a-z0-9][a-z0-9-]*\.(?:css|js)(?:\?[^"]*)?"/g) || []) {
    assert.match(asset, /\?v=[a-f0-9]{10}"/,
      `${file} references an asset with no content hash, so a cached copy can outlive a deploy: ${asset}`);
  }

  // The booking form must post to our own Function on any build that has one.
  // Deciding this at runtime from the hostname cannot distinguish a custom
  // domain with a Function from one without, and getting it wrong routes
  // enquiries to the fallback endpoint with no error raised.
  const inquiryMode = html.match(/data-inquiry-mode="([^"]*)"/)?.[1];
  if (inquiryMode !== undefined) {
    const expected = process.env.CF_PAGES ? 'cloudflare' : 'fallback';
    assert.equal(inquiryMode, expected,
      `${file} has inquiry mode "${inquiryMode}" but this build should produce "${expected}"`);
  }

  for (const heroContent of html.match(/<div class="page-hero-content[^"]*"/g) || []) {
    assert(/\bcontainer\b/.test(heroContent),
      `${file} has a page hero without the container class, so its content will touch the window edge: ${heroContent}`);
  }
}

const health = JSON.parse(await readFile(join(outputPath, 'health.json'), 'utf8'));
assert.equal(health.status, 'ok');
assert.equal(health.service, 'people-and-places-website');
assert.equal(health.contentSource, 'local', 'the base layer under Storyblok is the committed content');
assert.equal(health.tourContentSource, 'local', 'the catalogue is the committed one');
const STORYBLOK_STANDARD_TOUR_STATES = new Set([
  'disabled',
  'missing-configuration',
  'unsupported-region',
  'not-applicable',
  'missing-story',
  'unavailable',
  'unauthorized',
  'pending-not-migrated',
  'withdrawn',
  'editorial-suppressed',
  'invalid-response',
  'invalid-content',
  'duplicate-slug',
  'duplicate-display-order',
  'applied',
]);

// The local registry owns public routes. Phase 3C may replace a standard
// tour's content at build time, but it must never infer or change the route
// from a Storyblok folder or story slug. The multi-day trips stay out of this
// registry: they run through their own gate, behind their own flag, and the
// set is read from that registry rather than named here — there are two of
// them now that Ghana at 70 exists.
const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const localTourRegistry = await loadLocalTours(projectRoot);
const multiDaySlugs = new Set(STORYBLOK_MULTI_DAY_REGISTRY.map(entry => entry.slug));
const multiDayTours = localTourRegistry.filter(tour => multiDaySlugs.has(tour.slug));
// Just Go Ghana is still in the catalogue, but withdrawn from sale on
// 23 December 2026; the block further down asserts what withdrawal means.
const justGoGhana = localTourRegistry.find(tour => tour.slug === 'just-go-ghana');
assert(justGoGhana, 'tours.js no longer contains the separately managed Just Go Ghana tour');
const standardTours = localTourRegistry.filter(tour => !multiDaySlugs.has(tour.slug));
assert.equal(multiDayTours.length, multiDaySlugs.size,
  'tours.js is missing a tour the multi-day registry names');
assert(standardTours.length > 0, 'tours.js has no standard tours to validate');

assert(health.storyblokStandardTourSources
  && typeof health.storyblokStandardTourSources === 'object'
  && !Array.isArray(health.storyblokStandardTourSources),
'health.json must report one Storyblok result for every standard tour');
const storyblokStandardTourSources = health.storyblokStandardTourSources;
assert.deepEqual(
  Object.keys(storyblokStandardTourSources).sort(),
  standardTours.map(tour => tour.slug).sort(),
  'Storyblok build health must cover exactly the standard-tour registry, never a multi-day tour',
);
for (const tour of standardTours) {
  assert(STORYBLOK_STANDARD_TOUR_STATES.has(storyblokStandardTourSources[tour.slug]),
    `health.json has an unknown Storyblok state for ${tour.slug}: ${storyblokStandardTourSources[tour.slug]}`);
}
assert.equal(storyblokStandardTourSources['just-go-ghana'], undefined,
  'Just Go Ghana must remain outside the standard-tour Storyblok registry');

assert(health.storyblokStandardTourSummary
  && typeof health.storyblokStandardTourSummary === 'object'
  && !Array.isArray(health.storyblokStandardTourSummary),
'health.json is missing its Storyblok standard-tour summary');
const storyblokStandardTourSummary = health.storyblokStandardTourSummary;
const appliedStoryblokSlugs = standardTours
  .filter(tour => storyblokStandardTourSources[tour.slug] === 'applied')
  .map(tour => tour.slug);
assert(Number.isInteger(storyblokStandardTourSummary.applied) && storyblokStandardTourSummary.applied >= 0,
  'Storyblok standard-tour health summary has an invalid applied count');
assert(Number.isInteger(storyblokStandardTourSummary.fallback) && storyblokStandardTourSummary.fallback >= 0,
  'Storyblok standard-tour health summary has an invalid fallback count');
assert.equal(storyblokStandardTourSummary.applied, appliedStoryblokSlugs.length,
  'Storyblok standard-tour health summary undercounts or overcounts applied records');
assert.equal(storyblokStandardTourSummary.fallback, standardTours.length - appliedStoryblokSlugs.length,
  'Storyblok standard-tour health summary must isolate fallbacks per tour');

const generatedPackages = await readFile(join(outputPath, 'packages.html'), 'utf8');
const escapeRegExp = value => String(value).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const cleanRoute = detailUrl => String(detailUrl).replace(/\.html$/, '');
const cardForSlug = (html, slug) => {
  const match = html.match(new RegExp(
    `<article\\b[^>]*\\bdata-tour-slug="${escapeRegExp(slug)}"[^>]*>[\\s\\S]*?<\\/article>`,
  ));
  assert(match, `packages.html has no card for ${slug}`);
  return match[0];
};

// The established browser script recreates the catalogue from tours.js after
// load. A Phase 3C build emits exactly one generated, public-content-only
// overlay when one or more standard tours were safely accepted. It must run
// after tours.js but before script.js, preserve the original registry order,
// and leave individual fallback tours alone.
const storyblokOverlayFile = 'storyblok-standard-tours-overlay.js';
const storyblokOverlayPresent = await exists(storyblokOverlayFile);
assert(!(await exists('storyblok-cape-coast-overlay.js')),
  'Phase 3C must replace the one-off Cape Coast browser overlay with one standard-tour overlay');
if (appliedStoryblokSlugs.length) {
  assert(storyblokOverlayPresent, 'an applied Storyblok build is missing its generic browser catalogue overlay');
  const overlay = await readFile(join(outputPath, storyblokOverlayFile), 'utf8');
  for (const slug of appliedStoryblokSlugs) {
    assert(overlay.includes(JSON.stringify(slug)),
      `the browser overlay does not contain the applied Storyblok tour ${slug}`);
  }
  assert(!/STORYBLOK_[A-Z0-9_]*TOKEN|api\.storyblok\.com|(?:[?&]token=)|\b(?:fetch|XMLHttpRequest)\b/i.test(overlay),
    'the browser overlay must contain mapped public content only, never a Storyblok credential or API request');

  const browserWindow = {PEOPLE_PLACES_TOURS: structuredClone(localTourRegistry)};
  new Function('window', overlay)(browserWindow);
  assert.deepEqual(
    browserWindow.PEOPLE_PLACES_TOURS.map(tour => tour.slug),
    localTourRegistry.map(tour => tour.slug),
    'the generic browser overlay must preserve registry order',
  );
  assert.equal(browserWindow.PEOPLE_PLACES_TOURS.length, localTourRegistry.length,
    'the generic browser overlay must not add or remove catalogue records');
  for (const tour of standardTours.filter(item => storyblokStandardTourSources[item.slug] !== 'applied')) {
    assert.deepEqual(browserWindow.PEOPLE_PLACES_TOURS.find(item => item.slug === tour.slug), tour,
      `a fallback ${tour.slug} record changed in the browser catalogue`);
  }
  assert.deepEqual(browserWindow.PEOPLE_PLACES_TOURS.find(tour => tour.slug === 'just-go-ghana'), justGoGhana,
    'the generic standard-tour overlay must not modify Just Go Ghana');
  for (const tour of browserWindow.PEOPLE_PLACES_TOURS) {
    const local = localTourRegistry.find(item => item.slug === tour.slug);
    assert.equal(tour.detailUrl, local.detailUrl,
      `the browser overlay changed the public route for ${tour.slug}`);
  }

  const overlayIndex = generatedPackages.indexOf(`src="${storyblokOverlayFile}?v=`);
  const toursIndex = generatedPackages.indexOf('src="tours.js?v=');
  const scriptIndex = generatedPackages.indexOf('src="script.js?v=');
  assert(toursIndex >= 0 && overlayIndex > toursIndex && scriptIndex > overlayIndex,
    'packages.html must load the generic overlay between tours.js and script.js');

  const browserPackageOrder = browserWindow.PEOPLE_PLACES_TOURS
    .filter(tour => tour.packageOrder !== undefined)
    .sort((a, b) => (a.packageOrder ?? Number.MAX_SAFE_INTEGER) - (b.packageOrder ?? Number.MAX_SAFE_INTEGER))
    .map(tour => tour.slug);
  const builtPackageOrder = [...generatedPackages.matchAll(/<article\b[^>]*\bdata-tour-slug="([^"]+)"/g)]
    .map(([, slug]) => slug);
  assert.deepEqual(browserPackageOrder, builtPackageOrder,
    'the generic browser overlay and pre-rendered Experiences cards disagree about catalogue ordering');

  for (const tour of standardTours.filter(item => storyblokStandardTourSources[item.slug] === 'applied')) {
    const detail = await readFile(join(outputPath, tour.detailUrl), 'utf8');
    assert(/<img[^>]+src="https:\/\/a\.storyblok\.com\/[^\"]+"[^>]+alt="[^\"]+"/.test(detail),
      `${tour.slug} lost the Storyblok Asset Manager alt text on its generated detail page`);
  }
} else {
  assert(!storyblokOverlayPresent, 'a build with no applied Storyblok tours unexpectedly emitted a browser overlay');
}

// Storyblok Asset Manager URLs are intentionally public, but its CDN content
// API and credentials are build-time only. Scan every textual public artifact
// rather than only the generated overlay so an accidental inline script or
// copied file cannot quietly turn the browser into a Storyblok client.
const collectPublicTextFiles = async directory => {
  const entries = await readdir(directory, {withFileTypes: true});
  const files = await Promise.all(entries.map(async entry => {
    const file = join(directory, entry.name);
    if (entry.isDirectory()) return collectPublicTextFiles(file);
    if (!entry.isFile()) return [];
    return /\.(?:html|js|mjs|json|css|xml|txt)$/i.test(entry.name)
      || entry.name === '_headers' || entry.name === '_redirects'
      ? [file]
      : [];
  }));
  return files.flat();
};
const publicOutputText = (await Promise.all(
  (await collectPublicTextFiles(outputPath)).map(file => readFile(file, 'utf8')),
)).join('\n');
for (const [pattern, description] of [
  [/\bapi\.storyblok\.com\b/i, 'Storyblok content API endpoint'],
  [/\b(?:cdn\/stories|v2\/cdn\/stories)\b/i, 'Storyblok content API path'],
  [/\bSTORYBLOK_[A-Z0-9_]*TOKEN\b/i, 'Storyblok token environment name'],
  [/(?:[?&]token=|\baccess_token\b)/i, 'Storyblok token query parameter'],
  [/\b(?:fetch|XMLHttpRequest)\b[\s\S]{0,400}\bstoryblok\b/i, 'browser-side Storyblok fetch'],
]) {
  assert(!pattern.test(publicOutputText), `Public build output exposes a ${description}`);
}
assert.equal(health.homepageContentSource, 'local', 'the homepage base is the committed content');
assert(!Number.isNaN(Date.parse(health.builtAt)), 'health.json has an invalid build time');

const generatedHome = await readFile(join(outputPath, 'index.html'), 'utf8');
// Derived from the renderer's own list, not frozen at a number. This assertion
// said 7, and retiring one section turned a deliberate change into a build
// failure that named the wrong problem.
const {SECTION_KEYS} = await import('../scripts/homepage-source.mjs');
assert.equal((generatedHome.match(/data-home-section=/g) || []).length, SECTION_KEYS.length,
  `Homepage was not statically rendered with all ${SECTION_KEYS.length} built-in sections`);
assert.equal((generatedHome.match(/<article class="trip-card/g) || []).length, 0, 'Homepage still contains featured tour cards');
assert(Number.isInteger(health.tourCount) && health.tourCount > 0, 'health.json is missing a tour count');
// The grid carries the tours on sale, which is not always the whole catalogue:
// a withdrawn tour keeps its catalogue entry so its page can still be built
// for anyone holding the link, and `packageOrder` is what says it is for sale.
const onSaleTours = localTourRegistry.filter(tour => tour.packageOrder !== undefined);
assert.equal(
  (generatedPackages.match(/<article class="tour-card/g) || []).length,
  onSaleTours.length,
  `Packages page was not built with all ${onSaleTours.length} tour cards on sale`,
);

// Checked against the built page, not the source: the injectors run at build
// time, so a truncating injector leaves the committed page intact and breaks
// only what visitors see.
for (const file of ['cancellation-refund-policy.html', 'travel-insurance.html', 'privacy-policy.html', 'booking-terms.html', 'travel-information.html']) {
  const generatedPolicy = await readFile(join(outputPath, file), 'utf8');
  const policyBody = generatedPolicy.slice(generatedPolicy.indexOf('<main'), generatedPolicy.indexOf('</main>'));
  for (const tag of ['section', 'div', 'dl']) {
    assert.equal(
      (policyBody.match(new RegExp(`<${tag}[\\s>]`, 'g')) || []).length,
      (policyBody.match(new RegExp(`</${tag}>`, 'g')) || []).length,
      `the built ${file} has unbalanced <${tag}> tags`,
    );
  }
  assert(policyBody.includes('policy-term'), `the built ${file} lost its terms`);
}

// A tour's price appears on its catalogue card and again on its own page, in
// different files with different sources. They drifted twice in one day: once
// when a CMS price change shipped ahead of the code, and once when a price was
// changed everywhere except the page that quotes it loudest.
const cardPrices = [...generatedPackages.matchAll(
  /data-tour-slug="([a-z0-9-]+)"[\s\S]*?tour-card-price"[^>]*><span>From<\/span>(\$[0-9,]+)/g,
)];
assert(cardPrices.length > 0, 'no catalogue card prices found to check');
for (const [, slug, cardPrice] of cardPrices) {
  const detailFile = `${slug === 'just-go-ghana' ? slug : `${slug}-tour`}.html`;
  let detail;
  try {
    detail = await readFile(join(outputPath, detailFile), 'utf8');
  } catch {
    continue; // A tour without its own page yet is Phase 3's problem, not a price bug.
  }
  const stated = detail.match(/class="big-price">(\$[0-9,]+)/);
  if (!stated) continue;
  assert.equal(
    stated[1],
    cardPrice,
    `${detailFile} says ${stated[1]} but its catalogue card says ${cardPrice}`,
  );
}

const sitemap = await readFile(join(outputPath, 'sitemap.xml'), 'utf8');
const locations = [...sitemap.matchAll(/<loc>https?:\/\/[^/]+\/people-and-places-tours\/(.*?)<\/loc>/g)]
  .map(match => match[1] || 'index.html');

// Each standard story has to keep the filename and clean public URL assigned
// in tours.js. A Storyblok full_slug is CMS organisation only; it must not
// become a public route, and no single missing story can remove another tour's
// card, detail page, or sitemap entry.
const siteUrl = String(health.siteUrl).replace(/\/$/, '');
// On sale only: a withdrawn tour has no card, no sitemap entry and no
// canonical by design, and the block below asserts that instead.
for (const tour of standardTours.filter(tour => tour.packageOrder !== undefined)) {
  const route = cleanRoute(tour.detailUrl);
  assert(await exists(tour.detailUrl),
    `the standard tour ${tour.slug} lost its existing detail output file ${tour.detailUrl}`);
  const card = cardForSlug(generatedPackages, tour.slug);
  assert(card.includes(`href="${route}"`),
    `the ${tour.slug} card no longer links to its existing public route /${route}`);
  assert(sitemap.includes(`<loc>${siteUrl}/${route}</loc>`),
    `the standard tour ${tour.slug} is missing from the sitemap at its existing route /${route}`);
  const detail = await readFile(join(outputPath, tour.detailUrl), 'utf8');
  assert(detail.includes(`rel="canonical" href="${siteUrl}/${route}"`),
    `the ${tour.slug} detail page no longer declares its existing canonical route /${route}`);
}

// Withdrawing a tour is four behaviours, not one, and three of them are
// invisible until someone checks. A tour with no `packageOrder` is off sale:
// it leaves the packages grid, the enquiry dropdown and every other page's
// related cards, and its page is marked noindex, which is what keeps it out of
// the generated sitemap. The page itself must survive — that is the whole
// point of withdrawing it this way rather than deleting it — so a visitor
// holding the link still arrives somewhere real.
for (const tour of localTourRegistry.filter(tour => tour.packageOrder === undefined)) {
  const route = cleanRoute(tour.detailUrl);
  assert(tour.detailOnly === true,
    `${tour.slug} has no packageOrder, so it is off sale, but it is not marked detailOnly — `
    + 'if that is deliberate say so in tours.js, and if it is not, give it a packageOrder');
  assert(await exists(tour.detailUrl),
    `the withdrawn tour ${tour.slug} lost its page, which old links still point at`);
  const detail = await readFile(join(outputPath, tour.detailUrl), 'utf8');
  assert.match(detail, /name="robots"[^>]*noindex/i,
    `the withdrawn tour ${tour.slug} is still inviting search engines to its page`);
  // No Product record either: a price in a rich result for a trip nobody can
  // book is worse than no rich result, and a noindex page has no canonical for
  // one to be anchored to — which is what the structured-data suite checks.
  assert(!/"@type":\s*"Product"/.test(detail),
    `the withdrawn tour ${tour.slug} still offers a Product record to search engines`);
  assert(!sitemap.includes(`<loc>${siteUrl}/${route}</loc>`),
    `the withdrawn tour ${tour.slug} is still advertised in the sitemap`);
  assert(!new RegExp(`data-tour-slug="${tour.slug}"`).test(generatedPackages),
    `the withdrawn tour ${tour.slug} still has a card in the packages grid`);
  const contact = await readFile(join(outputPath, 'contact.html'), 'utf8');
  const field = /<select[^>]*id="tour-interest"[^>]*>([\s\S]*?)<\/select>/.exec(contact);
  assert(field && !new RegExp(`value="${tour.slug}"`).test(field[1]),
    `the withdrawn tour ${tour.slug} can still be chosen in the enquiry form`);
  for (const other of onSaleTours) {
    const page = await readFile(join(outputPath, other.detailUrl), 'utf8');
    const also = /Also Check Out([\s\S]*?)<\/section>/i.exec(page);
    assert(!also || !also[1].includes(`href="${route}"`),
      `${other.slug} still suggests the withdrawn ${tour.slug} in its related cards`);
  }
}

// A tour created in the CMS has no file in the repository, so nothing would
// have failed if the build had quietly skipped building its page.
// Kumasi is $250 by road or $400 by air; Cape Coast is $160 or $180 with the
// naming ceremony. Both sat in the CMS for a week with no page able to show
// them, which is revenue a visitor could not see.
for (const [file, expected] of [['kumasi-tour.html', '$400'], ['cape-coast-tour.html', '$180']]) {
  const page = await readFile(join(outputPath, file), 'utf8');
  assert(
    page.includes('price-option') && page.includes(expected),
    `${file} does not show its alternative price of ${expected}`,
  );
}

for (const slug of ['cape-coast-day', 'volta-community']) {
  const file = `${slug}-tour.html`;
  const page = await readFile(join(outputPath, file), 'utf8');
  assert(/<h1>[^<]+<\/h1>/.test(page), `${file} was generated without a heading`);
  assert(/big-price">\$[0-9,]+/.test(page), `${file} was generated without a price`);
  assert(page.includes('<nav'), `${file} was generated without navigation`);
  assert(sitemap.includes(slug), `${file} was generated but left out of the sitemap`);
}

for (const location of locations) {
  const publicFile = location || 'index.html';
  assert(await exists(publicFile), `Sitemap points to missing build output: ${publicFile}`);
}


// Every page's skip link must resolve to a real element on that page. The
// homepage shipped a skip link pointing at #main-content while its <main>
// carried id="homepage-root", so keyboard users had no way past the nav on
// the most-visited page — and nothing caught it, because the link and the
// target live in different files.
{
  const pages = (await readdir(outputPath)).filter(f => f.endsWith('.html'));
  const broken = [];
  for (const page of pages) {
    const html = await readFile(join(outputPath, page), 'utf8');
    for (const [, target] of html.matchAll(/<a[^>]*class="skip-link"[^>]*href="#([^"]+)"/g)) {
      if (!new RegExp(`id="${target}"`).test(html)) broken.push(`${page} -> #${target}`);
    }
  }
  assert.deepEqual(broken, [], `skip links with no target: ${broken.join(', ')}`);
}


// A stylesheet with unbalanced braces does not fail to load — the browser
// silently discards everything after the stray one. A deletion script once
// left a single orphaned `}` in style.css, which dropped the whole cream
// treatment on the homepage's "How You're Hosted" section; the page still
// built, still passed every structural test, and only the pixel diff caught
// it. Counting braces costs nothing and catches the whole class.
{
  const css = await readFile(join(outputPath, 'style.css'), 'utf8');
  // Strip comments and string literals so braces inside them do not count.
  const stripped = css
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/"(?:[^"\\]|\\.)*"/g, '""')
    .replace(/'(?:[^'\\]|\\.)*'/g, "''");
  let depth = 0;
  let firstOrphanLine = 0;
  let line = 1;
  for (const character of stripped) {
    if (character === '\n') line += 1;
    else if (character === '{') depth += 1;
    else if (character === '}') {
      depth -= 1;
      if (depth < 0 && !firstOrphanLine) firstOrphanLine = line;
    }
  }
  assert.equal(firstOrphanLine, 0,
    `style.css has an unmatched closing brace near line ${firstOrphanLine} of the comment-stripped file`);
  assert.equal(depth, 0, `style.css has ${depth} unclosed block(s)`);
}

// The contact page told a visitor both "within one hour during business hours"
// and "within one business day", ~600px apart, at the moment they were deciding
// whether to hand over their travel plans. The committed files are guarded in
// tests/booking-source.mjs, but Sanity merges over them and is what actually
// ships, so the only place the real answer is visible is the built page.
//
// A warning rather than a failure: this is an editor's sentence to fix in the
// Studio, and the site already prefers to render, complain, and carry on rather
// than block a deploy over copy.
{
  const contact = await readFile(join(outputPath, 'contact.html'), 'utf8');
  const text = contact.replace(/<[^>]+>/g, ' ');
  const WINDOW = /within (?:the )?(one|two|a|\d+)\s+(hour|hours|business day|business days|day|days)/gi;
  const norm = m => `${m[1].toLowerCase().replace(/^a$/, 'one')} ${m[2].toLowerCase().replace(/s$/, '')}`;
  const windows = [...new Set([...text.matchAll(WINDOW)].map(norm))];
  if (windows.length > 1) {
    console.warn(
      `contact.html promises ${windows.length} different reply windows on one page — ` +
      `${windows.join(' and ')}. Whichever is true, the Studio should say only that one.`,
    );
  }
}

// Just Go Ghana's related cards once carried prices typed in by hand, and they
// drifted: the page offered Shai Hills at $130 and Accra City at $100 while
// the catalogue had moved to $140 and $110, so a visitor clicking through met
// a different price than the one that brought them. The page is generated from
// the catalogue now, which should make that impossible — the check stays
// because it is cheap and it is the one that caught it.
{
  const page = await readFile(join(outputPath, 'just-go-ghana.html'), 'utf8');
  const cards = [...page.matchAll(/<a[^>]*class="also-card"[\s\S]{0,900}?<\/a>/g)].map(match => match[0]);
  assert(cards.length >= 2, 'the package page stopped suggesting other tours');
  for (const card of cards) {
    const title = /<h3[^>]*>([\s\S]*?)<\/h3>/.exec(card)?.[1].replace(/<[^>]*>/g, '').trim();
    const shown = /class="also-price"[^>]*>\s*From (\$[\d,]+)/.exec(card)?.[1];
    // Not a skip: a card this cannot read means the check stopped looking,
    // which is how its first version passed while a stale price sat on the
    // page. If the markup changes, fail and be fixed.
    assert.ok(title && shown, `a related card on just-go-ghana.html could not be read — this check needs updating`);
    const tour = localTourRegistry.find(entry => entry.title === title.replace(/&amp;/g, '&'));
    assert.ok(tour, `just-go-ghana.html suggests "${title}", which is not in the catalogue`);
    assert.equal(shown, tour.price,
      `just-go-ghana.html shows ${title} at ${shown}, but the catalogue says ${tour.price}`);
  }
}

/* The country selector is filled at build time from the same module the
   Function validates against. If the build stopped injecting, the page would
   ship one disabled placeholder and nobody could complete the form; if the two
   ever drifted, the page would offer a country the server refuses. Neither
   failure announces itself, so both are checked here. */
{
  const {COUNTRIES} = await import('../src/data/countries.mjs');
  const page = await readFile(join(outputPath, 'contact.html'), 'utf8');
  const field = page.match(/<select[^>]*id="country"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(field, 'contact.html has no country selector');
  assert.match(field[0], /\brequired\b/, 'country must stay required in the markup');

  const options = [...field[1].matchAll(/<option value="([^"]*)"[^>]*>([^<]*)<\/option>/g)];
  const placeholder = options[0];
  assert.equal(placeholder[1], '', 'the first option must be an empty placeholder');
  assert.match(placeholder[0], /disabled/, 'the placeholder must not be selectable as an answer');

  const offered = options.slice(1).map(([, code]) => code);
  assert.deepEqual(offered, COUNTRIES.map(country => country.code),
    'the options on the page must be exactly the list the Function validates against, in the same order');

  const decode = value => value.replace(/&amp;/g, '&').replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>');
  assert.deepEqual(options.slice(1).map(([, , name]) => decode(name)), COUNTRIES.map(country => country.name),
    'a visitor must read the same country name the list records');
}

/* The experience dropdown is filled at build time from the catalogue, which in
   production is Sanity, but the Function checks the answer against its own
   list. Cape Coast Day Tour and Volta Community Tour sat on the live form for
   months while the Function refused both with "Please select a valid tour."
   Every option the page offers is posted here as a complete enquiry and must
   be accepted, so a tour the server does not know fails the build instead of
   shipping. */
{
  const {onRequest} = await import('../functions/api/inquiry.js');
  const page = await readFile(join(outputPath, 'contact.html'), 'utf8');
  const field = page.match(/<select[^>]*id="tour-interest"[^>]*>([\s\S]*?)<\/select>/);
  assert.ok(field, 'contact.html has no experience selector');
  const offered = [...field[1].matchAll(/<option value="([^"]*)"/g)].map(([, value]) => value).filter(Boolean);
  assert.ok(offered.length > 2, 'the experience selector must list the catalogue, not only the fixed choices');

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response(JSON.stringify({id: 'email-1'}), {status: 200});
  try {
    for (const tour of offered) {
      const response = await onRequest({
        env: {RESEND_API_KEY: 'k', INQUIRY_TO_EMAIL: 'to@example.com', INQUIRY_FROM_EMAIL: 'from@example.com'},
        request: new Request('https://people-and-places.pages.dev/api/inquiry', {
          method: 'POST',
          headers: {'Content-Type': 'application/json', Origin: 'https://people-and-places.pages.dev'},
          body: JSON.stringify({
            'first-name': 'Ada', 'last-name': 'Guest', email: 'ada@example.com', country: 'US',
            'tour-interest': tour, 'group-size': '3-5', 'travel-date': '2027-06-01',
          }),
        }),
      });
      assert.equal(response.status, 200,
        `contact.html offers "${tour}", but the Function refuses it: ${await response.text()}`);
    }
  } finally {
    globalThis.fetch = realFetch;
  }
}

/* Founder photographs committed with the site. Every founder listed in
   founder-photos.json shows their photo on the homepage circle and the About
   portrait; everyone else keeps their initials. Each file must be the size the
   page declares, read from the JPEG itself. */
{
  const jpegSize = bytes => {
    for (let at = 2; at < bytes.length - 9;) {
      if (bytes[at] !== 0xFF) break;
      const marker = bytes[at + 1];
      if (marker >= 0xC0 && marker <= 0xC3) return {width: bytes.readUInt16BE(at + 7), height: bytes.readUInt16BE(at + 5)};
      at += 2 + bytes.readUInt16BE(at + 2);
    }
    return null;
  };
  const {founders} = JSON.parse(await readFile(new URL('../src/content/founder-photos.json', import.meta.url), 'utf8'));
  const home = await readFile(new URL('index.html', output), 'utf8');
  const about = await readFile(new URL('about.html', output), 'utf8');
  for (const founder of founders) {
    for (const [slot, page] of [['circle', home], ['portrait', about]]) {
      const {src, width, height} = founder[slot];
      assert.deepEqual(jpegSize(await readFile(new URL(src, output))), {width, height},
        `${src} is not the ${width}x${height} the page declares`);
      const tag = page.match(new RegExp(`<img[^>]*src="${src.replace(/[.]/g, '\\.')}"[^>]*>`))?.[0] || '';
      assert(tag, `${founder.names[0]}'s ${slot} photo is missing from ${slot === 'circle' ? 'the homepage' : 'the About page'}`);
      const alt = founder.alt.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
      assert(tag.includes(`alt="${alt}"`) && tag.includes(`width="${width}"`) && tag.includes(`height="${height}"`),
        `${founder.names[0]}'s ${slot} photo needs its alt text and size: ${tag}`);
    }
  }
  const photographed = founders.length;
  const homeCards = (home.match(/class="founder-mini-card/g) || []).length;
  assert.equal((home.match(/class="founder-mini-photo"/g) || []).length, photographed, 'one homepage circle per photographed founder');
  assert.equal((home.match(/class="founder-mini-avatar"/g) || []).length, homeCards - photographed, 'the rest keep their initials');
  assert.equal((about.match(/class="team-photo has-photo"/g) || []).length, photographed, 'one About portrait per photographed founder');
}

// ── The securing payment reaches the booking card ─────────────────────
//
// Ghana at 70 shipped with its $300 stated only in the questions, three
// screens below the price, because the generated template had no slot for the
// note its CMS record carried. A figure held in the CMS and never rendered is
// the same to a traveller as no figure at all, so this checks the built page
// rather than the content behind it.
{
  const {multiDayDeposits} = await import('../scripts/multi-day-deposits.mjs');
  const catalogue = await loadLocalTours(projectRoot);
  for (const trip of multiDayDeposits(catalogue)) {
    const file = catalogue.find(tour => tour.slug === trip.slug).detailUrl;
    const page = await readFile(join(outputPath, file), 'utf8');
    const note = page.match(/<p class="deposit-note">([\s\S]*?)<\/p>/);
    assert(note, `${file} states no securing payment in its booking card`);
    const figure = note[1].replace(/<[^>]*>/g, '').match(/\$([0-9,]+)/);
    assert(figure, `${file} has a deposit note that names no figure`);
    assert.equal(Number(figure[1].replace(/,/g, '')), trip.amount,
      `${file} shows ${figure[0]} and the catalogue says $${trip.amount}`);
  }

  // A day tour is paid in full, so it must not grow one of these panels.
  for (const tour of catalogue.filter(entry => !(entry.categories || []).includes('multi-day')).slice(0, 4)) {
    const page = await readFile(join(outputPath, tour.detailUrl), 'utf8');
    assert(!/<p class="deposit-note"/.test(page),
      `${tour.detailUrl} is a day tour and must not promise a deposit`);
  }
}

// Two guest reviews lived only in the hand-written page and nowhere else on
// the site, so generating it could have deleted them quietly. They are content
// now, and the page has to show them with the names behind them.
{
  const page = await readFile(join(outputPath, 'just-go-ghana.html'), 'utf8');
  const quotes = [...page.matchAll(/<div class="testimonial">([\s\S]*?)<\/div>/g)].map(match => match[1]);
  assert(quotes.length >= 2, 'Just Go Ghana lost the guest quotes its page carried');
  for (const quote of quotes) {
    assert(/<strong>&mdash; \S/.test(quote), 'a guest quote is unattributed');
    assert(/aria-label="Rated [1-5] out of 5"/.test(quote), 'a guest quote states no rating a screen reader can read');
  }
}

// The hand-written page linked its free day straight to the add-ons section.
// The generated page cannot: itinerary text comes from the CMS and is escaped,
// so an editor cannot put a link inside a day. The link is gone rather than
// broken, and getting it back means a field or a template line, not a check —
// so there is nothing to assert here yet, and this note is the record of it.

console.log('Build output and availability checks passed.');
