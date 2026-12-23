import {readFile} from 'node:fs/promises';
import {join} from 'node:path';


// Names only, by design. The founders' tour document lists these without
// prices or descriptions because each is arranged around the guest, so the
// site must not imply a fixed offer it cannot honour.
function validate(content, source) {
  if (!content || !Array.isArray(content.experiences) || content.experiences.length === 0) {
    throw new Error(`${source} has no add-on experiences`);
  }
  for (const experience of content.experiences) {
    if (!experience?.name?.trim()) throw new Error(`${source} has an add-on with no name`);
    if ('price' in experience) throw new Error(`${source}: add-ons are quoted on request and must not carry a price`);
  }
  if (!Number.isInteger(content.minimumGroup) || content.minimumGroup < 1) {
    throw new Error(`${source} is missing the minimum group size`);
  }
  return {
    minimumGroup: content.minimumGroup,
    experiences: [...content.experiences].sort((a, b) => (a.order ?? 0) - (b.order ?? 0)),
  };
}

export async function loadLocalExperienceContent(projectRoot) {
  const file = JSON.parse(await readFile(join(projectRoot, 'src/content/local-experiences.json'), 'utf8'));
  return validate(file, 'Local add-on content');
}

export async function loadExperienceContent({localContent}) {
  return {content: localContent, source: 'local'};
}
