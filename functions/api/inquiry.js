import {COUNTRY_CODES, countryName} from '../../src/data/countries.mjs';

const MAX_BODY_BYTES = 32_000;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const CONTROL_CHARACTER_PATTERN = /[\u0000-\u001F\u007F]/;
const GROUP_SIZES = new Set(['not-sure', 'solo', '2', '3-5', '6-10', '11-15', '15+']);
const DATE_FLEXIBILITY = new Set(['', 'yes', 'no']);
const CHILDREN_CHOICES = new Set(['', 'yes', 'no']);
const ACCOMMODATION_CHOICES = new Set(['', 'shared', 'private', 'family']);
const CONTACT_METHODS = new Set(['', 'email', 'whatsapp']);
// Per person, excluding international flights. Labels are kept beside the
// slugs so the email reads the way the form did.
const BUDGET_RANGES = new Map([
  ['under-500', 'Under $500'],
  ['500-1500', '$500 – $1,500'],
  ['1500-3000', '$1,500 – $3,000'],
  ['3000-5000', '$3,000 – $5,000'],
  ['over-5000', 'More than $5,000'],
  ['not-sure', 'Not sure yet'],
]);
// In the order the form lists them. Stored in this order too, so one set of
// choices is always one string however the boxes were ticked.
const INTERESTS = new Map([
  ['culture-heritage', 'Culture & heritage'],
  ['food', 'Food'],
  ['history-ancestry', 'History / ancestry'],
  ['nature-waterfalls', 'Nature & waterfalls'],
  ['wildlife', 'Wildlife'],
  ['adventure', 'Adventure'],
  ['beaches-relaxation', 'Beaches & relaxation'],
  ['nightlife', 'Nightlife'],
  ['community', 'Local / community experiences'],
  ['photography', 'Photography'],
  ['shopping-crafts', 'Shopping / crafts'],
  ['not-sure', 'Not sure — recommend something'],
]);
const interestLabels = value => String(value || '').split(',').filter(Boolean)
  .map(key => INTERESTS.get(key) || key).join(', ');

/* Approximate travel timing.
   The dropdown offers this month through 18 months ahead, counted in UTC, and
   this accepts exactly that window — not a month more, so nothing the page
   never offered can be stored. script.js computes the same window from the
   same number; tests/inquiry-function.mjs fails if the two ever differ. */
const TRAVEL_MONTHS_AHEAD = 18;
const travelMonthOffset = value => {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(value)) return null;
  const [year, month] = value.split('-').map(Number);
  const now = new Date();
  return (year - now.getUTCFullYear()) * 12 + (month - 1 - now.getUTCMonth());
};
const travelMonthLabel = value => {
  if (!value) return '';
  if (value === 'not-sure') return 'Not sure yet';
  const [year, month] = value.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, 1)).toLocaleString('en-US', {month: 'long', year: 'numeric', timeZone: 'UTC'});
};
const TOUR_NAMES = new Map([
  ['', 'Not selected'],
  ['open-to-ideas', 'Open to ideas'],
  ['custom', 'Custom tour request'],
  ['ghana-at-70', 'Ghana at 70'],
  ['just-go-ghana', 'Just Go Ghana'],
  ['accra-city', 'Accra City Tour'],
  ['accra-food', 'Accra After Dark Food Tour'],
  ['cape-coast', 'Cape Coast Ancestral Tour'],
  ['kumasi', 'Kumasi Cultural Tour'],
  ['ada-foah', 'Ada Day Tour'],
  ['quad-bike', 'Quadbike & Waterfalls'],
  ['volta', 'Volta Day Tour'],
  ['shai-hills', 'Shai Hills & Boat Cruise'],
  ['aburi', 'Aburi Day Tour'],
  ['cape-coast-day', 'Cape Coast Day Tour'],
  ['volta-community', 'Volta Community Tour'],
  ['batik-workshop', 'Batik & Pottery Workshop'],
]);

const limits = {
  'first-name': 80,
  'last-name': 80,
  email: 254,
  phone: 40,
  'tour-interest': 100,
  'tour-name': 200,
  'group-size': 30,
  'travel-date': 10,
  'departure-date': 10,
  // "2026-12" or "not-sure".
  'travel-month': 8,
  'date-flexibility': 3,
  'traveling-with-children': 3,
  'children-age-ranges': 120,
  accommodation: 20,
  'contact-method': 20,
  country: 100,
  message: 5000,
  source: 100,
  'budget-range': 20,
  // Twelve slugs joined is under 200 characters; headroom, not an invitation.
  interests: 400,
  'trip-length-days': 3,
};

const acceptedFields = new Set([
  ...Object.keys(limits),
  'company-website', '_honey', '_subject', '_template', '_next', '_captcha',
  'cf-turnstile-response', 'client-submission-id',
]);

const responseHeaders = {
  'Content-Type': 'application/json; charset=utf-8',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
};

const json = (status, body) => new Response(JSON.stringify(body), {
  status,
  headers: responseHeaders,
});

const clean = (value, max) => String(value ?? '').trim().slice(0, max);

const escapeHtml = value => String(value).replace(/[&<>"']/g, character => ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}[character]));

function allowedOrigin(request, env) {
  const origin = request.headers.get('Origin');
  // Browsers always send Origin on a cross-site or same-site POST, and this
  // endpoint is only ever called by fetch() from our own pages. A request
  // without one is therefore not a browser following our form — treat the
  // missing header as a failed check rather than an exemption from it.
  if (!origin) return false;

  const configured = String(env.ALLOWED_ORIGINS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean);

  return origin === new URL(request.url).origin || configured.includes(origin);
}

// Turnstile runs inline on our own page and never navigates the visitor to a
// challenge hosted elsewhere, which is the whole reason for preferring it to
// the CAPTCHA interstitial the FormSubmit fallback can show.
// Whether this deployment can actually verify a human. When it cannot, the
// honeypot is the only bot defence left and has to stay switched on.
const isTurnstileConfigured = env => Boolean(env.TURNSTILE_SECRET_KEY);

async function passedTurnstile(token, request, env) {
  const secret = env.TURNSTILE_SECRET_KEY;
  // Not configured (local dev, early previews): the honeypot, origin check and
  // field limits still apply. /api/health reports this so the gap is visible
  // rather than silent.
  if (!secret) return true;
  if (!token) return false;

  const form = new FormData();
  form.append('secret', secret);
  form.append('response', token);
  const clientIp = request.headers.get('CF-Connecting-IP');
  if (clientIp) form.append('remoteip', clientIp);

  try {
    const verification = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(10_000),
    });
    if (!verification.ok) return false;
    const result = await verification.json();
    const expectedHostname = new URL(request.headers.get('Origin')).hostname;
    return result.success === true && result.action === 'inquiry' && result.hostname === expectedHostname;
  } catch {
    // A verification outage must not silently let unverified traffic through.
    return false;
  }
}

function normalizePayload(input) {
  const payload = Object.fromEntries(
    Object.entries(limits).map(([field, max]) => [field, clean(input[field], max)]),
  );
  payload['tour-name'] = TOUR_NAMES.get(payload['tour-interest']) || '';
  payload.source = 'Website inquiry';
  // Tick order on the page means nothing and a client can send one value
  // twice. Kept in the form's order, once each, so the same answer is always
  // the same string in the table. Anything unrecognised is kept rather than
  // dropped here, so the validator refuses it instead of it vanishing.
  const chosen = [...new Set(String(payload.interests || '').split(',').map(value => value.trim()).filter(Boolean))];
  payload.interests = [
    ...[...INTERESTS.keys()].filter(key => chosen.includes(key)),
    ...chosen.filter(value => !INTERESTS.has(value)),
  ].join(',');
  return payload;
}

function validateInputShape(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return 'Inquiry must be a JSON object.';
  for (const [field, value] of Object.entries(input)) {
    if (!acceptedFields.has(field)) return 'Inquiry contains an unexpected field.';
    if (typeof value !== 'string') return 'Inquiry fields must contain text.';
    const max = limits[field] || (field === 'cf-turnstile-response' ? 2048 : field === 'client-submission-id' ? 36 : 200);
    if (new TextEncoder().encode(value).byteLength > max * 4 || value.length > max) {
      return 'One or more inquiry fields are too long.';
    }
  }
  return null;
}

function validate(payload) {
  if (!payload['first-name'] || !payload['last-name']) return 'Please provide your first and last name.';
  if (!EMAIL_PATTERN.test(payload.email)) return 'Please provide a valid email address.';
  // Required here as well as in the markup. `required` on the input is a
  // convenience for someone filling the form in a browser, not a rule: this
  // endpoint is reachable directly, so a field the business depends on has to
  // be checked where it cannot be skipped. clean() has already trimmed, so a
  // field holding only spaces arrives here empty and is refused.
  if (!payload.country) return 'Please provide your country of residence.';
  // The form offers a fixed list, so anything else was not chosen from it.
  // Rejecting rather than storing keeps one spelling of one country in the
  // table: the reason for the selector in the first place.
  if (!COUNTRY_CODES.has(payload.country)) return 'Please choose your country of residence from the list.';
  // Required for the same reason as country: the business plans against these
  // three, and the markup's `required` is a convenience, not a rule.
  if (!payload['tour-interest']) return "Please choose an experience, or tell us you're open to ideas.";
  if (!payload['group-size']) return "Please tell us who's traveling.";
  // Timing is required, a date is not: an exact arrival date or a rough month
  // answers it, and exactly one of them does.
  if (!payload['travel-date'] && !payload['travel-month']) return "Please give us a preferred arrival date, or tell us roughly when you'd like to travel.";
  if (payload['travel-date'] && payload['travel-month']) return 'Please give either an exact arrival date or a rough month, not both.';
  if ([payload['first-name'], payload['last-name'], payload.email, payload.phone, payload.country, payload['children-age-ranges']].some(value => CONTROL_CHARACTER_PATTERN.test(value))) {
    return 'Inquiry contains invalid characters.';
  }
  if (!GROUP_SIZES.has(payload['group-size'])) return 'Please provide a valid group size.';
  if (!TOUR_NAMES.has(payload['tour-interest'])) return 'Please select a valid tour.';
  if (!DATE_FLEXIBILITY.has(payload['date-flexibility'])) return 'Please provide a valid date-flexibility choice.';
  if (!CHILDREN_CHOICES.has(payload['traveling-with-children'])) return 'Please provide a valid traveling-with-children choice.';
  if (!ACCOMMODATION_CHOICES.has(payload.accommodation)) return 'Please provide a valid accommodation preference.';
  if (!CONTACT_METHODS.has(payload['contact-method'])) return 'Please provide a valid contact preference.';
  if (payload['budget-range'] && !BUDGET_RANGES.has(payload['budget-range'])) return 'Please choose a budget range from the list.';
  if (payload.interests && payload.interests.split(',').some(value => !INTERESTS.has(value))) return 'Please choose interests from the list.';
  // "Not sure — recommend something" hands the choice to us, so it cannot
  // stand beside a choice already made. The form clears one when the other is
  // ticked; this refuses the pair from anything that is not the form.
  // normalizePayload has already de-duplicated, so on its own it is exactly
  // the string "not-sure".
  if (payload.interests.split(',').includes('not-sure') && payload.interests !== 'not-sure') {
    return 'Please choose specific interests or ask us to recommend something, not both.';
  }
  if (payload['trip-length-days']) {
    // Mirrors the children's-ages rule below: an answer to a question the
    // form only asks for a custom trip does not belong on any other enquiry.
    if (payload['tour-interest'] !== 'custom') return 'Trip length applies only to a custom trip.';
    if (!/^\d{1,2}$/.test(payload['trip-length-days'])) return 'Please give trip length as a number of days.';
    const days = Number(payload['trip-length-days']);
    if (days < 1 || days > 60) return 'Please give a trip length between 1 and 60 days.';
  }
  if (payload.phone && !/^[+()\d\s.-]+$/.test(payload.phone)) return 'Please provide a valid phone number.';
  if (payload['contact-method'] === 'whatsapp' && !payload.phone) return 'Please provide a phone number for WhatsApp contact.';
  if (payload['traveling-with-children'] !== 'yes' && payload['children-age-ranges']) return 'Children age ranges require a traveling-with-children selection.';
  if (payload['travel-date']) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload['travel-date'])) return 'Please provide a valid travel date.';
    const date = new Date(`${payload['travel-date']}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== payload['travel-date']) return 'Please provide a valid travel date.';
    if (payload['travel-date'] < new Date().toISOString().slice(0, 10)) return 'Please choose today or a future travel date.';
  }
  if (payload['travel-month'] && payload['travel-month'] !== 'not-sure') {
    const offset = travelMonthOffset(payload['travel-month']);
    if (offset === null || offset < 0 || offset > TRAVEL_MONTHS_AHEAD) {
      return `Please choose a month within the next ${TRAVEL_MONTHS_AHEAD} months, or "Not sure yet".`;
    }
  }
  // The form hides the departure date on the approximate path, and the check
  // below only compares it with an arrival date that exists — so a departure
  // date with no arrival date would otherwise slip through unexamined.
  if (payload['travel-month'] && payload['departure-date']) return 'A departure date needs an exact arrival date.';
  if (payload['departure-date']) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(payload['departure-date'])) return 'Please provide a valid departure date.';
    const date = new Date(`${payload['departure-date']}T00:00:00Z`);
    if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== payload['departure-date']) return 'Please provide a valid departure date.';
    if (payload['departure-date'] < new Date().toISOString().slice(0, 10)) return 'Please choose today or a future departure date.';
    if (payload['travel-date'] && payload['departure-date'] < payload['travel-date']) return 'Departure date cannot be before arrival date.';
  }
  return null;
}

// A booking reference that can be read aloud: "PP-K7M2QX".
//
// The alphabet omits 0, O, 1, I and L because those are the characters most
// often misheard or mistyped when a reference is read over the phone or copied
// by hand.
//
// Thirty-one characters to the power of six is roughly 890 million
// combinations, far beyond what this company will issue. Uniqueness that
// matters for delivery is handled by the idempotency key, not by this.
const REFERENCE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

function bookingReference() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  let out = '';
  for (const byte of bytes) {
    // Reject the top of the byte range so every character stays equally
    // likely; 248 is the largest multiple of 31 that fits in a byte.
    if (byte >= 248) continue;
    out += REFERENCE_ALPHABET[byte % REFERENCE_ALPHABET.length];
    if (out.length === 6) break;
  }
  // Rejection can, very rarely, leave us short. Top up rather than return a
  // stubby reference.
  while (out.length < 6) {
    out += REFERENCE_ALPHABET[Math.floor(Math.random() * REFERENCE_ALPHABET.length)];
  }
  return `PP-${out}`;
}

function inquiryText(payload, requestId) {
  return [
    `Inquiry reference: ${requestId}`,
    `Name: ${payload['first-name']} ${payload['last-name']}`,
    `Email: ${payload.email}`,
    `Phone / WhatsApp: ${payload.phone || 'Not provided'}`,
    `Tour: ${payload['tour-name'] || payload['tour-interest'] || 'Not selected'}`,
    `Group size: ${payload['group-size'] || 'Not provided'}`,
    `Preferred date: ${payload['travel-date'] || 'Not provided'}`,
    `Departure date: ${payload['departure-date'] || 'Not provided'}`,
    `Approximate timing: ${travelMonthLabel(payload['travel-month']) || 'Not provided'}`,
    `Dates flexible: ${payload['date-flexibility'] || 'Not provided'}`,
    `Traveling with children: ${payload['traveling-with-children'] || 'Not provided'}`,
    `Children's age ranges: ${payload['children-age-ranges'] || 'Not provided'}`,
    `Accommodation: ${payload.accommodation || 'Not provided'}`,
    `Budget per person: ${BUDGET_RANGES.get(payload['budget-range']) || 'Not provided'}`,
    `Interests: ${interestLabels(payload.interests) || 'Not provided'}`,
    `Trip length: ${payload['trip-length-days'] ? `${payload['trip-length-days']} days` : 'Not provided'}`,
    `Country: ${payload.country ? `${countryName(payload.country)} (${payload.country})` : 'Not provided'}`,
    `Preferred contact: ${payload['contact-method'] || 'Not provided'}`,
    `Source: ${payload.source || 'Website inquiry'}`,
    '',
    'Message:',
    payload.message || 'No additional message.',
  ].join('\n');
}

function inquiryHtml(payload, requestId) {
  const row = (label, value) => `<tr><th align="left" style="padding:8px;border-bottom:1px solid #ddd">${escapeHtml(label)}</th><td style="padding:8px;border-bottom:1px solid #ddd">${escapeHtml(value || 'Not provided')}</td></tr>`;
  return `
    <h1>New People &amp; Places tour inquiry</h1>
    <p><strong>Inquiry reference:</strong> ${escapeHtml(requestId)}</p>
    <table style="border-collapse:collapse">
      ${row('Name', `${payload['first-name']} ${payload['last-name']}`)}
      ${row('Email', payload.email)}
      ${row('Phone / WhatsApp', payload.phone)}
      ${row('Tour', payload['tour-name'] || payload['tour-interest'])}
      ${row('Group size', payload['group-size'])}
      ${row('Preferred date', payload['travel-date'])}
      ${row('Departure date', payload['departure-date'])}
      ${row('Approximate timing', travelMonthLabel(payload['travel-month']))}
      ${row('Dates flexible', payload['date-flexibility'])}
      ${row('Traveling with children', payload['traveling-with-children'])}
      ${row("Children's age ranges", payload['children-age-ranges'])}
      ${row('Accommodation', payload.accommodation)}
      ${row('Budget per person', BUDGET_RANGES.get(payload['budget-range']) || '')}
      ${row('Interests', interestLabels(payload.interests))}
      ${row('Trip length', payload['trip-length-days'] ? `${payload['trip-length-days']} days` : '')}
      ${row('Country', payload.country ? `${countryName(payload.country)} (${payload.country})` : '')}
      ${row('Preferred contact', payload['contact-method'])}
      ${row('Source', payload.source || 'Website inquiry')}
    </table>
    <h2>Message</h2>
    <p style="white-space:pre-wrap">${escapeHtml(payload.message || 'No additional message.')}</p>
  `;
}

/**
 * Record a delivered enquiry.
 *
 * Called only after Resend has accepted the message, and deliberately in that
 * order. The email is how this business actually receives an enquiry; this
 * table is how it counts them later. Writing first would mean a database
 * outage could stop an enquiry reaching anyone, which trades something that
 * matters for something that does not.
 *
 * So a failure here never reaches the visitor: they have been helped, the
 * team has the email. It is logged with the reference instead, which is the
 * one string that ties the lost row back to a message someone can read.
 *
 * `ON CONFLICT DO NOTHING` because the id is the same idempotency key sent to
 * Resend: if a client retries, Resend drops the duplicate email and this drops
 * the duplicate row, so the two stay in step.
 *
 * Returns a reason rather than throwing, so the caller decides what to log.
 */
const ENQUIRY_COLUMNS = [
  'id', 'reference', 'created_at', 'status', 'source',
  'first_name', 'last_name', 'email', 'phone', 'country',
  'tour_interest', 'tour_name', 'group_size', 'travel_date', 'departure_date',
  'date_flexibility', 'traveling_with_children', 'children_age_ranges',
  'accommodation', 'contact_method', 'message',
  'budget_range', 'interests', 'trip_length_days', 'travel_month',
];

const INSERT_ENQUIRY = `INSERT INTO enquiries (${ENQUIRY_COLUMNS.join(', ')}) `
  + `VALUES (${ENQUIRY_COLUMNS.map(() => '?').join(', ')}) ON CONFLICT(id) DO NOTHING`;

async function storeEnquiry(env, payload, {id, reference, createdAt}) {
  // No binding is a valid state, not a fault: a preview without the database
  // attached still has to deliver enquiries. /api/health reports it so the gap
  // is visible rather than silent.
  if (!env.DB || typeof env.DB.prepare !== 'function') return {stored: false, reason: 'not-configured'};

  try {
    await env.DB.prepare(INSERT_ENQUIRY).bind(
      id,
      reference,
      createdAt,
      'new',
      payload.source || 'Website inquiry',
      payload['first-name'],
      payload['last-name'],
      payload.email,
      payload.phone,
      payload.country,
      payload['tour-interest'],
      payload['tour-name'],
      payload['group-size'],
      payload['travel-date'],
      payload['departure-date'],
      payload['date-flexibility'],
      payload['traveling-with-children'],
      payload['children-age-ranges'],
      payload.accommodation,
      payload['contact-method'],
      payload.message,
      payload['budget-range'],
      payload.interests,
      payload['trip-length-days'],
      payload['travel-month'],
    ).run();
    return {stored: true};
  } catch (error) {
    return {stored: false, reason: 'write-failed', message: error?.message};
  }
}

async function handlePost({request, env}) {
  if (!allowedOrigin(request, env)) return json(403, {error: 'Request origin is not allowed.'});

  const contentType = request.headers.get('Content-Type') || '';
  if (contentType.split(';', 1)[0].trim().toLowerCase() !== 'application/json') {
    return json(415, {error: 'Expected a JSON request.'});
  }

  const declaredLength = Number(request.headers.get('Content-Length') || 0);
  if (declaredLength > MAX_BODY_BYTES) return json(413, {error: 'Inquiry is too large.'});

  let input;
  try {
    const raw = await request.text();
    if (new TextEncoder().encode(raw).byteLength > MAX_BODY_BYTES) {
      return json(413, {error: 'Inquiry is too large.'});
    }
    input = JSON.parse(raw);
  } catch {
    return json(400, {error: 'Inquiry could not be read.'});
  }

  const shapeError = validateInputShape(input);
  if (shapeError) return json(400, {error: shapeError});

  // Verified before any real work: a token that fails here should cost us
  // nothing beyond the check itself.
  const turnstileVerified = await passedTurnstile(clean(input['cf-turnstile-response'], 2048), request, env);
  if (!turnstileVerified) {
    return json(403, {error: 'We could not confirm this was submitted by a person. Please reload the page and try again.'});
  }

  // The honeypot applies only when Turnstile could not verify the request —
  // that is, on a deployment with no secret configured.
  //
  // It must not run before Turnstile. Browsers autofill hidden fields, and a
  // field named `company-website` is filled from a saved profile by some
  // browsers, so an unconditional check discards genuine enquiries: the
  // visitor sees success, nothing is delivered, and no error is recorded.
  // Turnstile is a far stronger signal than a hidden input, so once it has
  // confirmed a human a filled trap indicates autofill rather than a bot.
  if (!isTurnstileConfigured(env) && clean(input['company-website'], 200)) {
    // Return a normal success response so a bot does not learn how the filter
    // works.
    return json(200, {ok: true});
  }

  const payload = normalizePayload(input);
  const validationError = validate(payload);
  if (validationError) return json(400, {error: validationError});

  const submittedId = clean(input['client-submission-id'], 36);
  if (submittedId && !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(submittedId)) {
    return json(400, {error: 'Inquiry contains an invalid submission identifier.'});
  }

  if (!env.RESEND_API_KEY || !env.INQUIRY_TO_EMAIL || !env.INQUIRY_FROM_EMAIL) {
    return json(503, {error: 'Inquiry delivery is not configured.'});
  }

  // Two identifiers, because they have opposing requirements.
  //
  // requestId is the idempotency key. It is never shown, and a repeat would
  // make Resend treat a second genuine enquiry as a duplicate and drop it, so
  // it stays a full UUID.
  //
  // reference is quoted by guests over the phone, so it optimises for being
  // read aloud instead. A collision there is harmless.
  const requestId = submittedId || crypto.randomUUID();
  const reference = bookingReference();
  let emailResponse;
  try {
    emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${env.RESEND_API_KEY}`,
        'Content-Type': 'application/json',
        'Idempotency-Key': requestId,
      },
      body: JSON.stringify({
        from: env.INQUIRY_FROM_EMAIL,
        to: [env.INQUIRY_TO_EMAIL],
        reply_to: payload.email,
        subject: `Tour inquiry: ${payload['tour-name'] || 'General request'}`,
        text: inquiryText(payload, reference),
        html: inquiryHtml(payload, reference),
      }),
      signal: AbortSignal.timeout(10_000),
    });
  } catch {
    console.error('Inquiry provider request failed', {requestId});
    return json(502, {error: 'Inquiry delivery could not be confirmed.'});
  }

  if (!emailResponse.ok) {
    // Do not expose provider details or customer data to the browser.
    console.error('Inquiry provider rejected request', {requestId, status: emailResponse.status});
    return json(502, {error: 'Inquiry delivery could not be confirmed.'});
  }

  // The email is away. Everything from here is bookkeeping, and none of it may
  // change what the visitor is told.
  const storage = await storeEnquiry(env, payload, {
    id: requestId,
    reference,
    createdAt: new Date().toISOString(),
  });
  if (!storage.stored && storage.reason !== 'not-configured') {
    // Loud, and carrying the reference: the email exists and can be read, so
    // this row can be reconstructed by hand if it ever matters.
    console.error('Inquiry stored to email but not to the database', {
      requestId, reference, reason: storage.reason, message: storage.message,
    });
  }

  return json(200, {ok: true, reference});
}

export function onRequest(context) {
  if (context.request.method !== 'POST') {
    return json(405, {error: 'Method not allowed.'});
  }
  return handlePost(context);
}
