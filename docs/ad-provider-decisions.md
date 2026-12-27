# Ad provider switch: decisions the brief did not specify

The brief fixed the goals (provider switch, Adsterra slot, four keys, the placement mapping, the hard rules). This file lists every choice made while building it that the brief left open: what was chosen, what else was considered, and why. Anything marked **not verified** needs the pilot (real keys, real creatives) to confirm.

How to use the feature: `docs/ads.md`.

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

**31. Two layers.** `tests/ads.test.ts` (Vitest) covers the rules: provider switch, key parsing, word minimum, 3-unit cap, the mid-article marker, and a scan that fails if a forbidden format name appears in the ad code. `pnpm check-ads` builds the site as `none`, `adsterra` and `adsense` with dummy keys and reads the real HTML, then drives headless Chrome.

- Other options: unit tests with a simulated DOM only.
- Why: "no request to Adsterra before consent" is a claim about the network, so it is tested where requests actually happen. The browser check blocks and records every request that leaves localhost: no ad network is contacted, and the test does not depend on one.

**32. New dev dependency: `puppeteer-core`** (drives an installed Chrome; downloads nothing). CI runs `pnpm check-ads`; without Chrome it fails in CI and is skipped with a warning locally.

**33. The layout-shift check ignores one shift inside the site header.** The header's right-hand group can repaint once in the first 50ms of loading. It happens with ads off too (about 0.001 on desktop, 0.007 on mobile in Lighthouse), so it is an existing template issue, not an ad effect; left alone here and worth its own fix.

**34. The "thin article" case is tested with the demo's English codes page** rather than a new fixture article, so no demo content was added for a test.

## Names

**35.** `PUBLIC_AD_PROVIDER` and the four `PUBLIC_ADSTERRA_*` keys as the brief gave them, plus two optional ones: `PUBLIC_ADSTERRA_NATIVE_HEIGHT` and `PUBLIC_ADSTERRA_SANDBOX`. Page classes and attributes use the template's `aw-` prefix (`aw-ad`, `data-aw-ad`). Slot names in the HTML: `in-content`, `end-of-article`, `sticky`, `mobile-banner`, `sidebar`.

## Left out on purpose

- No Popunder, Smartlink / Direct Link, Interstitial, Social Bar or anti-adblock code, and no setting that could add one.
- No ad refresh, no second ad on scroll, no sticky ad on phones.
- No change to the "not directed at children under 13" line on the Privacy page. With Roblox audiences that line deserves a separate look before ads go live.
