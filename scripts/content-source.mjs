import {readFile} from 'node:fs/promises';
import {join} from 'node:path';


function validateContent(content, source) {
  const settings = content?.siteSettings;
  const navigation = content?.navigation;
  if (!settings?.businessName || !settings?.primaryPhone || !settings?.email) {
    throw new Error(`${source} is missing required site settings`);
  }
  if (!Array.isArray(navigation?.navLinks) || navigation.navLinks.length === 0) {
    throw new Error(`${source} is missing navigation links`);
  }
  for (const [index, link] of navigation.navLinks.entries()) {
    if (!link?.label || !link?.href) throw new Error(`${source} navigation link ${index + 1} is incomplete`);
  }
  if (!navigation.footerTagline || !Array.isArray(navigation.footerColumns) || navigation.footerColumns.length === 0) {
    throw new Error(`${source} is missing footer content`);
  }
  return content;
}

export async function loadSiteContent({projectRoot}) {
  const local = JSON.parse(await readFile(join(projectRoot, 'src/content/site.json'), 'utf8'));
  return {content: validateContent(local, 'Local site content'), source: 'local'};
}
