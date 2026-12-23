import {readFile} from 'node:fs/promises';
import {join} from 'node:path';


// A policy is a legal statement, so this validates harder than the other
// adapters: a section with no items, or an item with a heading and no text,
// would publish a page that looks complete and promises nothing.
function validatePolicy(policy, source) {
  if (!policy || typeof policy !== 'object') {
    throw new Error(`${source} is missing the cancellation policy`);
  }
  for (const key of ['title', 'intro', 'contactIntro']) {
    if (typeof policy[key] !== 'string' || !policy[key].trim()) {
      throw new Error(`${source} is missing policy copy for "${key}"`);
    }
  }
  // Optional: only the cancellation policy carries a legal acknowledgement.
  // Anywhere else a closing paragraph is editorialising, not policy.
  if (policy.closing !== undefined && !String(policy.closing).trim()) {
    throw new Error(`${source} has an empty closing statement`);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(policy.lastUpdated || '')) {
    throw new Error(`${source} needs a "last updated" date — a policy without one cannot be relied on`);
  }
  if (!Array.isArray(policy.sections) || policy.sections.length === 0) {
    throw new Error(`${source} has no policy sections`);
  }
  for (const [index, section] of policy.sections.entries()) {
    if (!section?.heading?.trim()) throw new Error(`${source} section ${index + 1} has no heading`);
    if (!Array.isArray(section.items) || section.items.length === 0) {
      throw new Error(`${source} section "${section.heading}" has no terms in it`);
    }
    for (const item of section.items) {
      if (!item?.term?.trim() || !item?.text?.trim()) {
        throw new Error(`${source} section "${section.heading}" has a term with nothing under it`);
      }
    }
  }
  return policy;
}

// Every policy page the site can publish: the key in policy.json, the
// policyType a Sanity document must carry, and the page it renders into.
export const POLICY_PAGES = [
  {key: 'cancellationRefund', policyType: 'cancellation', file: 'cancellation-refund-policy.html'},
  {key: 'travelInsurance', policyType: 'insurance', file: 'travel-insurance.html'},
  {key: 'privacyPolicy', policyType: 'privacy', file: 'privacy-policy.html'},
  {key: 'bookingTerms', policyType: 'terms', file: 'booking-terms.html'},
  {key: 'travelInformation', policyType: 'travel', file: 'travel-information.html'},
];

export async function loadLocalPolicyContent(projectRoot, key = 'cancellationRefund') {
  const file = JSON.parse(await readFile(join(projectRoot, 'src/content/policy.json'), 'utf8'));
  return validatePolicy(file?.[key], `Local policy content for "${key}"`);
}

export async function loadLocalPolicies(projectRoot) {
  const entries = await Promise.all(POLICY_PAGES.map(async page => [
    page.key,
    await loadLocalPolicyContent(projectRoot, page.key),
  ]));
  return Object.fromEntries(entries);
}

export async function loadPolicyContent({localContent}) {
  return {content: localContent, source: 'local'};
}
