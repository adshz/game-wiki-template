# Ad provider switch: decisions the brief did not specify

The brief fixed the goals (provider switch, Adsterra slot, four keys, the placement mapping, the hard rules). This file lists every choice made while building it that the brief left open: what was chosen, what else was considered, and why. Anything marked **not verified** needs the pilot (real keys, real creatives) to confirm.

How to use the feature: `docs/ads.md`.

**The placement decisions of the first version (6, 9, 11 to 14) were replaced on 28 Dec 2026.** See "Layout of 28 Dec 2026" near the end.

## Provider switch

**1. With `PUBLIC_AD_PROVIDER` empty, a site that has `PUBLIC_ADSENSE_CLIENT` set runs AdSense; otherwise no ads.**

- Other options: empty always means `none` (the literal reading of "default none"); or fail the build when AdSense keys are set without a provider.
- Why: sites configured for AdSense before the switch existed would silently lose their ads on the next template update. An explicit value always wins, so `none` with every key set still gives no ads.

**2. An unknown provider name turns ads off and prints a build warning.**

- Other options: fail the build; fall back to AdSense.
- Why: a typo should never switch a network on by accident, and a failed build for a typo in an optional setting is harsh on template users.

**3. Switching Adsterra → AdSense is one value; the inactive provider's keys are ignored and may stay.**

- Other options: require clearing the other provider's keys.
- Why: AdSense has priority and the switch should be a one-env-change job. `pnpm check-ads` builds with both sets of keys present and fails if a single Adsterra string is left in any HTML, JS or CSS file under `adsense`, or any AdSense string under `adsterra`.

**4. Trackers register in separate script blocks.** Before, one inline script held the GA and AdSense loader code whenever either was on.

- Why: with one block, an Adsterra site would still ship the AdSense loader URL as dead code. "No leftovers" now holds in both directions.

**5. One module (`src/lib/ads.ts`) reads all ad env values and holds the page rules.**

- Other options: each component reads its own env values (as the AdSense components did).
- Why: one place to test, and the 3-unit cap and word minimum cannot drift between components.

## Which pages get ads

**6. Ads only on article pages. Not on home, list, tag, recent, FAQ, legal or 404 pages.**

- Other options: also the home page and list pages, with their own word count.
- Why: the brief excludes legal, 404 and thin pages; list and home pages are mostly links and cards (thin by the same test), and the first screen of the home page is the codes card. Article-only is the simplest rule that cannot break the first-screen rule.

**7. The same page rule now applies to AdSense** (it used to show its sticky banner on every page, legal pages included).

- Other options: leave AdSense behaviour untouched and gate only Adsterra.
- Why: the quality contract in the brief is the template's, not Adsterra's, and "legal pages have no slots" is tested for both. This is a behaviour change for existing AdSense sites, listed in the changelog.

**8. "About 300 words" = 300, counted on the page as rendered.** The article body is rendered a second time at build, to a string, and its visible text is counted (`src/lib/ad-words.ts`). The count from the MDX source plus summary and codes data is kept as a floor; the larger number wins.

- Other options: count the MDX source only (the first version); a per-page frontmatter switch; measuring the previous build's HTML.
- Why: the pilot showed the source-only count is wrong for real wikis. Pages built from data components (pet tables, egg odds, calculators) have 500 to 1,700 words on the page and under 300 in their source; on the first pilot site 5 of 7 content pages were treated as thin. Rendering the body again measures what the reader gets and needs no per-page setting.
- Cost: every article body renders twice when a provider is on. Skipped entirely when the provider is `none`. If a body cannot be rendered on its own, the source count is used.
- For Japanese, Chinese and Korean two characters count as one word, the same ratio the reading-time estimate uses.
- The demo's English codes page still gets no ads: its codes table comes from frontmatter, and source plus table is about 230 words.

## Placement

**9. Mid-article 300x250 goes before a middle H2 (never the first), and only in articles with at least two H2s.**

- Other options: directly under the first-screen cards; after the first paragraph; a fixed number of paragraphs in.
- Why: the opening section answers the query and should stay uninterrupted; a heading boundary never splits a paragraph, table or list.

**10. The mid-article slot is placed at build time** (a small rehype plugin leaves a marker before the chosen H2; the article page turns it into the slot, or into nothing).

- Other options: move the slot into place with JavaScript in the browser; split the rendered HTML by hand.
- Why: a slot that is in the HTML from the start reserves its space on first paint. Moving it in the browser risks a layout shift and does nothing without JavaScript.

**11. Sticky 728x90 is a bar fixed to the bottom of the window that appears after the first-screen cards have scrolled away.**

- Other options: keep the AdSense position (in the flow, stuck under the header); fixed under the header; show it from the start.
- Why: under the header it sits above the quick answer on the first screen, which the brief forbids. A fixed bar never moves page content; the bottom is the usual place for an anchor ad and leaves headings and the reading line clear. It has a close button, remembered in the browser. While it shows, the back-to-top button moves up and the page end gets padding so the footer is not covered.

**12. The 320x50 key is used for a mobile-only, non-sticky banner after the previous/next links.**

- Other options: leave the key unused (the brief's mapping gives it no position); a sticky mobile banner; put it under the first-screen cards.
- Why: the template already rules out a sticky strip on phones. Mobile had two units (mid-article, native), so this is the third, placed away from the other two and far from the first screen.

**13. Three units per screen size: desktop = mid-article, end-of-article, sticky; mobile = mid-article, end-of-article, 320x50.** The HTML holds up to four slots because the sticky is hidden on phones and the 320x50 on desktop; the loader also refuses to load more than three in any page view.

- Other options: count slots in the HTML and drop one for everybody.
- Why: a visitor only ever sees and loads three; dropping one would lose a unit on one screen size for no gain.

**14. The sidebar 300x250 is wired (`SidebarAd`) but does not show on article pages.**

- Other options: widen the article's right rail from 224–256px to 300px and put the unit under the table of contents.
- Why: the rail is too narrow for 300px, it is already full (contents list plus wiki navigation in a sticky column), and desktop already has its three units. The AdSense sidebar unit has the same status today. If the 728x90 performs badly in the pilot, swapping it for the sidebar is a small follow-up.

**15. AdSense keeps its in-content unit at the end of the article; only Adsterra uses the mid-article position.**

- Why: keeps AdSense sites looking as they do now. File names changed to match what they do: `EndOfArticleAd` (end of article, both networks) and `InContentAd` (mid-article).

## Slot look and reserved space

**16. Label: the word "Advertisement", 10px, uppercase, letter-spaced, muted colour, centred above the unit.** Same style the AdSense in-content label already had. The text comes from the locale files (`shared.adLabel`; Japanese: 広告).

- Other options: "Ad", "Sponsored"; a border or tinted background around the unit.
- Why: the brief names the word; a plain label without a frame is the convention and does not make the unit look like site content.

**17. Banners reserve their exact pixel size. Spacing: 32px above and below in-flow units; 40px above the mobile banner.**

- Why: exact size is what makes layout shift 0. The margins match the article's existing rhythm.

**18. Native Banner reserves 420px on phones and 260px on desktop, changeable per site with `PUBLIC_ADSTERRA_NATIVE_HEIGHT`. Not verified.**

- Other options: let the frame grow to fit the widget (causes layout shift); one height for all screens.
- Why: the widget's real height depends on the layout chosen in the dashboard (4x1, 2x2 and so on), which is not known yet. A fixed box keeps the page still; the pilot screenshots give the real numbers.

**19. Ad frames have a white background.**

- Other options: transparent (follows the dark theme).
- Why: native widgets are designed for a light page; dark text on the dark theme would be unreadable.

**20. On a 320px-wide phone the 320x50 banner is clipped by a few pixels each side.**

- Why: the content column there is 288px. Phones 360px and wider show it in full. Scaling the frame down was not worth the complexity.

## Loading, consent and safety

**21. Each unit runs in its own iframe built by the page (`srcdoc`), holding Adsterra's own snippet and nothing else.**

- Other options: paste Adsterra's snippet into the page as given.
- Why: the banner snippet uses one global variable (`atOptions`), so two banners on a page clash; a frame per unit also gives a fixed size, true lazy loading, and keeps ad scripts out of the page itself.

**22. The frame is sandboxed: clicks can open a tab or navigate, but an ad cannot navigate the tab by itself. Not verified that Adsterra fills normally inside it.** `PUBLIC_ADSTERRA_SANDBOX=off` removes the sandbox for diagnosis.

- Other options: no sandbox; a stricter sandbox with a separate origin.
- Why: the pilot gate says no redirect without a click, and many visitors are children. A stricter sandbox would deny the ad script storage and likely stop it filling. If the pilot shows no fill with the sandbox on, compare with it off before deciding.

**23. Lazy-load distance: a unit starts loading when its box is within 200px of the screen.**

- Other options: 0px (visible first), 400–600px (earlier).
- Why: enough for the creative to arrive as the reader reaches it without loading units the reader never scrolls to. Easy to tune after the pilot.

**24. Before consent the slots are not shown at all (no label, no empty box); a visitor who declines never sees them. A returning visitor who accepted gets the reserved boxes from the first paint.**

- Other options: always show the reserved boxes (empty for anyone who has not accepted); add the boxes only when an ad arrives (layout shift).
- Why: the brief says never show an empty ad box and also demands no layout shift. The only moment boxes appear on an open page is the click on Accept, which browsers do not count as an unexpected shift.

**25. A unit that draws nothing within 5 seconds turns invisible, label included, and keeps its space; the sticky bar is removed instead. It comes back if the unit draws later.**

- Other options: collapse the slot (moves the page); leave the empty labelled box; shorter or longer wait.
- Why: no empty box and no shift. Limit: this catches a blocked or failed script. If Adsterra returns its own frame and leaves it blank, the page cannot see inside it, so a blank box is still possible. Watch for it in the pilot.

**26. Consent applies to every visitor, not only UK and EEA.**

- Why: it is the existing banner, the same gate Google Analytics uses, and a static site cannot tell where a visitor is.

**27. Cookie banner wording with Adsterra on: "We use cookies for analytics and for ads served by Adsterra to keep this site free."** Japanese version included. Privacy page: the advertising item becomes "Advertising partner: Adsterra", says ads load only after accepting, what Adsterra may process, and links to Adsterra's privacy policy. With any other provider both texts are exactly as before.

- Other options: list both networks always; a separate Adsterra section.
- Why: name only the network actually in use, so removing Adsterra removes its name.

## Keys

**28. Every key value is the whole script URL from the unit's snippet. The key is its last path segment and the ad host is whatever the URL says; the template contains no Adsterra host.**

- Other options: bare keys plus a built-in host (the first version of this PR, which assumed `www.highperformanceformat.com/<key>/invoke.js`); a separate env value for the host.
- Why: the pilot showed the real snippets use a different host and path (no `invoke.js`), and the host can change. One value per unit, copied whole, cannot get out of step. A bare key renders nothing and prints a build warning. The older `…/<key>/invoke.js` shape is still accepted, in case another account or site is served that way.
- Verified against the pilot's real values: all 12 parse. **Still not verified:** that a real unit fills (no real ad has been loaded yet).

**29. Values are checked strictly: https, a plain host and path, key last, no query, fragment, port or credentials. Anything else is ignored with a warning. The loader checks the same shape again and that the key matches the URL.**

- Why: the values end up inside generated markup, so nothing free-form is allowed through.

**30. `public/ads.txt` gets a comment only.** Adsterra lines go in when a dashboard supplies them.

## Tests

**31. Two layers.** `tests/ads.test.ts` (Vitest) covers the rules: provider switch, key parsing, word minimum, which units a page gets, the in-content markers, and a scan that fails if a forbidden format name appears in the ad code. `pnpm check-ads` builds the site as `none`, `adsterra` and `adsense` with dummy keys and reads the real HTML, then drives headless Chrome.

- Other options: unit tests with a simulated DOM only.
- Why: "no request to Adsterra before consent" is a claim about the network, so it is tested where requests actually happen. The browser check blocks and records every request that leaves localhost: no ad network is contacted, and the test does not depend on one.

**32. New dev dependency: `puppeteer-core`** (drives an installed Chrome; downloads nothing). CI runs `pnpm check-ads`; without Chrome it fails in CI and is skipped with a warning locally.

**33. The layout-shift check ignores one shift inside the site header.** The header's right-hand group can repaint once in the first 50ms of loading. It happens with ads off too (about 0.001 on desktop, 0.007 on mobile in Lighthouse), so it is an existing template issue, not an ad effect; left alone here and worth its own fix.

**34. The "thin article" case is tested with the demo's English codes page** rather than a new fixture article, so no demo content was added for a test.

## Names

**35.** `PUBLIC_AD_PROVIDER` and the `PUBLIC_ADSTERRA_*` keys as the briefs gave them (`NATIVE`, `300x250`, `728x90`, `320x50`, and since 28 Dec `160x600`, `160x300`, `468x60`), plus two optional ones: `PUBLIC_ADSTERRA_NATIVE_HEIGHT` and `PUBLIC_ADSTERRA_SANDBOX`. Page classes and attributes use the template's `aw-` prefix (`aw-ad`, `data-aw-ad`). Slot names in the HTML: `top-banner`, `top-banner-mobile`, `rail-left`, `rail-right`, `in-content`, `in-content-2`, `sidebar`, `sidebar-2` to `sidebar-4`, `end-of-article`, `article-end`, `home-sidebar`.

## Layout of 28 Dec 2026 (King David's order)

King David looked at eldforge.app, found ads on one inner page only, and ordered: ads on the home page too, sidebars filled with ads, an ad between the nav header and the body. This section records what was built for that. It **replaces decisions 6, 9, 11, 12, 13 and 14** above (article-only ads, the middle-heading position, the bottom sticky bar, the end-of-page phone banner, the 3-unit cap, the unused sidebar unit); they stay as the record of the first version. The layout was first applied by hand on eldforge.app, poe2class.com and tapsimulatorreborn.app and then built here from what shipped there. The table of units is in `docs/ads.md`.

**36. Home, hub and list pages carry ads; only legal pages and the 404 page are ad-free.** `LocaleLayout` renders the page-level units on every page unless it is passed `noAds`, which `LegalPage` does. The 404 page does not use `LocaleLayout`.

- Why a prop on the layout and not a list of paths: a ported site's legal pages already use `LegalPage`, so nothing has to be kept in step.

**37. The 300-word minimum now applies only to the units inside an article** (in-content, sidebar stack, end of article). A thin article still carries the banner under the header and the rails, like any list page.

- Other options: drop the minimum completely.
- Why: a 300x250 in the middle of a 200-word page would be most of the page. The order was to fill the header gap and the sidebars, which the page-level units do on every page.

**38. Top banner: 728x90 from 768px, 320x50 below, in the page flow between header and body, on phones too.** It replaces the bottom sticky bar and the end-of-page phone banner, and with them the old rule that no ad sits above the quick answer.

- Why in the flow and not fixed: it reserves its height (banner + label + padding, 126px on desktop, 86px on phones), so a returning visitor gets the space from first paint; it scrolls away with the page instead of covering a phone screen for the whole visit.
- No close button: it is not fixed, so there is nothing to dismiss.

**39. One key may sit in several slots of a page.** The order asked to check this, and to vary sizes if a key cannot repeat.

- What was checked: each unit runs in its own iframe document, so the `atOptions` global of one banner cannot overwrite another's, and each frame makes its own request, as a second page view would. On eldforge.app (28 Dec 2026, one page view, desktop 1760px wide) the two rails share one 160x600 key and both drew a creative. Adsterra's help pages say nothing for or against.
- **Not verified:** that Adsterra counts and pays both impressions, and that three or four frames of one key on a page all fill over time. Compare impressions per size with page views in the Adsterra statistics after a week.
- Sizes are still varied where there is a choice: the sidebar stack alternates 160x300 and 160x600.

**40. Side rails: 160x600, fixed, only from 1680px wide and 740px tall.** 1680px = the 80rem content column + 2 x (160px unit + 24px gap + 16px margin). Below that the rails are `display: none`; they are never scaled or overlaid.

- Other options: show from 1536px with a narrower gap; sticky inside the page flow.
- Why: the order was "never cover content". The height condition is there because a 600px unit under the header needs 716px. As shipped on the three sites, plus the height condition.

**41. Sidebar stack: the first unit (160x300) sits above the table of contents inside the same sticky block; up to three more (160x600, 160x300, 160x600) follow, each in a track of its own where it sticks while that part of the page scrolls by.** A script run while the page is parsed drops the tracks the article is too short for.

- Other options: one unit above the contents and nothing more (what the three sites had first); a fixed number of units by word count; make the column 300px wide for 300x250 units.
- Why tracks: "the first one sticky, then more below as far as the page is long". A sticky unit that kept following the reader would cover the units below it; a track gives every unit its own stretch of the page.
- Why a script and not a word count: page height depends on tables and images, not on words. The script compares real heights, so the stack can never add blank space under an article.
- Why not a wider column: the article column would lose 44 to 76px on every page for all visitors. The policy still supports it: pass a column width of 300 or more and the stack uses 300x250.
- Cost: once ads are on, the table of contents stays sticky for the first track only (two shares of the column to one for each ad track), not for the whole article. Without ads, or with no 160-wide key, the column is exactly what it was.

**42. First in-content unit goes before the second H2 (right after the opening section), not before a middle H2.**

- Why: the order says "after the first section". It is still never above the first section.

**43. Second in-content unit: only when 500 or more words of body text lie between the two, and 120 or more follow.** Decided at build time from the article's text.

- Why 500: about 1,400px of plain prose at the article's type size on a desktop, more on a phone and more again for tables and lists. That is over one screen on anything up to a 1440px-tall window. `pnpm check-ads` measures the real distance at 1280x900 and 390x844 and fails under one screen.

**44. Pages built from data components get their in-content units from a script.** Their headings are inside components, so the build-time markers find nothing. Two slots are rendered after the body and an inline script moves them while the page is being parsed: the first before the second heading, the second before the next heading at least one screen further down (measured in pixels, so exact on every device), or removes it.

- Other options: render the article to a string at build time and insert the slots there.
- Why: inserting into a rendered string would bypass Astro's handling of the scripts and styles of the components inside the article. The script runs before first paint, the slots have their size reserved, and the browser check measures CLS 0 on such a page. This is what shipped on the three sites, extended to the second unit.

**45. 468x60 at the very end of the article (768px and wider); a 300x250 under the home page's "popular" column.** The 468x60 placement is the one shipped on the three sites. The home column is a third of the page (300px or more), so by the order's own rule it takes the 300x250.

**46. No fixed cap; the loader stops at 12 frames per page view.** The full layout on a long article on a very wide screen is 11 (1 top banner, 2 rails, 4 sidebar, 2 in-content, Native, 468x60). The limit is a safety net against a markup mistake, not a policy.

**47. AdSense is unchanged.** It keeps its two article units. The order was about the Adsterra layout, and AdSense has its own placement rules to respect before a site applies.

## Consent by region and the two-step pop-up (28 Dec 2026)

King David approved "Round 3": the pop-up is asked only where the law needs it, and it is a two-step dialog with a switch per purpose. This **replaces decisions 24, 26 and 27** (ask every visitor, one banner with Accept and Decline, its wording) and changes 25. Built from the version adsterra-builder shipped on the three domain sites (mode switch, `aw-geo` cookie, centre pop-up, Umami events, invisible-until-drawn slots), restyled to Round 3. How it works: `docs/consent.md`.

**48. `PUBLIC_CONSENT_MODE` = `region` (default) | `all` | `none`.** An unknown value means `region` with a build warning.

- Why `region` as the default and not `all`: the order was to get ads in front of visitors who do not legally need the question.
- Country unknown means ask, and so does a browser that sends Global Privacy Control, as on the three sites.

**49. The country reaches the page as a cookie, `aw-geo`, set by a Worker in front of the assets (`worker/index.js`).**

- Other options: inline the country into the HTML (the Worker would have to rewrite every page, and a cached page would carry the wrong country); a small same-origin endpoint (an extra request before the first paint).
- Why: one header on a response that is otherwise unchanged. Same cookie name, lifetime and `?aw-geo=` test override as the Worker the three sites already use, so nothing differs between a site deployed by the coordinator script and one deployed with the template's own `wrangler.toml`.
- The Worker runs for pages only (`run_worker_first` excludes `/_astro`, `/pagefind`, `/fonts`, `/images`), so static files do not count as Worker requests.
- Cost: page requests now count against the Workers request allowance (100,000 a day on the free plan).

**50. Two purposes, each with a real switch: advertising and audience measurement.** The stored value stays one word: `accepted`, `declined` (both as before), `ads`, `stats`.

- Why keep the old two words: a visitor who answered the first pop-up on the three sites keeps their answer.
- A purpose the site does not have is not listed. The pop-up names the ad network that is on, Umami and Google Analytics only when they are set, and Cloudflare under "Essential". Nothing else is named and no partner count is shown.

**51. Umami page views are gated by the audience-measurement switch; the consent counters are not.**

- The approved design lists "Audience measurement (Umami)" with a switch that is off by default. A switch that did nothing would be untrue, so on a site with the pop-up Umami's automatic page view is off and the page view is sent only once the purpose is allowed.
- The order also asks for Umami events for "prompt shown" and each answer, which could never be measured for visitors who refuse if everything were gated. So those events, which carry no identifier, are sent either way, and the Privacy page says so.
- **Consequence to know about:** page views from UK, EEA and Swiss visitors who do not answer or who refuse are no longer in Umami. If King David prefers full page counts, the alternative is to describe Umami under "Always on" and drop its switch; that is a wording change in the pop-up and one line in `BaseLayout.astro`.
- Umami is gated only when the template loads it (`PUBLIC_UMAMI_SRC`, `PUBLIC_UMAMI_WEBSITE_ID`). A script added after the build by a deploy tool is invisible to the template.

**52. Refused advertising shows house banners, in the main slots only.** A JSON list in the page, turned into plain links by the loader; `src/config/house-ads.ts` per site.

- Why not in the rails and the extra sidebar tracks: eleven copies of two links on one page would look broken. The banner under the header, the in-content slots, the first sidebar slot and the end-of-article slots are filled.
- Default list: the site's own home and "recent" pages, because the template cannot know a site's sister wikis. An empty list switches house banners off.
- Only for Adsterra slots. AdSense units are left alone.

**53. Both buttons on screen 1 are filled and the same size ("Do not consent", "Consent").** As in the approved prototype: refusing is as easy as accepting.

**54. Escape and a click outside do nothing; the page behind is scroll-locked.** The order. "Cookie settings" at the bottom of every page reopens the pop-up for everyone, and taking away something that is already running reloads the page so it stops at once.

**55. A slot is invisible from the moment its frame is created until the unit draws** (it used to be visible for 5 seconds first), and a page view on which nothing drew pauses the slots for 10 minutes in that tab. Ported from the three sites. This changes decision 25.

## Left out on purpose

- No Popunder, Smartlink / Direct Link, Interstitial, Social Bar or anti-adblock code, and no setting that could add one.
- No ad refresh, no unit fixed to a phone screen.
- No change to the "not directed at children under 13" line on the Privacy page. With Roblox audiences that line deserves a separate look before ads go live.

## Bottom sticky banner (28 Dec 2026)

King David liked the bottom sticky ad on taskbarhero.wiki and asked for one on our sites. That site gets it from a managed network (Venatus), whose script injects it; with Adsterra we build the bar ourselves from a standard banner unit.

**56. A standard banner in a fixed bar, not Adsterra's Social Bar.** Social Bar stays banned (decision on formats above). The bar holds the same 728x90 / 320x50 units as the top banner, each in its own sandboxed frame, so no new key is needed. Not checked: Adsterra's own rules on putting a banner in a fixed position (nothing found in their public pages; ask the account manager).

**57. On by default with Adsterra, one env value to switch it off** (`PUBLIC_AD_STICKY_BOTTOM=off`). The order was "for our sites", so new and ported sites get it without work. Same pages as the top banner: never legal pages or the 404 page.

**58. The bar slides in only after its unit has drawn.** The loader keeps a slot invisible until the creative shows (decision 55); the bar's own script watches for that. A unit that does not fill never leaves an empty bar over the page. The detection lives in the component, not in `ad-loader.ts`: growing the loader past Vite's 4 KB inline limit makes it a separate file, which then exists in `none` and `adsense` builds too.

**59. Close hides it for the browser session** (`sessionStorage`), and no unit is requested for it on later pages of that session. It comes back on the next visit. Alternative: remember forever (loses the placement for regular readers) or per page (the visitor has to close it on every page).

**60. Only with ads on.** Not before consent, and not for a visitor who refused: house banners stay inside the page, never in a fixed bar.

**61. Nothing moves.** The bar is `position: fixed`; a spacer of the same height after the footer keeps the end of the page reachable; `--aw-sticky-lift` raises the back-to-top button. Height: 79px on phones, 119px from 768px (label 20px + banner + 8px padding + 1px border), plus the phone's bottom safe area.

**62. Side rails need 840px of height while the sticky is on** (was 740px): 96px offset + 620px rail + 119px bar, so a rail never reaches the bar. With the sticky off the limit is 740px as before.

**63. `check-ads` no longer counts one shift that is not an ad effect:** on a wide screen the article is centred until the parser reaches the table-of-contents column after it, then moves sideways. It happens with ads off too and made the "component page, CLS 0" check fail at random (CI on 28 Dec). Only a purely sideways move of the article element alone is skipped. The shift itself is still there for readers on slow parses; fixing it means changing the article page's layout, which is a separate change.

## Consent pop-up, Round 4 (29 Dec 2026)

**64. Screen 1 has "Manage options" and "Consent" only, as in King David's reference.** This replaces decision 53 ("Do not consent" next to "Consent"). Refusing is now two clicks: "Manage options", then "Confirm choices" with the switches off. Alternative kept in mind: a third "Do not consent" button, which UK and EU regulators prefer; not in the reference, so not built.

**65. The vendor screen lists only companies the build really loads** (the ad network, Google Analytics, Umami, Cloudflare), not the 200-company list of the reference. That list belongs to an auction-based ad system under the IAB's TCF rules; switches for companies we never contact would do nothing and would mislead.

**66. A vendor's switch and its purpose's switch are one choice.** The stored value stays `accepted` / `ads` / `stats` / `declined`, so nothing else in the template changes.

**67. The "legitimate interest" question stays in "Learn more", answered truthfully:** this site does not use it; everything that needs consent is off until switched on.

**68. Colours come from the site theme,** not the reference's blue: both buttons of a pair use the same primary button colour.

