# Ads: switching a network on, off or over

The template shows ads from **one** network at a time, chosen by one env value. With nothing set there are no ads, no ad scripts and no consent pop-up.

| `PUBLIC_AD_PROVIDER`                                   | What you get                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `none` (or empty, with no AdSense client set)          | No ad markup at all                                                                                                   |
| `adsense` (or empty, with `PUBLIC_ADSENSE_CLIENT` set) | Google AdSense. **Use this wherever AdSense has approved the site.**                                                  |
| `adsterra`                                             | Adsterra banners in the layout below, plus Native Banner where its key is set. For sites AdSense does not serve yet   |

Env values are read at build time: set them in `.env` for a local build or as GitHub Actions repository Variables for CI (see `docs/deployment.md`), then rebuild and deploy. Never commit real keys.

## Rules both networks follow

- Legal pages and the 404 page never carry ads.
- Units inside an article (in-content, sidebar, end of article) appear only on articles with at least about 300 words, counted on the page as rendered (so a page built from tables and other components counts in full).
- Every slot has an "Advertisement" label and reserves its exact size, so the page does not move when an ad arrives.
- Where consent is asked, nothing is requested from an ad network before the visitor consents. By default it is asked in the UK, the EEA and Switzerland only; visitors elsewhere get ads without a prompt (`PUBLIC_CONSENT_MODE`, see `docs/consent.md`). Units below the first screen load only when the reader gets near them.
- A slot stays invisible, label included, until its unit has drawn something, and keeps its space. If no unit on a page drew anything, the slots are not shown and nothing is requested on the next pages of that tab for 10 minutes.
- A visitor who refuses advertising sees the site's own cookie-free banners in the main slots instead (Adsterra; `src/config/house-ads.ts`).
- A slot with an empty key is not rendered.

## Adsterra

### The layout

Every site built on the template gets this layout as soon as the keys are set. Nothing has to be placed by hand.

| Where | Unit | Pages | Screens |
| --- | --- | --- | --- |
| Between the nav header and the page body | 728x90 | every page except legal and 404: home, hub and list pages included | 768px and wider |
| Same place | 320x50 | same | narrower than 768px |
| Left and right of the content, fixed while scrolling | 160x600, twice | same | 1680px wide and 840px tall, or more (740px tall when the bottom sticky banner is off). Hidden below that, so a rail never covers content or the bottom banner |
| Fixed to the bottom of the screen, with a close button (closing hides it for the rest of the session). Slides in only once the unit has drawn. Off with `PUBLIC_AD_STICKY_BOTTOM=off` | 728x90 (768px and wider), 320x50 (narrower) | same | all |
| Home page, under the "popular" list in the sidebar column | 300x250 | home | all |
| Article, after the opening section | 300x250 | articles of 300+ words | all, phones included |
| Article, a second time further down | 300x250 | long articles only: at least one screen of content between the two | all |
| Article sidebar column, top, sticky together with the table of contents | 160x300 | articles of 300+ words | 1024px and wider |
| Article sidebar column, further down, each sticky while its part of the page scrolls by | 160x600, 160x300, 160x600 | same, as many as the article is long enough for (up to 3 more) | 1024px and wider |
| End of the article, before related articles | Native Banner | articles of 300+ words | all |
| Very end of the article, before comments | 468x60 | articles of 300+ words | 768px and wider |

A phone shows three or four units on an article (320x50, one or two 300x250, Native if set); a 1280px desktop shows up to nine; a very wide desktop adds the two rails. There is no cap on the number of units.

Things to know:

- **One key can appear more than once on a page.** Adsterra gives one unit per size per website, and the layout uses 160x600 up to four times (two rails, two in the sidebar) and 300x250 twice. Each unit runs in its own iframe and makes its own request, so they do not clash. Checked on eldforge.app on 28 Dec 2026: both rails, sharing one key, filled on the same page view.
- **The sidebar column is 224 to 256px wide**, under 300px, so it takes the 160-wide units. A site that widens the column to 300px or more passes the new width to `planArticleAds` (`sidebarWidth` in `ArticlePage.astro`) and the stack switches to 300x250.
- **The stack never makes a page longer.** A small script drops the sidebar units the article is too short for.
- **Rails assume the content column is 80rem wide** (`max-w-7xl`). A site with another width sets `--aw-content-w` on `:root` and changes the `1680px` breakpoint in `BaseLayout.astro` to content width + 400px.
- **Pages built from data components** (their headings come from the components, not from the MDX) get the same in-content units; they are placed by a small script while the page loads, before anything is painted.
- **Native Banner is a separate key.** Leave `PUBLIC_ADSTERRA_NATIVE` empty on sites for young audiences (Roblox wikis): the Native unit has served dating and casino creatives. Everything else in the layout is a standard banner.

### Setting it up

1. In the Adsterra dashboard add the site, then create one **Banner** unit in each size: 728x90, 320x50, 300x250, 160x600, 160x300, 468x60. Add a **Native Banner** only for an adult audience. Do not create Popunder, Smartlink / Direct Link, Interstitial or Social Bar units for a site on this template: there is no slot for them, and pop-under code on a site rules it out of AdSense.
2. Open "Get code" for each unit and copy **the whole script URL**: the `src="…"` of the `<script>` tag in the snippet.

   | Env value                 | Used for                                              |
   | ------------------------- | ----------------------------------------------------- |
   | `PUBLIC_ADSTERRA_728x90`  | banner under the header, desktop and tablets          |
   | `PUBLIC_ADSTERRA_320x50`  | banner under the header, phones                       |
   | `PUBLIC_ADSTERRA_300x250` | in-content units; home page sidebar                   |
   | `PUBLIC_ADSTERRA_160x600` | side rails; article sidebar stack                     |
   | `PUBLIC_ADSTERRA_160x300` | article sidebar stack (the unit next to the contents) |
   | `PUBLIC_ADSTERRA_468x60`  | very end of the article                               |
   | `PUBLIC_ADSTERRA_NATIVE`  | end of the article, before related articles           |

   Each key is independent: leave one empty and only its slots disappear. With only one of the two 160-wide keys set, the sidebar stack repeats that one.

   The snippets look like this (host and path are examples; yours will differ and may change over time):

   ```html
   <!-- Native Banner -->
   <script async data-cfasync="false" src="https://<host>/<path>/<key>"></script>
   <div id="container-<key>"></div>

   <!-- Banner -->
   <script>
     atOptions = { key: '<key>', format: 'iframe', height: 250, width: 300, params: {} };
   </script>
   <script data-cfasync="false" src="https://<host>/<path>/<key>"></script>
   ```

   So a value looks like `PUBLIC_ADSTERRA_300x250=https://<host>/<path>/<key>`. The template reads the ad host from that URL and the key from its last part, and rebuilds the snippet from the two. It contains no Adsterra host of its own, so when Adsterra moves to another host you only paste the new URL. A key on its own is not accepted: the slot is not rendered and the build prints a warning.

3. Set `PUBLIC_AD_PROVIDER=adsterra`, build, deploy.
4. Open the home page, a list page and a few articles on a phone and a desktop, click Consent if the pop-up shows, and scroll. If the Native Banner is cut off or leaves a gap, set `PUBLIC_ADSTERRA_NATIVE_HEIGHT` to its real height in px as `mobile,desktop` (default `420,260`).

While Adsterra is the provider, the consent pop-up and the Privacy page name Adsterra. `public/ads.txt`: add Adsterra lines only if the dashboard gives you some for the site.

### Privacy page

The template's own Privacy page (`LegalContent.astro`) writes its advertising text from the build's settings. A site that keeps **its own Privacy page file** (a ported wiki) does not get that text unless the page renders the shared component:

```astro
---
import AdPrivacy from '~/components/ads/AdPrivacy.astro';
---
<!-- the site's own sections … -->
<AdPrivacy />
```

`<AdPrivacy />` adds "Advertising and cookies" (names the network) and "Your choices" (who is asked, what a refusal switches off, the `aw-geo` cookie, "Cookie settings"). It renders nothing while ads and Google Analytics are off, so it can stay in the page for good. Remove any sentence that says the site has no ads or no cookies, or wrap it in a check of `adsEnabled(resolveAdConfig(import.meta.env))`.

**The build fails** when an ad provider is on and a Privacy page does not render the component, does not name the network, or still says "no ads", "cookies or ads", "(not active)" and the like (`src/lib/ad-privacy.ts`, run from `astro.config.ts` after every build; `tests/ad-privacy.test.ts`). The error lists each sentence to fix. This exists because a ported wiki went live with Adsterra on and a Privacy page that said "no cookies or ads".

Each unit runs in a sandboxed iframe that cannot redirect the tab unless the visitor clicks the ad. If a unit never fills and you suspect the sandbox, set `PUBLIC_ADSTERRA_SANDBOX=off` on a test build to compare, and report what you find before leaving it off.

## AdSense

Set `PUBLIC_ADSENSE_CLIENT` and the slot IDs (`PUBLIC_ADSENSE_SLOT_STICKY`, `PUBLIC_ADSENSE_SLOT_INCONTENT`, `PUBLIC_ADSENSE_SLOT_SIDEBAR`) as before. AdSense keeps to article pages of 300+ words: the in-content unit sits at the end of the article; the sticky unit is desktop only. The Adsterra layout above (home and list pages, rails, sidebar stack) does not apply to AdSense.

## Moving a site from Adsterra to AdSense

Change `PUBLIC_AD_PROVIDER` to `adsense` (with the AdSense values set) and rebuild. That is the whole job: the Adsterra keys can stay where they are, and the build contains no Adsterra slot, script, cookie-banner wording or Privacy text. Remove the site from the Adsterra dashboard afterwards.

## Checking it

```bash
pnpm check-ads
```

Builds the site three times with dummy keys (none, adsterra, adsense) into a temp folder and checks the HTML, then opens the Adsterra build in headless Chrome and checks that no ad host is requested before consent, that every unit of the layout sits where the table above says (banner between header and body, rails clear of the content, sidebar stack no longer than the article, in-content units a screen apart), and that layout shift is 0 on articles and on the home page. No real ad network is contacted. It needs Google Chrome or Chromium (set `CHROME_PATH` if it is not in a standard place).
