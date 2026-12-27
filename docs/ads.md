# Ads: switching a network on, off or over

The template shows ads from **one** network at a time, chosen by one env value. With nothing set there are no ads, no ad scripts and no cookie banner for ads.

| `PUBLIC_AD_PROVIDER`                                   | What you get                                                                                                          |
| ------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------- |
| `none` (or empty, with no AdSense client set)          | No ad markup at all                                                                                                   |
| `adsense` (or empty, with `PUBLIC_ADSENSE_CLIENT` set) | Google AdSense. **Use this wherever AdSense has approved the site.**                                                  |
| `adsterra`                                             | Adsterra Native Banner and Banner. The fallback for sites AdSense cannot serve, for example a `*.workers.dev` address |

Env values are read at build time: set them in `.env` for a local build or as GitHub Actions repository Variables for CI (see `docs/deployment.md`), then rebuild and deploy. Never commit real keys.

## Rules both networks follow

- Ads appear only on article pages with at least about 300 words, counted on the page as rendered (so a page built from tables and other components counts in full). Never on the home page, list pages, tag pages, legal pages or the 404 page.
- At most 3 ad units on a screen.
- Every slot has an "Advertisement" label and reserves its exact size, so the page does not move when an ad arrives.
- No ad sits above the quick answer, codes card or boss card on the first screen.
- Nothing is requested from an ad network until the visitor accepts the cookie banner.
- A slot with an empty key is not rendered.

## Adsterra

1. In the Adsterra dashboard add the site, then create the units you want: **Native Banner** and **Banner** in 300x250, 728x90, 320x50. Do not create Popunder, Smartlink / Direct Link, Interstitial or Social Bar units for a site on this template: there is no slot for them, and pop-under code on a site rules it out of AdSense.
2. Open "Get code" for each unit and copy **the whole script URL**: the `src="…"` of the `<script>` tag in the snippet.

   | Env value                 | Shows as                                                                                                                              |
   | ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
   | `PUBLIC_ADSTERRA_300x250` | mid-article, before a middle heading                                                                                                  |
   | `PUBLIC_ADSTERRA_NATIVE`  | end of the article, before related articles                                                                                           |
   | `PUBLIC_ADSTERRA_728x90`  | bar fixed to the bottom of the window, desktop only, appears after the reader scrolls past the first-screen cards, has a close button |
   | `PUBLIC_ADSTERRA_320x50`  | near the end of the page, mobile only, not sticky                                                                                     |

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
4. Look at a few articles on a phone and a desktop after accepting the cookie banner. If the Native Banner is cut off or leaves a gap, set `PUBLIC_ADSTERRA_NATIVE_HEIGHT` to its real height in px as `mobile,desktop` (default `420,260`).

While Adsterra is the provider, the cookie banner and the Privacy page name Adsterra. `public/ads.txt`: add Adsterra lines only if the dashboard gives you some for the site.

Each unit runs in a sandboxed iframe that cannot redirect the tab unless the visitor clicks the ad. If a unit never fills and you suspect the sandbox, set `PUBLIC_ADSTERRA_SANDBOX=off` on a test build to compare, and report what you find before leaving it off.

## AdSense

Set `PUBLIC_ADSENSE_CLIENT` and the slot IDs (`PUBLIC_ADSENSE_SLOT_STICKY`, `PUBLIC_ADSENSE_SLOT_INCONTENT`, `PUBLIC_ADSENSE_SLOT_SIDEBAR`) as before. The in-content unit sits at the end of the article; the sticky unit is desktop only.

## Moving a site from Adsterra to AdSense

Change `PUBLIC_AD_PROVIDER` to `adsense` (with the AdSense values set) and rebuild. That is the whole job: the Adsterra keys can stay where they are, and the build contains no Adsterra slot, script, cookie-banner wording or Privacy text. Remove the site from the Adsterra dashboard afterwards.

## Checking it

```bash
pnpm check-ads
```

Builds the site three times with dummy keys (none, adsterra, adsense) into a temp folder and checks the HTML, then opens the Adsterra build in headless Chrome and checks that no ad host is requested before consent, that at most 3 units load, and that layout shift is 0. No real ad network is contacted. It needs Google Chrome or Chromium (set `CHROME_PATH` if it is not in a standard place).
