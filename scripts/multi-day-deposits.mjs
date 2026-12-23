/* The securing payment, per trip.
 *
 * Multi-day trips share their terms almost entirely, and differ in the
 * figures: Just Go Ghana secures at $400 per person, Ghana at 70 at $300. That
 * difference used to live in the policy prose, which meant adding a third trip
 * at a fourth price was an edit to two legal pages that nothing checked. The
 * number belongs to the trip; the policy only says where to put it.
 *
 * An editor writes {{multi-day-deposits}} in the policy copy and the build
 * fills it from the catalogue. A token left unfilled fails the build rather
 * than shipping braces onto a page about money.
 */

export const DEPOSIT_TOKEN = '{{multi-day-deposits}}';

const money = amount => '$' + Number(amount).toLocaleString('en-US');

/* The multi-day trips that state a securing payment, in catalogue order. */
export function multiDayDeposits(tours) {
  return (Array.isArray(tours) ? tours : [])
    .filter(tour => (tour.categories || []).includes('multi-day') && Number(tour.depositAmount) > 0)
    .sort((a, b) => (a.packageOrder ?? 0) - (b.packageOrder ?? 0))
    .map(tour => ({title: tour.title, slug: tour.slug, amount: Number(tour.depositAmount)}));
}

/* A sentence fragment that reads as prose wherever the token sits.
 *
 * One trip, or every trip at the same figure, is one number and no names. Past
 * that the trips are named, because "most trips" is a claim that stops being
 * true the moment a second exception exists. */
export function describeDeposits(deposits) {
  if (!deposits.length) throw new Error('No multi-day trip states a securing payment');
  const amounts = [...new Set(deposits.map(entry => entry.amount))];
  if (amounts.length === 1) return `${money(amounts[0])} per person`;

  const parts = deposits.map((entry, index) => (index === 0
    ? `${money(entry.amount)} per person on ${entry.title}`
    : `${money(entry.amount)} on ${entry.title}`));
  if (parts.length === 2) return parts.join(' and ');
  return parts.slice(0, -1).join(', ') + ' and ' + parts.at(-1);
}

/* Fill the token everywhere it appears in a policy's copy. */
export function fillDepositFigures(policy, deposits) {
  const figures = describeDeposits(deposits);
  const walk = value => {
    if (typeof value === 'string') return value.split(DEPOSIT_TOKEN).join(figures);
    if (Array.isArray(value)) return value.map(walk);
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, walk(inner)]));
    }
    return value;
  };
  return walk(policy);
}

/* Nothing may reach a built page with the token still in it. */
export function assertNoDepositToken(html, file = 'a page') {
  if (html.includes(DEPOSIT_TOKEN)) {
    throw new Error(`${file} still carries ${DEPOSIT_TOKEN}: the deposit figures were never filled in`);
  }
  return html;
}
