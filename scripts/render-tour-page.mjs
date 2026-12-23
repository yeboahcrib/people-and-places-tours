import {readFile} from 'node:fs/promises';
import {join} from 'node:path';

// Generates a tour's detail page from its CMS record, using the markup of the
// pages that were written by hand. The template is a real page with its
// variable parts replaced, so the styling is inherited rather than rebuilt.

const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, character => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[character]));

// The catalogue image is sized for a card (800px wide). The hero spans the
// full page, so it asks the same photo for a wider rendition rather than
// stretching the card one.
/**
 * Photographs from the experience itself.
 *
 * Empty for a tour with fewer than three approved photographs — the source
 * leaves the list undefined in that case, because two pictures read as a pair
 * that lost one rather than as a gallery.
 */
function renderGallery(tour) {
  const photos = tour.gallery || [];
  if (!photos.length) return '';
  const figures = photos.map(photo => `
      <figure class="gallery-item${photo.tall ? '' : ' is-wide'}">
        <img src="${escapeHtml(photo.src)}" alt="${escapeHtml(photo.alt)}" loading="lazy" decoding="async" />
        ${photo.caption ? `<figcaption>${escapeHtml(photo.caption)}</figcaption>` : ''}
      </figure>`).join('');
  return `
<div class="tour-gallery">
  <div class="tour-gallery-inner">
    <div class="tour-gallery-head">
      <div class="tour-gallery-eyebrow">From this experience</div>
      <h2 class="tour-gallery-title">Photographs from the day</h2>
    </div>
    <div class="tour-gallery-grid">${figures}
    </div>
  </div>
</div>`;
}

function heroImageFor(tour) {
  if (tour.heroImage) return tour.heroImage;
  const card = String(tour.image || '');
  // A Storyblok card URL is a 1200x840 crop around the photo's focal point.
  // The hero band is 1920x400, so the card crop would be stretched across it
  // and cropped again by the browser, which ignores the focal point. Ask for
  // the band's own crop instead, at twice its width for a dense screen.
  if (/^https:\/\/a\.storyblok\.com\//.test(card) && /\/m\/\d+x\d+\//.test(card)) {
    return card.replace(/\/m\/\d+x\d+\//, '/m/2400x500/');
  }
  if (!card.includes('images.unsplash.com')) return card;
  return card.replace(/([?&])w=\d+/, '$1w=1920').replace(/&h=\d+/, '');
}

/* A day-by-day itinerary, for the trips that have one.
 *
 * Until now only Just Go Ghana carried days, and only because its page is
 * written by hand — both CMS schemas have modelled `itinerary[]` all along
 * with nothing to render it. The markup is the committed page's, so the two
 * read the same, and script.js already opens and closes `.day-item`. A tour
 * without days renders nothing rather than an empty heading. */
const MEALS_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true">'
  + '<path d="M3 2v7a3 3 0 0 0 6 0V2"/><path d="M6 9v13"/><path d="M18 2c-1.7 1.2-2.5 3.2-2.5 6 0 2 .8 3.4 2.5 4v10"/></svg>';

function renderItinerary(tour) {
  const days = (tour.itinerary || [])
    .filter(day => day && day.title && day.description)
    .sort((a, b) => Number(a.day) - Number(b.day));
  if (!days.length) return '';
  const items = days.map(day => {
    // Storyblok's meals field is an option list, so it stores "breakfast";
    // the committed copy says "Breakfast". The line reads the same either way.
    const meals = (day.meals || []).filter(Boolean)
      .map(meal => meal.charAt(0).toUpperCase() + meal.slice(1));
    const meta = [day.theme, day.location].filter(Boolean).join(' \u00b7 ');
    const metaLine = meta ? `\n            <div class="day-meta">${escapeHtml(meta)}</div>` : '';
    const mealsLine = meals.length
      ? `\n          <div class="meals">${MEALS_ICON}Meals included: ${escapeHtml(meals.join(', '))}</div>`
      : '';
    return `
      <div class="day-item">
        <div class="day-header">
          <div class="day-heading">
            <h3><span class="day-number">DAY ${escapeHtml(day.day)}</span> ${escapeHtml(day.title)}</h3>${metaLine}
          </div>
          <span class="day-arrow faq-q-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></span>
        </div>
        <div class="day-body">
          <p>${escapeHtml(day.description)}</p>${mealsLine}
        </div>
      </div>`;
  }).join('\n');
  return `<div class="section-label">Day by Day Itinerary</div>
    <h2>Your ${escapeHtml(days.length)}-Day Journey</h2>
    <div class="itinerary">${items}
    </div>`;
}

// Matches the catalogue's formatting so a page never shows $400 beside $400.00.
const formatMoney = value => (typeof value === 'number'
  ? `$${value.toLocaleString('en-US')}`
  : String(value ?? ''));

const DAY_TOUR_PRICE_NOTE = 'Prices are for groups of three or more. Solo travellers and pairs pay $20–30 more per person, depending on the tour.';

const CHEVRON = '<span class="faq-q-icon"><svg viewBox="0 0 24 24" aria-hidden="true"><polyline points="6 9 12 15 18 9"/></svg></span>';

export async function loadTourPageTemplate(projectRoot) {
  return readFile(join(projectRoot, 'src/templates/tour-page.html'), 'utf8');
}

const listItems = values => (values || []).map(value => `<li>${escapeHtml(value)}</li>`).join('');

function renderFaqs(faqs) {
  return (faqs || []).map(faq =>
    '      <div class="faq-item">\n'
    + `        <div class="faq-q">${escapeHtml(faq.question)} ${CHEVRON}</div>\n`
    + `        <div class="faq-a">${escapeHtml(faq.answer)}</div>\n`
    + '      </div>\n').join('').replace(/\n$/, '');
}

function renderTripDetails(tour) {
  const rows = [
    ['Duration', tour.duration],
    ['Departure', tour.startingPoint || 'Accra, Ghana'],
    ['Group Size', tour.groupSize],
    ['Local Guide', 'Included'],
    ['Transport', 'Included'],
  ].filter(([, value]) => value);
  return '\n' + rows.map(([label, value]) =>
    `      <div class="highlight-row"><span>${escapeHtml(label)}</span><span>${escapeHtml(value)}</span></div>`,
  ).join('\n');
}

// Derived rather than authored: the plan calls for this, and a hand-picked
// list is how a withdrawn tour ends up still being advertised from three
// other pages.
/**
 * A meta description search engines will actually show.
 *
 * A tour page with no authored `seo.description` falls back to its intro, which
 * is a full paragraph — twelve pages shipped descriptions between 251 and 630
 * characters, and Google cuts the snippet around 160. The tail was never seen,
 * and the first sentence was carrying it anyway.
 *
 * So a fallback is trimmed to a whole sentence where one fits, and otherwise to
 * a word boundary. An editor's own `seo.description` is never touched: a
 * description someone wrote deliberately is theirs, at whatever length they
 * chose. No wording is invented here — only the point at which it stops.
 */
export function metaDescription(text, limit = 160) {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (flat.length <= limit) return flat;
  const stop = flat.lastIndexOf('.', limit);
  // A sentence ending is better than an ellipsis, but not if it throws away
  // most of the description to get there.
  if (stop >= limit * 0.6) return flat.slice(0, stop + 1);
  const space = flat.lastIndexOf(' ', limit - 1);
  return flat.slice(0, space > 0 ? space : limit).replace(/[,;:\s]+$/, '') + '…';
}

/**
 * A tour is on sale if it has a packageOrder. That one field decides whether
 * the packages grid and the enquiry dropdown carry it, so it decides this too:
 * suggesting a trip we no longer sell is worse than suggesting nothing, and a
 * withdrawn tour whose page we keep for old links must not be advertised from
 * every other page.
 */
const onSale = tour => tour?.packageOrder !== undefined;

function relatedTours(tour, catalogue) {
  const offered = catalogue.filter(onSale);
  const sameCategory = offered.filter(other =>
    other.slug !== tour.slug
    && (other.categories || []).some(category => (tour.categories || []).includes(category)));
  const rest = offered.filter(other => other.slug !== tour.slug && !sameCategory.includes(other));
  return [...sameCategory, ...rest].slice(0, 3);
}

function renderAlsoCards(tour, catalogue) {
  return relatedTours(tour, catalogue).map(other => {
    const tags = (other.vibes || []).slice(0, 2)
      .map(vibe => `<span class="tag">${escapeHtml(vibe)}</span>`).join('');
    return `\n    <a href="${escapeHtml(other.detailUrl)}" class="also-card">`
      + `<div class="also-card-img"><img src="${escapeHtml(other.image)}" alt="" style="width:100%;height:100%;object-fit:cover;display:block;" loading="lazy" width="600" height="400" decoding="async" /></div>`
      + `<div class="also-card-body"><div class="tag-row">${tags}</div>`
      + `<h3>${escapeHtml(other.title)}</h3>`
      + `<p class="also-price">From ${escapeHtml(other.price)} · ${escapeHtml(other.duration)}</p></div></a>`;
  }).join('') + '\n  ';
}

const STAR = '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">'
  + '<polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>';

/* What guests said, with their names. Renders nothing when a trip has no
 * quotes: an empty panel headed "What guests say" reads worse than no panel.
 * The stars carry one label for the row rather than five images a screen
 * reader would announce one at a time. */
function renderTestimonials(tour) {
  const quotes = (tour.testimonials || []).filter(entry => entry?.quote && entry?.name);
  if (!quotes.length) return '';
  const blocks = quotes.map(entry => {
    const rating = Number.isFinite(Number(entry.rating)) ? Math.min(5, Math.max(1, Math.round(Number(entry.rating)))) : 5;
    const stars = `<span class="testimonial-stars" role="img" aria-label="Rated ${rating} out of 5">`
      + STAR.repeat(rating) + '</span>';
    return `      <div class="testimonial">
        <p>&ldquo;${escapeHtml(entry.quote)}&rdquo;</p>
        <strong>&mdash; ${escapeHtml(entry.name)}</strong> ${stars}
      </div>`;
  }).join('\n');
  return `<div class="testimonials">
${blocks}
    </div>`;
}

export function renderTourPage({template, tour, catalogue}) {
  // A generated page with an empty "What's Covered" is worse than the
  // hand-written one it replaces, so it stops the build instead of shipping.
  if (!tour.included?.length || !tour.excluded?.length) {
    throw new Error(`${tour.slug}: cannot generate a page without both an included and an excluded list`);
  }
  if (!tour.faqs?.length) throw new Error(`${tour.slug}: cannot generate a page with no FAQs`);
  const price = tour.price;
  const seo = tour.seo || {};
  const whatsapp = `https://wa.me/233503673473?text=${encodeURIComponent(`Hi! I'd like to book the ${tour.title}.`)}`;
  const metaRow = '\n'
    + `      <span class="trip-meta-item"><strong>${escapeHtml(tour.duration)}</strong></span>\n`
    + `      <span class="trip-meta-item"><strong>Departure:</strong> <span class="trip-meta-value">${escapeHtml(tour.startingPoint || 'Accra, Ghana')}</span></span>\n`
    + `      <span class="trip-meta-item"><strong>From:</strong> <span class="trip-meta-value">${escapeHtml(price)}/person</span></span>\n    `;

  const values = {
    TITLE: escapeHtml(tour.title),
    PAGE_TITLE: escapeHtml(seo.title || `${tour.title} | People & Places Tours`),
    // An authored description ships as written; a fallback is trimmed to what
    // a search result will actually display.
    META_DESCRIPTION: escapeHtml(seo.description
      || metaDescription(tour.pageIntro || tour.description || '')),
    // A withdrawn tour keeps its page for anyone holding the link, but nothing
    // invites a crawler to it: noindex also drops it from the generated
    // sitemap, which is built from the pages that do not carry this tag.
    ROBOTS_META: seo.indexing === 'noindex' || !onSale(tour)
      ? '<meta name="robots" content="noindex,follow" />' : '',
    WATERMARK: escapeHtml(tour.heroWatermark || tour.title.toUpperCase()),
    TAGS: (tour.vibes || []).slice(0, 2).map(vibe => `<span class="tag">${escapeHtml(vibe)}</span>`).join(''),
    META_ROW: metaRow,
    HERO_IMAGE: escapeHtml(heroImageFor(tour)),
    // A CMS tour carries one photograph and one description of it, so the
    // hero falls back to the card's alt rather than shipping an empty one.
    HERO_ALT: escapeHtml(tour.heroAlt || tour.alt || ''),
    HEADLINE: escapeHtml(tour.pageHeadline || tour.title),
    // Some pages carry two or three paragraphs, not one. Losing the second was
    // the first thing the generated-versus-written comparison caught.
    INTRO_PARAGRAPHS: String(tour.pageIntro || tour.description || '')
      .split(/\n\s*\n/)
      .map(paragraph => paragraph.trim())
      .filter(Boolean)
      .map(paragraph => `<p>${escapeHtml(paragraph)}</p>`)
      .join('\n    '),
    FUN_FACTS: (tour.funFacts || []).map(fact => `\n        <li>${escapeHtml(fact)}</li>`).join('') + '\n      ',
    INCLUDED: listItems(tour.included),
    EXCLUDED: listItems(tour.excluded),
    PRICE: escapeHtml(price),
    PRICE_SUB: `per person · ${escapeHtml(tour.duration)}`,
    WHATSAPP_HREF: whatsapp,
    SLUG: escapeHtml(tour.slug),
    // A tour with its own minimum says so beside the price, not only in an
    // answer further down. Ada cannot run below three, and the hand-written
    // page said so until generation replaced it.
    // A tour can have a genuinely different way to book at a different price:
    // Kumasi by road or by air, Cape Coast with a naming ceremony added. These
    // sat in the CMS unseen because no page had anywhere to show them.
    PRICE_OPTIONS: (tour.priceOptions || []).length
      ? `<div class="price-options">${(tour.priceOptions || []).map(option =>
          `<div class="price-option"><strong>${escapeHtml(formatMoney(option.price))}</strong> ${escapeHtml(option.label)}</div>`,
        ).join('')}</div>`
      : '',
    // The small print under the price. Day tours share one sentence, which
    // used to be hard-coded into the template and so appeared on the
    // multi-day pages too, promising a $20-30 supplement on a trip costing
    // thousands. A tour with its own note always wins; a multi-day trip
    // without one says nothing rather than something untrue.
    GROUP_NOTE: (() => {
      const note = tour.groupSizeNote
        || ((tour.categories || []).includes('multi-day') ? '' : DAY_TOUR_PRICE_NOTE);
      return note ? `<div class="price-group-note">${escapeHtml(note)}</div>` : '';
    })(),
    // The securing payment. Only a trip that takes one has a note, so a day
    // tour renders nothing rather than an empty panel. The figure is lifted
    // into <strong> so it reads at a glance, as it does on the committed
    // Just Go Ghana page this card is modelled on.
    DEPOSIT_NOTE: (() => {
      const note = (tour.depositNote || '').trim();
      if (!note) return '';
      const marked = escapeHtml(note).replace(/\$[0-9,]+(?:\s+per\s+person)?/, match => `<strong>${match}</strong>`);
      return `<p class="deposit-note">${marked}</p>`;
    })(),
    TRIP_DETAILS: renderTripDetails(tour),
    FAQS: renderFaqs(tour.faqs),
    ITINERARY: renderItinerary(tour),
    TESTIMONIALS: renderTestimonials(tour),
    GALLERY: renderGallery(tour),
    ALSO_CARDS: renderAlsoCards(tour, catalogue),
  };

  let html = template;
  for (const [key, value] of Object.entries(values)) {
    html = html.replaceAll(`{{${key}}}`, value);
  }
  const leftover = html.match(/\{\{[A-Z_]+\}\}/g);
  if (leftover) throw new Error(`${tour.slug}: template placeholders left unfilled: ${leftover.join(', ')}`);
  return html;
}
