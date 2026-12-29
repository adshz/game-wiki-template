# Cookie consent: who is asked, and what the pop-up does

The consent pop-up exists only on a site that has something to ask about: an ad network (`PUBLIC_AD_PROVIDER`) or Google Analytics (`PUBLIC_GA_ID`). With neither set, nothing described here is rendered and the site ships no consent code.

Design approved by King David on 28 Dec 2026 ("Round 3": two-step pop-up, asked by region). First built on eldforge.app, poe2class.com and tapsimulatorreborn.app; this is the same behaviour for every wiki.

## Who is asked: `PUBLIC_CONSENT_MODE`

| Value | Who gets the pop-up |
| --- | --- |
| `region` (default, also when empty) | Visitors in the UK, the EEA (EU 27, Iceland, Liechtenstein, Norway) and Switzerland. Also any visitor whose country is unknown, and any browser that sends Global Privacy Control. Everyone else gets no pop-up: ads and analytics load straight away, as if accepted |
| `all` | Every visitor |
| `none` | Nobody. Ads and analytics load for everyone. UK and EU rules ask for consent before ad cookies, so this value carries that risk; it exists for the A/B test |

Where the pop-up is shown, nothing is requested from an ad network or from Google Analytics before the visitor answers.

A stored answer always wins: once a visitor has chosen, the mode and the country no longer matter for them.

## Where the country comes from

`worker/index.js` is a small Worker in front of the static assets (`main` in `wrangler.toml`). It adds one cookie to every HTML response: `aw-geo=<two-letter country>`, taken from Cloudflare's own `request.cf.country` (`XX` when Cloudflare has none). The page reads the cookie before anything else runs.

- No third-party geo service and no extra request.
- The page files are served unchanged, so they stay cacheable. The Worker runs for pages only; hashed assets, the search index, fonts and images bypass it (`run_worker_first` in `wrangler.toml`).
- No cookie means "unknown", and unknown means "ask". That is what happens in `astro preview`, on a host without the Worker, and on a visitor's very first request if cookies are blocked.
- **Testing a country:** open any page with `?aw-geo=DE` (or `US`, `GB`, …). The Worker sets that country's cookie for a day. To see the pop-up again, clear the site's data or use "Cookie settings".
- Sites deployed with `coordinator/deploy.sh` on their own domain use that script's own Worker, which sets the same cookie. A site on a `*.workers.dev` address deployed without a Worker has no cookie, so every visitor is asked.

## The pop-up

Design: "Round 4", King David, 29 Dec 2026. The layout follows the reference he supplied (a three-screen consent window); it replaces the two-step "Round 3" pop-up of 28 Dec.

Centre of the screen, page dimmed and scroll locked, shown at once on the first page view. Clicking outside and Escape do nothing. Focus moves into it and Tab stays inside. Fits a 360px screen. On every screen the text scrolls and the two buttons stay pinned at the bottom, both filled, same size and colour. Fade and scale in 180ms, off under `prefers-reduced-motion`. Light and dark follow the site theme.

**Screen 1 (welcome).** "Welcome to <site>", "<site> asks for your consent to use your personal data for the following purposes:", what is asked for, then "Learn more": it opens four questions, each of which opens its answer (how to change the choice, what happens without consent, legitimate interest, whether everything must be accepted). Below: a paragraph with a "List of partners" link (opens screen 3) and how to withdraw consent. Buttons: **Manage options** and **Consent**.

There is no "Do not consent" button on screen 1 (the reference has none). To refuse: **Manage options**, leave the switches off, **Confirm choices**. The second question under "Learn more" says so. Regulators in the UK and the EU expect refusing to be as easy as accepting on the first screen; this layout takes two clicks, and that is King David's call.

**Screen 2 (Manage your data).** One card per purpose, each with "View details" (opens a longer text) and its own switch, off by default:

| Purpose | Listed when | What the switch controls |
| --- | --- | --- |
| Advertising (Adsterra or Google AdSense) | an ad provider is on | whether anything is loaded from the ad network |
| Audience measurement | `PUBLIC_GA_ID` is set, or Umami is set (below) | Google Analytics loading; Umami page views |
| Essential | always | nothing: always on, switch disabled |

Then a "Vendor preferences" link. Buttons: **Accept all** and **Confirm choices**.

**Screen 3 (Confirm our vendors).** One card per company the build really uses: the ad network, Google Analytics and Umami if set, and Cloudflare (always active). Each has a line on what it does, its privacy policy, and a switch. A vendor's switch is the same choice as its purpose's switch: changing one changes the other. Same two buttons. The back arrow returns to the screen the visitor came from.

The list is short on purpose. The reference window lists some 200 companies because it belongs to an ad system that sells each ad space by auction to many buyers under the IAB's TCF rules, and must name every one. Our sites load one ad network; we do not know, and do not claim to control, the advertisers behind it, so the card says "with its advertising partners" and links its policy.

The pop-up names only what the build really uses. A purpose or vendor the site does not have is not listed.

| Visitor's action | Stored as | Result |
| --- | --- | --- |
| Consent, or Accept all | `accepted` | ads and analytics load |
| Confirm choices | `accepted`, `ads`, `stats` or `declined`, by the switches | only what is switched on loads |

The answer is kept in the browser (`localStorage`, key `aw-cookie-consent`). Once answered, the pop-up does not come back.

**Cookie settings.** A button at the bottom of every page reopens the pop-up for everyone, including visitors who were never asked. Switching off something that is already running reloads the page, so it stops at once.

## When advertising is refused: house banners

With Adsterra, a visitor who refuses advertising does not get empty ad spaces. The banner under the header, the in-content slots, the first sidebar slot and the end-of-article slots show the site's own banners: plain links built by the page, with no cookie and no request to another host. Rails and the extra sidebar units stay hidden.

The list is `src/config/house-ads.ts`. The default points at the site's own home page and "recent" page; replace it with links to your other wikis:

```ts
export const houseAds: HouseAd[] = [
  { title: 'Eldforge Wiki', text: 'Recipes, runes and codes', href: 'https://eldforge.app/' },
  { title: 'All codes', href: '/codes', image: '/images/codes-banner.webp' },
];
```

`href` is a path on the site or an `https://` link. `image` must be one of the site's own files and shows only in slots 250px tall or more. An empty list switches house banners off; the slots are then not shown after a refusal.

## Umami

Umami is our own cookieless page counter. Set both values and the template loads it:

```
PUBLIC_UMAMI_SRC=https://<your-umami-host>/script.js
PUBLIC_UMAMI_WEBSITE_ID=<website id>
```

- On a site **without** a consent pop-up (no ads, no Google Analytics), Umami counts page views by itself, as before.
- On a site **with** the pop-up, page views are the "Audience measurement" purpose: they are counted once that purpose is allowed (by "Consent", by its switch, or automatically for a visitor who is not asked). **A UK, EEA or Swiss visitor who has not answered, or who refuses, is not counted in page views.** That is what the approved design's switch means, and it will lower Umami page-view totals for those countries.
- If Umami is added to the pages some other way (for example by a deploy script), the template does not know about it: the pop-up does not list it and its page views are not gated. Use the two values above instead.

Events sent to Umami, for measuring the consent test. They are counters with no identifier, and they are sent whether or not page views are allowed; the Privacy page says so.

| Event | When | Data |
| --- | --- | --- |
| `consent-region` | every page view | `group`: `uk-eea-ch`, `rest` or `unknown`; `mode` |
| `consent-prompt-shown` | the pop-up opens by itself | |
| `consent-accept-all` | Consent, or Accept all | |
| `consent-manage-opened` | Manage options | |
| `consent-vendors-opened` | List of partners, or Vendor preferences | |
| `consent-confirm-choices` | Confirm choices | `ads`: `on` / `off`; `stats`: `on` / `off` |
| `ad-slot-drawn` | an ad unit showed a creative | `slot`, `format` |

## Privacy page

The Privacy page gets a "Your choices" section written from the build's own settings: who is asked in this mode, that visitors elsewhere get ads and analytics without a prompt, what each refusal switches off, what the `aw-geo` cookie holds, and that "Cookie settings" changes the choice at any time.

## Checking it

`pnpm check-ads` builds the three modes and drives headless Chrome with every outside request blocked: visitors from the US, Germany, the UK, Switzerland, an unknown country and a browser with Global Privacy Control against `region`; a US visitor against `all`; a German visitor against `none`; the pop-up's focus, Tab, Escape and 360px behaviour; the pinned button pairs, "Learn more", the vendor screen; each purpose switch; house banners and CLS after a refusal; Umami page views only after the purpose is allowed. `tests/consent.test.ts` covers the rules, the Worker and the house banner list.
