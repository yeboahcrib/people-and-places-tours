import {loadStoryblokStandardTours, loadStoryblokMultiDayTours} from './storyblok-tour-source.mjs';

const formatPrice = (price, currency = 'USD') => new Intl.NumberFormat('en-US', {
  style: 'currency',
  currency,
  maximumFractionDigits: Number.isInteger(price) ? 0 : 2,
}).format(price);


const definedOnly = fields => Object.fromEntries(
  Object.entries(fields).filter(([, value]) => value !== undefined && value !== null
    && !(Array.isArray(value) && value.length === 0)),
);

/**
 * Turn a Studio photo into a card image URL, cropped around its focal point.
 *
 * The Studio has always shown a draggable circle on every photo — "drag the
 * circle over the most important part so it stays visible wherever the photo
 * is cropped" — but nothing read it, so the circle did nothing. Sanity's image
 * CDN does the cropping itself from these parameters, which means an editor
 * moving that circle changes the card without a deploy and without anyone
 * re-cutting a JPEG by hand.
 *
 * Without a hotspot the CDN centre-crops, which is the old behaviour.
 */
function cardImageUrl(photo, width, height) {
  if (!photo?.src) return undefined;
  const params = new URLSearchParams({
    w: String(width), h: String(height), fit: 'crop', auto: 'format', q: '80',
  });
  const {x, y} = photo.hotspot || {};
  if (Number.isFinite(x) && Number.isFinite(y)) {
    params.set('crop', 'focalpoint');
    params.set('fp-x', x.toFixed(4));
    params.set('fp-y', y.toFixed(4));
  }
  return `${photo.src}?${params}`;
}


/**
 * Whether a trip is for sale is ours to decide, not the CMS's.
 *
 * `packageOrder` is what puts a tour in the packages grid, the enquiry
 * dropdown, site search and the sitemap, and every Storyblok record supplies
 * one. So a tour withdrawn from sale by dropping that field in the committed
 * catalogue came straight back the moment the CMS record was applied over it —
 * the published story is newer, and mergeDefined rightly lets it win.
 *
 * `detailOnly` is the catalogue saying the trip is not sold. It survives the
 * merge because Storyblok has no such field, and this strips the order back
 * off afterwards, so republishing a withdrawn story cannot quietly put it back
 * in front of people. The page still builds: withdrawn is not deleted.
 */
function enforceWithdrawals(tours, localTours) {
  const withdrawn = new Set((localTours || [])
    .filter(tour => tour?.detailOnly === true)
    .map(tour => tour.slug));
  if (withdrawn.size === 0) return tours;
  return tours.map(tour => {
    if (!withdrawn.has(tour?.slug) || tour.packageOrder === undefined) return tour;
    const {packageOrder, ...rest} = tour;
    return rest;
  });
}

export async function loadTourContent({
  localTours,
  env = process.env,
  fetchImpl = fetch,
  logger = console,
  // Only authoritative delivery may drop a record from the catalogue. Every
  // other build keeps per-record fallback, so this defaults off.
  authoritativeDelivery = false,
  contentVersion = 'draft',
  tokenEnvVar = 'STORYBLOK_PREVIEW_API_TOKEN',
}) {
  const tours = localTours;
  const source = 'local';

  // Storyblok deliberately maps into the same renderer-facing shape as the
  // established sources. The generic loader validates each standard tour on
  // its own, so an invalid or unavailable Storyblok record leaves only that
  // tour on its local/Sanity base instead of taking down the whole catalogue.
  const storyblok = await loadStoryblokStandardTours({
    baseTours: tours,
    env,
    fetchImpl,
    logger,
    authoritativeDelivery,
    contentVersion,
    tokenEnvVar,
  });

  // The one multi-day trip runs through its own gate, behind its own flag,
  // after the standard ones. Same shape of check: a record that fails it leaves
  // Just Go Ghana on whatever source it already had.
  const storyblokMultiDay = await loadStoryblokMultiDayTours({
    baseTours: storyblok.tours,
    env,
    fetchImpl,
    logger,
    authoritativeDelivery,
    contentVersion,
    tokenEnvVar,
  });

  return {
    tours: enforceWithdrawals(storyblokMultiDay.tours, localTours),
    source,
    storyblokStandardTourSources: storyblok.sourcesBySlug,
    storyblokStandardTourSummary: storyblok.summary,
    storyblokAppliedSlugs: storyblok.appliedSlugs,
    storyblokMultiDaySources: storyblokMultiDay.sourcesBySlug,
    storyblokMultiDaySummary: storyblokMultiDay.summary,
    storyblokMultiDayAppliedSlugs: storyblokMultiDay.appliedSlugs,
  };
}
