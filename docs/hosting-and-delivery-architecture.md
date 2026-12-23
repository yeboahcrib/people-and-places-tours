# Hosting and Delivery Architecture

**Status:** Active architecture record
**Verified:** August 17, 2026 (previous verification August 2, 2026, superseded)

## Current production state

The public website is hosted on Cloudflare Pages:

- Repository: `yeboahcrib/people-and-places-tours`
- Public URL: `https://peopleplacesgh.com`
- Source branch: `main`, via Cloudflare's GitHub integration
- Build command: `npm run build`
- Publish directory: `dist/`
- `_headers` applied: yes
- Pages Functions active: yes (`/api/inquiry`, `/api/health`)
- HTTPS: enforced
- GitHub Pages: switched off; `https://yeboahcrib.github.io/people-and-places-tours/`
  returns 404

Cloudflare builds the site itself. Merging to `main` is therefore the
deployment action — there is no separate publish step. Pushing any other branch
produces a `*.pages.dev` preview build, which is the intended place to verify a
change before merging.

### How this was verified

Re-checkable from outside the Cloudflare dashboard, which matters because the
previous version of this document asserted a host that had already changed:

- `GET /api/health` returns the deployed commit SHA. On August 17, 2026 it
  returned `05bb776`, the merge of PR #1, a commit present only on `main`.
- Production `/contact` carries `data-inquiry-mode="cloudflare"`.
  `scripts/render-booking.mjs` emits that value only when `CF_PAGES` is set,
  which Cloudflare sets during its own builds and nothing else does. A locally
  built `dist/` uploaded by hand would read `fallback`, so this is positive
  evidence that Cloudflare runs the build.
- Production response headers carry the full `_headers` policy — CSP, HSTS,
  `frame-ancestors 'none'` — which a static branch host cannot apply.

### Preview deployments

Preview deployments **are** enabled. Pushing a branch produces
`https://<branch>.people-and-places-tours.pages.dev` within roughly a minute,
and `GET /api/health` on it reports the deployed commit, so a preview can be
matched to a branch tip with certainty.

**Previews do not have the inquiry secrets bound.** Verified 17 August 2026 on a
branch preview: `/api/health` returned `status: degraded` with
`deliveryConfigured: false` and `botProtectionConfigured: false`, while
`/contact` still served `data-inquiry-mode="cloudflare"` because `CF_PAGES` is
set there. The form on a preview therefore posts to a Function that cannot
deliver, and Turnstile is absent.

The consequence is worth stating plainly, because it contradicts the obvious
reading of "test on preview, then merge": **the booking flow — the one path on
this site that costs money when it breaks — cannot be verified end to end on a
preview.** Layout, copy, navigation and rendering can. Delivery cannot.

Two ways to close that gap, whichever suits:

- Bind preview-scoped `RESEND_API_KEY`, `INQUIRY_TO_EMAIL`,
  `INQUIRY_FROM_EMAIL` and `TURNSTILE_SECRET_KEY` (plus the
  `TURNSTILE_SITE_KEY` build variable) in the Cloudflare preview environment,
  ideally pointed at a test recipient. Previews then exercise the real path.
- Or accept it, and treat any change touching the inquiry Function, the booking
  form, or `render-booking.mjs` as requiring a real submission check in
  production immediately after merge.

### Remaining unknown

Cloudflare rate limiting on `POST /api/inquiry` is dashboard-only, cannot be
proven from HTTP responses, and is still an open security sign-off blocker.

## Approved target state

Cloudflare Pages hosting is now in place. **Storyblok is the editorial CMS and
the live content source.** Sanity was taken out of the build on 23 December
2026; the committed files are the base content layer the adapters merge over.

```text
Storyblok CMS
   │ published editorial content
   ▼
Static site build
   ├── shared layouts and components
   ├── generated tour and marketing pages
   └── validated public output in dist/
          │
          ▼
Cloudflare Pages CDN
   ├── static HTML, CSS, JavaScript and assets
   └── Pages Function for private inquiry processing
```

The site remains statically delivered. Storyblok changes trigger a new build;
visitors receive generated HTML from Cloudflare's CDN rather than depending on
a live CMS request for every page view.

## Responsibility boundaries

### Storyblok

Storyblok owns public editorial content such as tours, homepage sections,
founder profiles, reviews, trust facts, policies, navigation, and approved
media.

Storyblok must not hold:

- Customer inquiries
- Private contact details collected through the inquiry form
- Payment records or card information
- Future reservation and availability state

### Static frontend

The frontend owns presentation, accessible interactions, responsive behavior,
SEO output, and resilient fallback rendering. Essential public content should
be present in generated HTML rather than requiring browser JavaScript to create
the page from an empty mount.

### Inquiry service

Private inquiries pass through a narrowly scoped Cloudflare Pages Function. It
validates input, enforces size limits, applies bot controls, sends operational
notifications, and keeps private inquiry data out of the CMS.

The FormSubmit fallback remains in the committed source and stays operational
for any build that cannot run a Function. This is not vestigial: it is what a
non-Cloudflare build degrades to, and it must not be removed on the assumption
that every build has a Function behind it.

## Build boundary

`npm run build` creates `dist/` through an explicit allow-list. Public output
includes root HTML/CSS/browser JavaScript, `assets/`, `.well-known/`, `_headers`,
`robots.txt`, and `sitemap.xml`.

It excludes `docs/`, `tests/`, `studio/`, dependencies, Git metadata, package
manifests, and contributor instructions. This is a security and encapsulation
boundary: new internal directories are private by default.

## Host-specific behavior

| Capability | Cloudflare Pages (live) | GitHub Pages (retired) |
| --- | --- | --- |
| Static CDN | Yes | Yes |
| Publish input | `dist/` | Root of `main` |
| Runs `npm run build` | Yes | No |
| Applies `_headers` | Yes | No |
| Server-side form code | Pages Functions | No |
| CMS build webhook | Configured | Not configured |
| HTTPS | Enforced | Enforced |

The GitHub Pages column is kept as the record of what was given up at cutover,
not as an available fallback: Pages is switched off, and re-enabling it would
serve a host that cannot run the inquiry Function or apply `_headers`.

The Cloudflare `_headers` policy includes HTTPS enforcement, MIME-sniffing
protection, clickjacking prevention, a restricted Permissions Policy, opener
isolation, and a Content Security Policy. Inline JavaScript and HTML event
handlers are prohibited. Inline CSS remains temporarily permitted because the
current hand-written pages contain extensive `style` attributes; removing that
exception is part of the later shared-component/style encapsulation phase.

## Migration sequence

Steps 1–5, 7 and 8 are complete; the custom domain cutover to
`https://peopleplacesgh.com` has happened and Cloudflare is the live host.

1. ~~Keep the GitHub Pages site operational while audit fixes are made.~~ Done;
   Pages has since been switched off.
2. ~~Harden the inquiry experience without removing its working static-host
   fallback.~~ Done; the fallback is retained by build-time mode selection.
3. ~~Complete security, accessibility, responsive, rendering, and monitoring
   improvements.~~ Done, with the open items tracked in the security audit.
4. ~~Introduce shared templates/components and generate static pages.~~ Done for
   templates and build-time rendering; Storyblok is the live source.
5. ~~Configure Cloudflare Pages with `npm run build` and output directory
   `dist`.~~ Done.
6. ~~Add a CMS publish webhook that triggers a Cloudflare build.~~ Done on
   21 August 2026 for Sanity and on 9 September 2026 for Storyblok. Storyblok's
   is the live path; see "Publishing from Storyblok" below.
7. ~~Add and verify the Cloudflare inquiry function, notification delivery, and
   privacy disclosures.~~ Done; `/api/health` reports delivery and bot
   protection configured. **Rate limiting remains outstanding.**
8. ~~Validate preview and production, then switch the public domain
   deliberately.~~ Done.
9. Rollback capability: no longer a GitHub Pages revert. Roll back by
   redeploying a previous Cloudflare build or reverting the commit on `main`.

Hosted payments or a separate transactional booking service are a later phase.
They do not change the decision to keep public marketing and tour pages static.

### Shared-component migration status

The build now replaces each page's legacy navigation and footer copies with the
canonical `src/partials/navigation.html` and `src/partials/footer.html`
components. These are build-time includes, not
browser-side web components: navigation is present in the delivered HTML even
when JavaScript is unavailable. Active-page state is applied consistently by
`script.js`, including mapping tour-detail pages back to Packages.

Legacy page-level shell markup remains in the root HTML. The original reason —
that GitHub Pages published those source files directly — no longer applies now
that `dist/` is the production artifact, so this markup is a genuine cleanup
opportunity rather than a constraint. Removing it is safe only for pages whose
shell is fully build-generated; verify with `npm run test:resilience` and
`npm run test:visual` before deleting any of it.

The build also evaluates the existing homepage renderer in an isolated build
context and injects the resulting ten sections into `dist/index.html`. Tour
catalogue cards are generated into both the homepage and Packages page. Browser
JavaScript remains as a transition-time enhancement for filters and dynamic
state, but essential tour discovery no longer depends on it. A dedicated
JavaScript-disabled browser test protects this progressive-rendering contract.

Tour catalogue facts now pass through `scripts/tour-source.mjs`. The validated
committed catalogue in `tours.js` is the base, and Storyblok records layer over
it one tour at a time, joined by slug; image URLs and legacy detail-page
filenames remain local. Fallback is per record, not per build: an invalid or
unavailable Storyblok record leaves that one tour on its committed base instead
of taking down the catalogue. Only authoritative delivery may drop a record
outright, and it defaults off.

Homepage primary copy follows the same shape: `scripts/homepage-source.mjs`
returns the committed content, and `scripts/storyblok-homepage-source.mjs`
layers the Storyblok homepage story over it — eyebrow, headline, body, order,
and referenced calls to action. The richer local structures (founder cards,
pathways, reviews, planning steps, and current media) remain as presentation
data until their dedicated CMS models and imagery are approved. Every named
section must exist exactly once and in the approved order when Storyblok is
enabled. Browser JavaScript does not overwrite the generated CMS markup; it
renders the local fallback only when the legacy source page is empty.

## Inquiry transition implementation

The repository contains `functions/api/inquiry.js`, which is live and serving
`POST /api/inquiry` in production.

`contact.html` in the repository still carries `data-inquiry-mode="fallback"`
alongside its FormSubmit action, and that is correct — the value is rewritten at
build time. `scripts/render-booking.mjs` sets it to `cloudflare` when `CF_PAGES`
is present and leaves it as `fallback` otherwise, so the host decides, not the
browser. A runtime hostname test was rejected deliberately: it cannot tell a
custom domain that has a Function from one that does not, and guessing wrong
routes real enquiries to the fallback with no error raised. Do not "fix" the
committed `fallback` value to `cloudflare`; that would break every non-Cloudflare
build, including local ones.

The function uses bounded server-side validation, a honeypot, same-origin or
allow-listed origin checks, non-cacheable responses, provider idempotency, and
Resend for email delivery. Secrets belong in Cloudflare environment bindings
and must never be committed. Cloudflare rate limiting and Turnstile remain
cutover gates; the honeypot alone is not sufficient protection for a public
production form.

## Availability signals

Each production build creates `dist/health.json` containing the build status,
revision, and timestamp. Cloudflare also exposes `/api/health` for the inquiry
service. These signals remain separate so an inquiry configuration failure does
not incorrectly make the static travel site unhealthy. Monitoring and response
procedures are defined in `docs/availability-and-monitoring-runbook.md`.

## Cutover checklist

Settings to enter when creating the Cloudflare Pages project. Framework preset
is **None** — this is a plain static build.

| Setting | Value |
| --- | --- |
| Build command | `npm run build` |
| Output directory | `dist` |
| Node version | read from `.nvmrc` (22) |

`.nvmrc` exists so the Node version is version-controlled rather than typed
into a dashboard. Cloudflare's default is older than this build needs, and the
failure it produces is a confusing syntax error rather than a clear message.

**Runtime variables** — used by the inquiry Function when a visitor submits:

| Variable | Purpose |
| --- | --- |
| `RESEND_API_KEY` | Sends the notification email. Secret |
| `INQUIRY_TO_EMAIL` | Where enquiries arrive |
| `INQUIRY_FROM_EMAIL` | Must be on a Resend-verified domain |
| `ALLOWED_ORIGINS` | Origins permitted to post. Include the live domain and any preview host in use |
| `TURNSTILE_SECRET_KEY` | Server half of the spam check. Secret |

**Build variables** — read while the site is being generated:

| Variable | Purpose |
| --- | --- |
| `SITE_URL` | Canonical tags, sitemap, and the no-JS form redirect. Defaults to the live domain; **set it explicitly on preview environments** or previews will emit canonical tags pointing at production |
| `TURNSTILE_SITE_KEY` | Public half of the spam check |
| `STORYBLOK_PREVIEW_API_TOKEN` | Storyblok Preview access token. Absent means the committed content is used. The `STORYBLOK_*_ENABLED` flags and `STORYBLOK_REGION` go with it — see `docs/storyblok-phase3b-local.md` |

### Order of operations

**This checklist was executed at cutover and is retained as the launch record.**
Steps 1–5 are complete: the domain is pointed, the Function is live, and
`/api/health` reports delivery and bot protection configured. Re-run it only if
the site is rebuilt on a new Cloudflare project or moved to another host.

1. Deploy without `SANITY_STUDIO_PROJECT_ID` first. This isolates hosting
   problems from CMS problems; adding both at once means a failure could be
   either.
2. Start Resend domain verification early — it waits on DNS propagation and is
   the most likely thing to hold up launch.
3. Submit a real enquiry on the `.pages.dev` URL before pointing the domain. At
   the time this was written the Function had never executed, because the
   previous host could not run it, making this its first real test and the one
   step with no prior evidence behind it.
4. Test with JavaScript disabled too. That path goes to FormSubmit rather than
   the Function, and it is the only way to check the fallback still works.
5. Point the domain last.

### Why the no-JS form still uses a third party

The Function requires a Turnstile token, and Turnstile needs JavaScript to
produce one. A visitor without JavaScript therefore cannot use the Function at
all — a submission would be rejected as unverified. FormSubmit remains their
fallback for that reason, not through inertia. Removing it would silently drop
those enquiries.

## Publishing from Sanity (retired)

**Retired 23 December 2026**, when Sanity came out of the build. It had been
the base content layer beneath every Storyblok merge; the committed files are
that base now, and nothing in the build reads Sanity or its environment
variable. This section is kept as the record of how the path worked. For the
workflow an editor uses, see **Publishing from Storyblok** below.

Set up 21 August 2026. Two pieces, both configured through dashboards; there is
nothing in this repository that implements them.

**Cloudflare deploy hook** — Pages → Settings → Deploy Hooks, named
`Sanity publish`, targeting `main`. It returns a URL that triggers a production
build when anything POSTs to it. Treat that URL as a secret: possession of it
is authority to rebuild the site.

**Sanity webhook** — manage.sanity.io → API → Webhooks, named
`Cloudflare deploy`, pointing at that URL, dataset `production`, firing on
create, update and delete. **Drafts are excluded.** They must stay excluded:
Sanity autosaves drafts continuously, so including them would trigger a build
on roughly every keystroke.

Measured end to end, a publish reaches the live site in about **140 seconds**.
Cloudflare's Deployments list does not refresh on its own — a build that looks
absent is usually a stale page.

What this did not change: the site is still statically built and served. The
webhook rebuilt it; it never made page views query Sanity.

`SANITY_STUDIO_PROJECT_ID=30a0uykw` was set in the Cloudflare **Production**
scope only, and **the owner deleted it on 23 December 2026**. Leaving it set is
what dropped Ghana at 70 from that day's first deploy — the catalogue came from
Sanity's list of active tours, which did not have the new trip. Nothing in the
build has read it since Sanity came out, so removing it changed no output; it
is gone so the next person does not read it as a live dependency.

## Publishing from Storyblok

Set up and verified 9 September 2026. This is the path an editor uses now. Like
the Sanity one it is two dashboard pieces, and nothing in this repository
implements it.

**Cloudflare deploy hook** — Pages → Settings → Deploy Hooks, named
`Storyblok publish`, targeting `main`. Treat the URL it returns as a secret:
possession of it is authority to rebuild the site. It is not signed and not
checked, so a Storyblok webhook secret would be sent and ignored; the URL
staying private is the whole access model.

**Storyblok webhook** — Settings → Webhooks, named `Cloudflare deploy`,
pointing at that URL, firing on **story published, unpublished, deleted and
moved**.

Those four and no others. Assets and datasources are deliberately excluded: the
build reads exactly one endpoint, `/v2/cdn/stories/...`, and each story carries
its own copy of an asset's filename and alt text, so an asset edit only reaches
the site when the story using it is republished. *Moved* is included because
every adapter matches its record by full slug — `tours/day-short-experiences/kumasi`,
`policies/privacy`, `globals/site` — so moving a story to another folder makes
the adapter stop finding it and the page fall back silently. A build is what
surfaces that in the health report.

No save or draft trigger is selected. Storyblok autosaves while an editor
types, which would mean a build every few seconds — the same reason the Sanity
webhook excludes drafts.

### What was verified

Tested by republishing `globals/site` with byte-identical content: a real
publish event with nothing changed on the site, so the delivery path could be
proven without touching what a visitor sees.

| | |
| --- | --- |
| Publish | 00:56:54Z |
| Production build finished | 00:57:39Z |
| Elapsed | about 45 seconds |
| Manual Cloudflare action | none |

After that webhook-triggered build, production reported `status: ok`, Tours
13 of 13 applied with zero on fallback, no withdrawals and no transport,
auth/config or content failures, and every Storyblok page source — homepage,
about, contact, globals, experiences and all five policies — still `applied`.

**Publishing in Storyblok therefore needs no "Retry deployment" in Cloudflare.**
Saving a draft still changes nothing on the live site; publishing is what
rebuilds it.

## Open: GitHub to Cloudflare deploy triggering

Separate from the above and **not investigated or changed**. During the session
of 8 September 2026, pushes to `main` did not reliably start a Cloudflare build:

- an empty commit produced no build and never appeared in the deployment list;
- a force-push (a rebase) produced none either;
- an ordinary commit usually did, but one sat unbuilt for several minutes until
  a further push forced it.

A manual dashboard action always worked. Note that this project's Deployments
view offers Retry and Rollback per deployment but no "Create deployment", and
both rebuild an *existing* commit — so neither can pick up a new branch head.
Retry is right when the code is already correct and only content or an
environment variable changed, and wrong when the code itself has moved.

This affects code deploys only. Content publishing is covered by the Storyblok
webhook above. The next step, when someone picks it up, is the repository's
Settings → Webhooks delivery log, which shows whether GitHub is sending the
events and how Cloudflare responds.
