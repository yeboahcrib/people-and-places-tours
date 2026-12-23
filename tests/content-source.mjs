import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadSiteContent} from '../scripts/content-source.mjs';

const projectRoot = fileURLToPath(new URL('../', import.meta.url));
const loaded = await loadSiteContent({projectRoot});
assert.equal(loaded.source, 'local');
assert.equal(loaded.content.siteSettings.businessName, 'People & Places');
// Not a fixed count: adding a page to the navigation is an editor's decision.
// What must hold is that every link is usable and Home still leads.
const {navLinks} = loaded.content.navigation;
assert(navLinks.length >= 4, 'the navigation lost links');
assert.equal(navLinks[0].href, 'index.html', 'Home is no longer the first navigation link');
for (const link of navLinks) {
  assert(link.label?.trim(), `navigation link ${link.href} has no label`);
  assert(link.href?.trim(), `navigation link "${link.label}" has no address`);
}

// The committed file is the only source there is now, so a build must not be
// able to ship a broken one. Each case is the real file with one piece removed.
const committed = JSON.parse(await readFile(join(projectRoot, 'src/content/site.json'), 'utf8'));
const rootFor = async mutate => {
  const dir = await mkdtemp(join(tmpdir(), 'site-content-'));
  const content = structuredClone(committed);
  mutate(content);
  await mkdir(join(dir, 'src/content'), {recursive: true});
  await writeFile(join(dir, 'src/content/site.json'), JSON.stringify(content));
  return dir;
};

await assert.rejects(
  loadSiteContent({projectRoot: await rootFor(c => { delete c.siteSettings.businessName; })}),
  /missing required site settings/,
  'site content with no business name should fail the build',
);
await assert.rejects(
  loadSiteContent({projectRoot: await rootFor(c => { c.navigation.navLinks = []; })}),
  /missing navigation links/,
  'site content with no navigation should fail the build',
);
await assert.rejects(
  loadSiteContent({projectRoot: await rootFor(c => { delete c.navigation.navLinks[1].href; })}),
  /navigation link 2 is incomplete/,
  'a navigation link with no address should fail the build',
);

console.log('Content source contract tests passed.');
