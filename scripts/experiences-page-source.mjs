

const PHOTO = `{
  "src": image.asset->url,
  "alt": altText,
  "width": image.asset->metadata.dimensions.width,
  "height": image.asset->metadata.dimensions.height,
  placeholderState, publicApprovalState
}`;

/**
 * The two photographs on the experiences page that do not belong to a tour.
 *
 * Both are optional: the page ships with a committed image behind each, and
 * that is what renders until someone chooses one in the Studio. So there is
 * nothing to validate and no reason to fail a build over an empty document.
 */
export async function loadExperiencesPagePhotos() {
  return {photos: {}, source: 'local'};
}
