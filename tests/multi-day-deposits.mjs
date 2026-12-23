import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import vm from 'node:vm';
import {
  DEPOSIT_TOKEN, assertNoDepositToken, describeDeposits, fillDepositFigures, multiDayDeposits,
} from '../scripts/multi-day-deposits.mjs';

const require = createRequire(import.meta.url);
const context = {window: {}};
vm.createContext(context);
vm.runInContext(await readFile(new URL('../tours.js', import.meta.url), 'utf8'), context);
const catalogue = context.window.PEOPLE_PLACES_TOURS;

// ── Every multi-day trip states its own securing payment ──────────────
//
// Terms are shared across multi-day trips and the figures are not: adding a
// trip at a fourth price must not mean editing two legal pages by hand.

const multiDay = catalogue.filter(tour => tour.categories.includes('multi-day'));
assert(multiDay.length >= 2, 'the catalogue should carry more than one multi-day trip');
for (const tour of multiDay) {
  assert(Number.isFinite(tour.depositAmount) && tour.depositAmount > 0,
    `${tour.slug} is a multi-day trip with no securing payment`);
  assert(tour.depositAmount < Number(String(tour.price).replace(/[^0-9]/g, '')),
    `${tour.slug} secures for more than the trip costs`);
}

// A trip's own page states the figure in prose. The two may not drift.
const pages = JSON.parse(await readFile(new URL('../src/content/tour-pages.json', import.meta.url), 'utf8'));
for (const tour of multiDay) {
  const note = pages[tour.slug]?.depositNote;
  if (!note) continue;
  const stated = note.match(/\$([0-9,]+)/);
  if (!stated) continue;
  assert.equal(Number(stated[1].replace(/,/g, '')), tour.depositAmount,
    `${tour.slug} states ${stated[0]} on its page and ${tour.depositAmount} in the catalogue`);
}

// A tour that still has a committed page of its own states the figure in that
// file, and it may not contradict the catalogue either. Just Go Ghana is one:
// it stays outside the CMS until its photography is approved.
const {readdir} = await import('node:fs/promises');
const root = new URL('../', import.meta.url);
const committedPages = (await readdir(root)).filter(name => name.endsWith('.html'));
for (const tour of multiDay) {
  const file = tour.detailUrl;
  if (!committedPages.includes(file)) continue;
  const html = await readFile(new URL(file, root), 'utf8');
  const note = html.match(/<p class="deposit-note">([\s\S]*?)<\/p>/);
  if (!note) continue;
  const stated = note[1].match(/\$([0-9,]+)/);
  assert(stated, `${file} has a deposit note that states no figure, though ${tour.slug} secures at $${tour.depositAmount}`);
  assert.equal(Number(stated[1].replace(/,/g, '')), tour.depositAmount,
    `${file} states ${stated[0]} and the catalogue says $${tour.depositAmount}`);
}

// ── The sentence the policy pages get ─────────────────────────────────

const two = [{title: 'Ghana at 70', amount: 300}, {title: 'Just Go Ghana', amount: 400}];
assert.equal(describeDeposits(two), '$300 per person on Ghana at 70 and $400 on Just Go Ghana');
assert.equal(describeDeposits([{title: 'A', amount: 400}, {title: 'B', amount: 400}]), '$400 per person',
  'one figure needs no names');
assert.equal(describeDeposits([...two, {title: 'A Third Trip', amount: 500}]),
  '$300 per person on Ghana at 70, $400 on Just Go Ghana and $500 on A Third Trip',
  'a third trip is named, not folded into "most trips"');
assert.equal(describeDeposits([{title: 'Only One', amount: 250}]), '$250 per person');
assert.throws(() => describeDeposits([]), /no multi-day trip states a securing payment/i);
assert.equal(describeDeposits([{title: 'Big', amount: 1500}]), '$1,500 per person', 'four figures carry a comma');

// Ordered by the catalogue, so the page reads in the order a visitor met them.
const ordered = multiDayDeposits([
  {title: 'Second', categories: ['multi-day'], depositAmount: 400, packageOrder: 3},
  {title: 'First', categories: ['multi-day'], depositAmount: 300, packageOrder: 1},
  {title: 'A day tour', categories: ['day-tour'], depositAmount: 50, packageOrder: 2},
]);
assert.deepEqual(ordered.map(entry => entry.title), ['First', 'Second'],
  'only multi-day trips, in catalogue order');

// ── Filling, and the guard that stops a half-filled page ──────────────

const filled = fillDepositFigures({
  intro: `The securing payment — ${DEPOSIT_TOKEN} — is non-refundable.`,
  sections: [{items: [{text: `A payment of ${DEPOSIT_TOKEN} confirms your dates.`}, {text: 'No figure here.'}]}],
}, two);
assert.equal(filled.intro, 'The securing payment — $300 per person on Ghana at 70 and $400 on Just Go Ghana — is non-refundable.');
assert.equal(filled.sections[0].items[0].text,
  'A payment of $300 per person on Ghana at 70 and $400 on Just Go Ghana confirms your dates.');
assert.equal(filled.sections[0].items[1].text, 'No figure here.', 'copy without the token is untouched');

assert.throws(() => assertNoDepositToken(`<p>${DEPOSIT_TOKEN}</p>`, 'booking-terms.html'),
  /booking-terms\.html still carries/, 'braces may not reach a page about money');
assert.equal(assertNoDepositToken('<p>$300 per person</p>', 'booking-terms.html'), '<p>$300 per person</p>');

// ── The committed copy asks for the figures rather than stating them ──

const policy = JSON.parse(await readFile(new URL('../src/content/policy.json', import.meta.url), 'utf8'));
const prose = JSON.stringify(policy);
assert(prose.includes(DEPOSIT_TOKEN), 'the policy copy should read its figures from the catalogue');
// Only deposit figures are checked. The copy names other sums — a solo
// traveller pays $20 to $30 more per person — and those are not deposits.
const stated = [...prose.matchAll(/(?:payment of|securing payment[^.$]{0,20})\$([0-9][0-9,]*)/g)]
  .map(match => match[1].replace(/,/g, ''));
const known = new Set(multiDay.map(tour => String(tour.depositAmount)));
for (const figure of stated) {
  assert(known.has(figure),
    `the policy copy states a securing payment of $${figure}, which no trip charges — use ${DEPOSIT_TOKEN}`);
}

console.log(`Securing-payment tests passed (${multiDay.length} multi-day trips: ${describeDeposits(multiDayDeposits(catalogue))}).`);
