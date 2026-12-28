# Porting a live wiki onto this template

For sites that already run (hand-written `.astro` pages) and must keep their URLs, rankings and content. Approved by King David on 27 Dec 2026 for all our game wikis.

## What the template adds for a port

- **`permalink` frontmatter** (`src/lib/permalinks.ts`): an article keeps its live URL, e.g. `permalink: '/codes'`, instead of `/codes/all-codes`. Links, canonicals, breadcrumbs, JSON-LD, the sitemap, RSS, llms.txt and the sidebar all use it. The page is built only at that path. A permalink on `/<category>` replaces that category's list page. Keep the value on one line.
- **`home.codesCard`** (`src/components/home/CodesCard.astro`): the newest few active codes plus a link to the codes page. Codes stay prominent without making the root page a codes page. Its data is the codes article's own `codes` frontmatter, so there's no second list.
- **The ad layout** (`docs/ads.md`): banner under the header on every page, side rails, sidebar stack, in-content and end-of-article units. It is part of the layouts, so a port gets it by copying the template; do not carry over the old site's ad components or place units by hand.
- **`pnpm check-permalinks`**: catches malformed, duplicate or colliding permalinks.
- **`pnpm check-url-parity <old-sitemap.xml>`**: fails if any URL of the live site is missing from `dist/` and has no 301 in `public/_redirects`.

## Steps (one site)

1. **Before touching anything:** `curl -s https://<slug>.davidshenghongzhong.workers.dev/sitemap.xml > old-sitemap.xml`. Also save each live page's `<title>`, meta description and H1 (a small script over the sitemap is fine).
2. **Competitors:** start from `seo/knowledge/` and the site's KEYWORDS.md and SEO-FEEDBACK.md. Spend at most 1 gefei SERP call, and only if the main keyword has no saved board. Write `COMPETITORS.md`.
3. **Design:** run `/extract-taste` on the 2–3 best competitor pages (taste and structure only, never their text or images). Then `/create-design-md` for the site's own `DESIGN.md`. Set the theme colours and type from it.
4. **Copy the template** into the site folder, keeping the site's `.git`, `wrangler.jsonc` (same Worker name), Umami setup, legal text and assets. Run `pnpm apply-template` for the site config.
5. **Port the content.** Each old page becomes an MDX entry in `src/content/wiki/en/<category>/<slug>.mdx`, with:
   - `title`, `description` and the H1 exactly as live (the H1 is the first `#` heading or the title, as the layout renders it);
   - `permalink` equal to the old path;
   - `date` / `lastModified` from the page's "Checked" or "Updated" stamp;
   - for codes: the `codes` array (code, reward, status, expiryDate, source). The page body keeps the official-source line, "Checked <date>", the numbered "How to redeem" steps, then unconfirmed codes, other free sources and the FAQ (the Eldforge format).
   
   Custom tools (calculators, solvers, timers) become components in `src/components/` and are used inside their MDX page.
6. **Home:**
   - `home.meta.title` and the hero H1 are "<Game> Wiki" (keep the live root title if it already says that);
   - `start` is "your first hour";
   - `explore` is the look-it-up hub;
   - `codesCard` points at the codes entry;
   - the FAQ moves to `/faq` unless the live root FAQ ranks, in which case keep it.
7. **Navigation:** set the top nav by reference type (Codes first for codes games). Make the QuickStart card `href`s permalinks, because `check-links` flags hand-typed old paths.
8. **Ads:** put the site's Adsterra script URLs in its gitignored `.env` (`PUBLIC_AD_PROVIDER=adsterra`, one key per size: 728x90, 320x50, 300x250, 160x600, 160x300, 468x60; `PUBLIC_ADSTERRA_NATIVE` only for an adult audience, empty on Roblox and other young-audience wikis). Legal pages must use `LegalPage` (or pass `noAds` to `LocaleLayout`) so they stay ad-free. **If the site keeps its own Privacy page file, add `<AdPrivacy />` to it and take out any "no ads" / "no cookies" wording before the keys go in** (`docs/ads.md`, "Privacy page"); the build fails until the page matches the ads. Consent (`docs/consent.md`): leave `PUBLIC_CONSENT_MODE` empty for the default (ask only in the UK, EEA and Switzerland); put the site's sister wikis in `src/config/house-ads.ts`; set `PUBLIC_UMAMI_SRC` and `PUBLIC_UMAMI_WEBSITE_ID` so the template loads Umami itself (the deploy script then skips its own injection) and the pop-up can list it. If the site changed the content width or the article sidebar width, follow "Things to know" in `docs/ads.md`.
9. **Checks:**
   - `pnpm build`, `pnpm check-permalinks`, `pnpm check-url-parity old-sitemap.xml`, `pnpm check-links`, `pnpm check-content`, `pnpm test`, `pnpm check-ads`;
   - titles and H1s match step 1;
   - Lighthouse and CLS at 390 px.
10. **Refine:** run `/refine-taste` on the built pages at 390 and 1280 px.
11. **Deploy:** copy `dist/` to the folder `coordinator/deploy.sh` ships (`preview/`), run `coordinator/deploy.sh <slug>` (same Worker), then re-run `check-url-parity` against the live URL list. Report "template live on <slug> <version>".

## Lessons from the ports (27 Dec 2026)

- **Stale build values:** `pnpm build` runs `astro build --force`, which clears Astro's content-layer cache. Without it, an MDX file that hasn't changed keeps the values filled in at its last build (for example a "Last verified" date or a code count read from `src/data`), even after a daily data refresh. If a site has its own build script, make sure it calls `pnpm build` or passes `--force`.
- **Fonts:** preload only font files that exist in this site's own `public/fonts/`. Never copy another site's `<head>`: Eldforge's preload lines pointed other ports at missing files (404), and the header wrapped in the fallback font. Use `font-display: optional` on each `@font-face`, so a late font never swaps in and shifts the layout on a cold load. The template judge checks that every same-site file the home page loads returns 200.
- **Sitemap home URL:** the sitemap writes the home page as the bare origin while the canonical is `/`. Search engines treat them as one URL, so no fix is needed.
