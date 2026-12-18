const {chromium} = require('playwright');

const {serveDist} = require('./serve-dist.js');

// Serves dist/, not the source tree. Tour pages are generated from the CMS and
// have no file in the repository, and the navigation and footer are injected at
// build time — so a source server both 404s on tour pages and cannot see a
// navigation change at all. An explicit BASE_URL still wins.
let BASE_URL = process.env.BASE_URL;
// 320 is WCAG 1.4.10's reflow width, not a device width — it is the point the
// spec names, and it sat below this suite's floor. .contact-info-grid
// overflowed by 14px there for as long as the page has existed, invisible to
// every check because the smallest width tested was 375.
const widths = [320, 375, 390, 430, 768, 1024, 1440];
const pages = [
  '/index.html',
  '/packages.html',
  '/about.html',
  '/contact.html',
  '/accra-city-tour.html',
  '/just-go-ghana.html',
  '/cancellation-refund-policy.html',
  '/travel-insurance.html',
  '/privacy-policy.html',
  '/booking-terms.html',
  '/travel-information.html',
  '/cape-coast-day-tour.html',
  '/volta-community-tour.html',
  '/ghana-at-70.html',
];

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

(async () => {
  const hosted = BASE_URL ? null : await serveDist();
  BASE_URL = BASE_URL || hosted.origin;
  const browser = await chromium.launch({headless: true});

  for (const width of widths) {
    const context = await browser.newContext({
      viewport: {width, height: 900},
      hasTouch: width <= 768,
      isMobile: width <= 430,
      reducedMotion: 'reduce',
    });

    for (const path of pages) {
      const page = await context.newPage();
      // Layout and reduced-motion assertions depend on the final stylesheet,
      // so wait for page resources rather than measuring unstyled HTML.
      await page.goto(`${BASE_URL}${path}`, {waitUntil: 'load'});
      await page.waitForTimeout(50);

      const audit = await page.evaluate(() => {
        const visible = element => {
          const style = getComputedStyle(element);
          const rect = element.getBoundingClientRect();
          return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        };
        const criticalControls = [...document.querySelectorAll('.nav-toggle, .btn, button, input:not([type="hidden"]):not([tabindex="-1"]), select, textarea')]
          .filter(visible)
          .map(element => {
            // A checkbox or radio inside a <label> is tapped through the label:
            // the whole label is the hit area, as CLAUDE.md's "measure the
            // click area, not the text" intends. The label is still held to
            // the same 32px. Anything not wrapped is measured as itself.
            const hitArea = element.matches('input[type="checkbox"], input[type="radio"]') && element.closest('label')
              ? element.closest('label')
              : element;
            const rect = hitArea.getBoundingClientRect();
            return {
              label: element.getAttribute('aria-label') || element.textContent.trim().slice(0, 50) || element.name || element.id,
              width: Math.round(rect.width),
              height: Math.round(rect.height),
              fontSize: parseFloat(getComputedStyle(element).fontSize),
              tag: element.tagName,
            };
          });
        const documentWidth = Math.max(document.documentElement.scrollWidth, document.body.scrollWidth);
        const navLinks = document.querySelector('.nav-links');
        const navToggle = document.querySelector('.nav-toggle');

        // `body { overflow-x: hidden }` hides anything that runs past the right
        // edge, so document width alone cannot catch a clipped control. The
        // booking button is measured directly: adding a fifth navigation link
        // once pushed it off screen between 1024px and 1180px, and every
        // existing check still passed.
        const navCta = document.querySelector('.nav-cta .btn-primary');
        const navCtaRect = navCta ? navCta.getBoundingClientRect() : null;

        // An <img> carrying width/height attributes with a percentage CSS width
        // and no height:auto renders at the attribute's height, so aspect-ratio
        // and the natural proportions are both ignored and the photograph is
        // squashed. It shipped twice in one day — the add-ons photo and the
        // About founders photo, the latter 24.6% off at desktop and 52% at
        // mobile. object-fit cover/contain are excluded: those crop by design.
        const stretchedImages = [...document.images]
          .filter(visible)
          .filter(img => img.naturalWidth > 0 && img.naturalHeight > 0)
          .filter(img => !['cover', 'contain', 'scale-down', 'none'].includes(getComputedStyle(img).objectFit))
          .map(img => {
            const rect = img.getBoundingClientRect();
            const natural = img.naturalWidth / img.naturalHeight;
            const rendered = rect.width / rect.height;
            return {
              src: (img.getAttribute('src') || '').split('/').pop().slice(0, 48),
              skew: Math.abs(rendered - natural) / natural,
              rendered: `${Math.round(rect.width)}x${Math.round(rect.height)}`,
              natural: `${img.naturalWidth}x${img.naturalHeight}`,
            };
          })
          .filter(img => img.skew > 0.05);

        // A clamped quote with no way to open it is a truncated customer review
        // shown under the words "Verified Google review". The button used to be
        // decided by character count, which cannot know how many lines a quote
        // wraps to: at 375px that stranded four quotes and at 320px seven, one
        // of them only 75 characters long.
        const strandedQuotes = [...document.querySelectorAll('.testi-quote')]
          .filter(q => q.scrollHeight > q.clientHeight + 1)
          .filter(q => { const btn = q.nextElementSibling; return !btn || !btn.classList.contains('testi-read-more') || btn.hidden; })
          .map(q => q.textContent.trim().slice(0, 40));

          // Real-device QA found the back link underneath the floating nav pill
          // on Just Go Ghana: the nav is fixed, so a hero with too little top
          // padding puts the link behind it.
          //
          // Hit-test rather than measure a gap: the nav is a centred pill, so a
          // vertical overlap only matters where the pill is actually above the
          // link. This caught the same defect at 1440px, where the link was
          // rendering inside the pill and blocked at every point across it.
          const backLink = [...document.querySelectorAll('a')]
            .find(a => /back to all experiences/i.test(a.textContent));
          const backLinkBlocked = backLink ? (() => {
            const r = backLink.getBoundingClientRect();
            const y = r.top + r.height / 2;
            return [r.left + 8, r.left + r.width / 2, r.right - 8]
              .map(x => document.elementFromPoint(x, y))
              .some(el => !el || !(el === backLink || backLink.contains(el)));
          })() : null;

          // A CMS starting point can be a sentence, and the label must stay
          // visibly separate from it.
          //
          // Measure every line box of the value, not the value's bounding box:
          // a multi-line value can technically start below its label while its
          // later lines sit beside it. And require real space — an earlier fix
          // let the value wrap onto its own line 2.4px below the label, which
          // still read as one run of text on a phone ("DeparturePickup and
          // drop-off from Accra…") and passed a test that only asked whether it
          // had wrapped. Every line must clear the label by MIN_GAP, either
          // below it or to its right.
          const MIN_GAP = 4;
          const collides = row => {
            const label = row.querySelector('strong');
            const value = row.querySelector('.trip-meta-value');
            if (!label || !value) return false;
            const box = label.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(value);
            return [...range.getClientRects()].some(line =>
              line.width > 0
              && line.top < box.bottom + MIN_GAP
              && line.left < box.right + MIN_GAP);
          };
          const describeRow = row => row.textContent.replace(/\s+/g, ' ').trim().slice(0, 40);

          // Two components show a label beside a CMS value and both can collide:
          // the meta line under the hero title, and the Trip Details card in the
          // sidebar. They are styled separately, so checking one proves nothing
          // about the other — the sidebar card was still broken after the hero
          // line was fixed, because only the hero line was being measured.
          const cardRows = [...document.querySelectorAll('.highlight-row')].map(row => {
            const [label, value] = row.querySelectorAll('span');
            return {row, label, value};
          }).filter(r => r.label && r.value);
          const metaRows = [...document.querySelectorAll('.trip-meta-item')];
          // The card's two spans need the same treatment as a label/value pair.
          const collidesInCard = ({label, value}) => {
            const box = label.getBoundingClientRect();
            const range = document.createRange();
            range.selectNodeContents(value);
            return [...range.getClientRects()].some(line =>
              line.width > 0
              && line.top < box.bottom + MIN_GAP
              && line.left < box.right + MIN_GAP);
          };
          const collidedMetaRows = [
            ...metaRows.filter(collides).map(describeRow),
            ...cardRows.filter(collidesInCard).map(r => describeRow(r.row)),
          ];

          // The rows must survive a value longer than anything currently in the
          // CMS, so this tests the component rather than today's content: swap
          // in a long sentence, re-measure, then put the original text back.
          const LONG_VALUE = 'Pickup and drop-off from Accra or your hotel, '
            + 'unless a different arrangement is requested at the time of booking.';
          const stress = (value, isBad, describe) => {
            const original = value.textContent;
            value.textContent = LONG_VALUE;
            const bad = isBad() ? describe() : null;
            value.textContent = original;
            return bad;
          };
          const collidedWhenValueIsLong = [
            ...metaRows.map(row => {
              const value = row.querySelector('.trip-meta-value');
              return value ? stress(value, () => collides(row), () => describeRow(row)) : null;
            }),
            ...cardRows.map(r =>
              stress(r.value, () => collidesInCard(r), () => describeRow(r.row))),
          ].filter(Boolean);

          // Once a form row stacks, every field sits directly above the next and
          // proximity is the only thing saying which helper belongs to which
          // input. So measure the ratio, not a single gap: a first attempt at
          // this checked only the gap inside a field, passed, and the form still
          // read as crowded on a real iPhone because the separation *between*
          // fields was barely twice it.
          //
          // Ink-to-ink, not box-to-box — line-height leading means a box gap and
          // the gap a reader actually sees are different numbers.
          const inkBounds = element => {
            const range = document.createRange();
            range.selectNodeContents(element);
            const rects = [...range.getClientRects()].filter(r => r.width > 0);
            if (!rects.length) return element.getBoundingClientRect();
            return {
              top: Math.min(...rects.map(r => r.top)),
              bottom: Math.max(...rects.map(r => r.bottom)),
            };
          };
          // Every control in this form has its native appearance reset except,
          // once, the date inputs — which is what let iOS draw their value
          // outside the padded box. Desktop engines lay them out correctly
          // either way, so only the declaration itself can be checked here.
          const unresetDateInputs = [...document.querySelectorAll('input[type="date"]')]
            .filter(input => {
              const style = getComputedStyle(input);
              return (style.appearance || style.webkitAppearance) !== 'none'
                || style.lineHeight === 'normal';
            })
            .map(input => input.id || input.name || '?');

          const stackedFields = [...document.querySelectorAll('.form-group')]
            .map(group => {
              const label = group.querySelector('.form-label');
              const input = group.querySelector('.form-input, select, textarea');
              if (!label || !input || input.getBoundingClientRect().height === 0) return null;
              const help = group.querySelector('.form-help');
              const labelInk = inkBounds(label);
              const box = input.getBoundingClientRect();
              return {
                field: input.id || input.name || '?',
                labelToInput: Math.round(box.top - labelInk.bottom),
                inputToHelp: help ? Math.round(inkBounds(help).top - box.bottom) : null,
                labelTop: labelInk.top,
                end: help ? inkBounds(help).bottom : box.bottom,
              };
            })
            .filter(Boolean);

          const crowdedFields = stackedFields.map((field, index) => {
            const next = stackedFields[index + 1];
            const inside = Math.max(field.labelToInput, field.inputToHelp ?? 0);
            if (inside < 8) return {field: field.field, reason: 'label sits on its input', inside};
            if (!next) return null;
            const between = Math.round(next.labelTop - field.end);
            // Below 2.5:1 the helper stops binding to the field above it. The
            // one field that read correctly before this fix measured 3:1.
            return between < inside * 2.5
              ? {field: field.field, inside, between, ratio: Number((between / inside).toFixed(1))}
              : null;
          }).filter(Boolean);

        return {
          documentWidth,
          crowdedFields,
          unresetDateInputs,
          strandedQuotes,
          stretchedImages,
          backLinkBlocked,
          collidedMetaRows,
          collidedWhenValueIsLong,
          viewportWidth: document.documentElement.clientWidth,
          navCta: navCtaRect && visible(navCta)
            ? {right: Math.round(navCtaRect.right), left: Math.round(navCtaRect.left)}
            : null,
          navLinksVisible: navLinks ? visible(navLinks) : false,
          navToggleVisible: navToggle ? visible(navToggle) : false,
          criticalControls,
          h1Count: document.querySelectorAll('h1').length,
          invisibleRevealCount: [...document.querySelectorAll('.reveal')].filter(element => getComputedStyle(element).opacity === '0').length,
          invisibleReveals: [...document.querySelectorAll('.reveal')]
            .filter(element => getComputedStyle(element).opacity === '0')
            .slice(0, 5)
            .map(element => ({className: element.className, section: element.closest('[data-home-section]')?.getAttribute('data-home-section')})),
        };
      });

      assert(audit.documentWidth <= audit.viewportWidth + 1, `${path} overflows horizontally at ${width}px (${audit.documentWidth}px document)`);
      assert(audit.h1Count === 1, `${path} should have exactly one h1 at ${width}px, got ${audit.h1Count}`);
      if (audit.navCta) {
        assert(
          audit.navCta.right <= audit.viewportWidth,
          `${path} clips the "Book a Tour" button at ${width}px (button ends at ${audit.navCta.right}px, viewport is ${audit.viewportWidth}px)`,
        );
        assert(audit.navCta.left >= 0, `${path} pushes the "Book a Tour" button off the left edge at ${width}px`);
      }
      assert(audit.invisibleRevealCount === 0, `${path} hides reveal content with reduced motion at ${width}px: ${JSON.stringify(audit.invisibleReveals)}`);
      assert(
        audit.strandedQuotes.length === 0,
        `${path} truncates ${audit.strandedQuotes.length} review(s) with no way to expand at ${width}px: ` +
        audit.strandedQuotes.map(q => `"${q}…"`).join(', '),
      );
      assert(
        audit.stretchedImages.length === 0,
        `${path} distorts ${audit.stretchedImages.length} image(s) at ${width}px: ` +
        audit.stretchedImages.map(i => `${i.src} rendered ${i.rendered} from ${i.natural} (${Math.round(i.skew * 100)}% off)`).join('; '),
      );

      if (width <= 768) {
        assert(!audit.navLinksVisible, `${path} desktop navigation is visible at ${width}px`);
        assert(audit.navToggleVisible, `${path} mobile navigation toggle is hidden at ${width}px`);
        const undersized = audit.criticalControls.filter(control => control.width < 32 || control.height < 32);
        assert(undersized.length === 0, `${path} has undersized critical controls at ${width}px: ${JSON.stringify(undersized)}`);

        if (path === '/contact.html' && width <= 430) {
          const smallFormText = audit.criticalControls.filter(control => ['INPUT', 'SELECT', 'TEXTAREA'].includes(control.tag) && control.fontSize < 16);
          assert(smallFormText.length === 0, `${path} form controls may trigger mobile zoom at ${width}px: ${JSON.stringify(smallFormText)}`);
        }
      } else {
        assert(audit.navLinksVisible, `${path} desktop navigation is hidden at ${width}px`);
        assert(!audit.navToggleVisible, `${path} mobile navigation toggle is visible at ${width}px`);
      }

      if (audit.backLinkBlocked !== null) {
        assert(!audit.backLinkBlocked,
          `${path} back link is covered by the floating nav at ${width}px`);
      }
      // Only while the row is stacked; the two-column desktop layout is
      // deliberately tighter and reads fine because fields sit side by side.
      if (width <= 768) {
        assert(audit.unresetDateInputs.length === 0,
          `${path} date inputs keep their native appearance at ${width}px, which `
          + `lets iOS draw the value outside the field: `
          + JSON.stringify(audit.unresetDateInputs));
        assert(audit.crowdedFields.length === 0,
          `${path} stacked form fields do not read as separate groups at ${width}px: `
          + JSON.stringify(audit.crowdedFields));
      }
      assert(audit.collidedMetaRows.length === 0,
        `${path} Trip Details label runs into its value at ${width}px: `
        + JSON.stringify(audit.collidedMetaRows));
      assert(audit.collidedWhenValueIsLong.length === 0,
        `${path} Trip Details collides at ${width}px once a value grows longer `
        + `than today's content: ${JSON.stringify(audit.collidedWhenValueIsLong)}`);

      await page.close();
    }

    await context.close();
  }

  await browser.close();
  hosted?.server.close();
  console.log(`Responsive checks passed across ${pages.length} page templates at ${widths.join(' / ')}px.`);
})().catch(error => {
  console.error(error.message);
  process.exit(1);
});
