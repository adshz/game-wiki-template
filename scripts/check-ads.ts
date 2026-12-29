/**
 * check-ads.ts
 *
 * End-to-end check of the ad provider switch (PUBLIC_AD_PROVIDER) against
 * REAL build output and a REAL browser. Uses dummy keys only — no ad network
 * is ever contacted: the browser part blocks (and records) every request
 * that leaves localhost.
 *
 * Part 1 — builds the site three times into a temp folder and reads the HTML:
 *   none      (every key set, provider none) → no ad markup, no consent banner
 *   adsterra  → the banner under the header and the side rails on every page
 *               (home and lists included) except legal pages and the 404 page;
 *               on articles of 300+ words also in-content units, the sidebar
 *               stack and the end-of-article units, each with label + reserved
 *               size; Privacy page and cookie banner name Adsterra
 *   both ad providers → a page built from components (short MDX source,
 *               300+ rendered words) still gets its slots
 *   adsense   (Adsterra keys still set) → AdSense units; zero Adsterra
 *               leftovers in any HTML or JS file (switching is one env change)
 *
 * Part 2 — opens the adsterra build in headless Chrome:
 *   no consent / declined → no request to any ad host (or any other outside
 *                           host except video thumbnails), no visible slot
 *   accepted              → only units near the viewport load (lazy), each in
 *                           a sandboxed iframe exactly the reserved size
 *   layout                → banner sits between header and body; rails show
 *                           only on a wide screen and never over the content;
 *                           the sidebar stack never makes a page longer; two
 *                           in-content units are at least a screen apart
 *   returning visitor     → layout shift (CLS) is 0 on desktop and mobile, on
 *                           an article and on the home page; a unit that does
 *                           not fill turns invisible
 *
 *   consent               → the three PUBLIC_CONSENT_MODE values against visitors
 *                           from different countries (the aw-geo cookie the
 *                           Worker sets); the pop-up's keyboard and 360px
 *                           behaviour; the purposes and their switches; house
 *                           banners after a refusal; Umami page views
 *                           only once audience measurement is allowed
 *
 * Chrome: set CHROME_PATH, or have Google Chrome / Chromium installed.
 * Without one, part 2 is skipped locally and FAILS in CI.
 *
 * Usage:
 *   pnpm check-ads
 */
import { execFileSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import type { AddressInfo } from 'node:net';
import puppeteer, { type Browser, type Page } from 'puppeteer-core';

const ROOT = process.cwd();
const KEY = '0123456789abcdef0123456789abcdef';
// Dummy script URLs in the shape of real dashboard snippets: a host that
// resolves nowhere, a path prefix, the key last. The check knows the ad
// hosts ONLY from these URLs — the same way the template does.
const ADSTERRA_KEYS = {
  PUBLIC_ADSTERRA_NATIVE: `https://ads-native.invalid/21/${KEY}`,
  PUBLIC_ADSTERRA_300x250: `https://ads-banner.invalid/22/${KEY}`,
  PUBLIC_ADSTERRA_728x90: `https://ads-banner.invalid/22/${KEY}`,
  PUBLIC_ADSTERRA_320x50: `https://ads-banner.invalid/22/${KEY}`,
  PUBLIC_ADSTERRA_160x600: `https://ads-banner.invalid/22/${KEY}`,
  PUBLIC_ADSTERRA_160x300: `https://ads-banner.invalid/22/${KEY}`,
  PUBLIC_ADSTERRA_468x60: `https://ads-banner.invalid/22/${KEY}`,
};
const AD_HOSTS = new Set(Object.values(ADSTERRA_KEYS).map((u) => new URL(u).hostname));
/** Outside hosts the demo content itself uses (YouTube thumbnails of the Video component). */
const CONTENT_HOSTS = new Set(['i.ytimg.com']);
/** Dummy Umami host of the `all` build: our own counter, not advertising. Recorded apart. */
const UMAMI_HOST = 'stats.invalid';

const ADSENSE_KEYS = {
  PUBLIC_ADSENSE_CLIENT: 'ca-pub-0000000000000000',
  PUBLIC_ADSENSE_SLOT_STICKY: '1111111111',
  PUBLIC_ADSENSE_SLOT_SIDEBAR: '2222222222',
  PUBLIC_ADSENSE_SLOT_INCONTENT: '3333333333',
};
/** Everything else that could switch the consent banner on is forced off. */
const BASE_ENV = {
  SITE_URL: 'https://ads-check.example',
  PUBLIC_GA_ID: '',
  PUBLIC_ADSTERRA_SANDBOX: '',
  PUBLIC_ADSTERRA_NATIVE_HEIGHT: '',
};

const failures: string[] = [];
let passed = 0;
function check(ok: boolean, what: string, detail = '') {
  if (ok) {
    passed += 1;
    console.log(`  ✓ ${what}`);
  } else {
    failures.push(what);
    console.log(`  ✗ ${what}${detail ? ` — ${detail}` : ''}`);
  }
}

// ─── Part 1: build matrix ────────────────────────────────────────────────

const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'check-ads-'));

// Fixtures. They exist only while this script runs and are removed again on
// every kind of exit.
//   1. A page built from a component: its MDX source is far under 300 words and
//      has no heading of its own, but the RENDERED page is long and its headings
//      come from the component (the shape of a data-table page on a real wiki).
//      It must get ad slots (the 300-word rule measures the page, not the
//      source), and its in-content units are placed in the browser.
//   2. A long plain article: five sections of prose, enough for the build to
//      place a second in-content unit.
const FIXTURE_COMPONENT = path.join(ROOT, 'src/components/mdx/AdsCheckFixtureWords.astro');
const FIXTURE_ARTICLE = path.join(ROOT, 'src/content/wiki/en/guides/ads-check-rendered-words.mdx');
const FIXTURE_LONG = path.join(ROOT, 'src/content/wiki/en/guides/ads-check-long-article.mdx');
const COMPONENT_ARTICLE = 'guides/ads-check-rendered-words/index.html';
const LONG_FIXTURE_ARTICLE = 'guides/ads-check-long-article/index.html';
function removeFixture() {
  fs.rmSync(FIXTURE_COMPONENT, { force: true });
  fs.rmSync(FIXTURE_ARTICLE, { force: true });
  fs.rmSync(FIXTURE_LONG, { force: true });
}
process.on('exit', removeFixture);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));
fs.writeFileSync(
  FIXTURE_COMPONENT,
  `---
// Written by scripts/check-ads.ts for the length of one run. Safe to delete.
const { heading } = Astro.props;
const rows = Array.from({ length: 80 }, (_, i) => i + 1);
---
<h2>{heading}</h2>
<table>
  {rows.map((n) => (<tr><td>Fixture row {n}</td><td>one in five hundred</td></tr>))}
</table>
`,
);
fs.writeFileSync(
  FIXTURE_ARTICLE,
  `---
title: 'Ads check fixture: component page'
description: 'Temporary page written by scripts/check-ads.ts: short source, long rendered output. Safe to delete.'
category: 'guides'
date: 2026-08-06
noindex: true
tags: ['guide']
---

import Words from '~/components/mdx/AdsCheckFixtureWords.astro';

Short source text.

<Words heading="First table" />

<Words heading="Second table" />

<Words heading="Third table" />

<Words heading="Fourth table" />
`,
);
const PROSE = Array.from(
  { length: 26 },
  () => 'Plain fixture words that fill one line of text.',
).join(' '); // 26 x 9 = 234 words
fs.writeFileSync(
  FIXTURE_LONG,
  `---
title: 'Ads check fixture: long article'
description: 'Temporary page written by scripts/check-ads.ts: five sections of plain prose. Safe to delete.'
category: 'guides'
date: 2026-08-06
noindex: true
tags: ['guide']
---

Opening line.

${[1, 2, 3, 4, 5, 6].map((n) => `## Section ${n}\n\n${PROSE}\n\n${PROSE}`).join('\n\n')}
`,
);

function build(name: string, env: Record<string, string>): string {
  const out = path.join(TMP, name);
  console.log(`\n▶ build: ${name}`);
  execFileSync('pnpm', ['exec', 'astro', 'build', '--outDir', out, '--silent'], {
    cwd: ROOT,
    env: { ...process.env, ...BASE_ENV, ...ADSTERRA_KEYS, ...ADSENSE_KEYS, ...env },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  return out;
}

function walk(dir: string, ext: RegExp, acc: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, ext, acc);
    else if (ext.test(e.name)) acc.push(p);
  }
  return acc;
}
const read = (dir: string, rel: string) => fs.readFileSync(path.join(dir, rel), 'utf8');
const rel = (dir: string, file: string) => path.relative(dir, file).replace(/\\/g, '/');

const ADSTERRA_TRACE = new RegExp(
  [
    'adsterra',
    KEY,
    ...[...AD_HOSTS].map((h) => h.replace(/\./g, '\\.')),
    'aw-ad\\b',
    'data-aw-',
    'aw-ads-on',
    'aw-rail',
    'aw-side-track',
    'aw-house',
    'aw-ad-anchor',
    'atOptions',
  ].join('|'),
  'i',
);
const ADSENSE_TRACE = /adsbygoogle|googlesyndication/i;
const SLOT_RE = /data-aw-ad="([a-z0-9-]+)"/g;
const slotsOf = (html: string) => [...html.matchAll(SLOT_RE)].map((m) => m[1]);
const PAGE_SLOTS = ['top-banner', 'top-banner-mobile', 'rail-left', 'rail-right'];
// The bottom sticky bar comes after the footer, so its slots are last in the HTML.
const STICKY_SLOTS = ['sticky-bottom', 'sticky-bottom-mobile'];
const LEGAL = ['about', 'privacy-policy', 'terms-of-service', 'copyright', 'contact'];
const LONG_ARTICLE = 'bosses/emberfang/index.html';
const THIN_ARTICLE = 'codes/all-codes/index.html'; // demo codes page: under 300 words

function filesMatching(dir: string, re: RegExp): string[] {
  return walk(dir, /\.(html|js|css)$/)
    .filter((f) => re.test(fs.readFileSync(f, 'utf8')))
    .map((f) => rel(dir, f));
}

// none
const noneDir = build('none', { PUBLIC_AD_PROVIDER: 'none' });
{
  const adsterra = filesMatching(noneDir, ADSTERRA_TRACE);
  const adsense = filesMatching(noneDir, ADSENSE_TRACE);
  check(
    adsterra.length === 0,
    'none: no Adsterra markup or script in any file',
    adsterra.slice(0, 3).join(', '),
  );
  check(
    adsense.length === 0,
    'none: no AdSense markup or script in any file',
    adsense.slice(0, 3).join(', '),
  );
  check(
    !read(noneDir, LONG_ARTICLE).includes('id="cookie-consent"') &&
      !/__awNeedsPrompt|data-consent-open|aw-geo/.test(read(noneDir, LONG_ARTICLE)),
    'none: no consent pop-up, no "Cookie settings" button, no consent script',
  );
  check(
    !/Adsterra/.test(read(noneDir, 'privacy-policy/index.html')),
    'none: Privacy page does not mention Adsterra',
  );
}

// adsterra
const adsterraDir = build('adsterra', { PUBLIC_AD_PROVIDER: 'adsterra' });
{
  const article = read(adsterraDir, LONG_ARTICLE);
  const slots = slotsOf(article);
  const expected = [
    ...PAGE_SLOTS,
    ...STICKY_SLOTS,
    'in-content',
    'end-of-article',
    'article-end',
    'sidebar',
    'sidebar-2',
    'sidebar-3',
    'sidebar-4',
  ];
  check(
    expected.every((s) => slots.includes(s)),
    'adsterra: long article has the top banner, rails, in-content, end-of-article, 468x60 and the sidebar stack',
    slots.join(),
  );
  {
    const headerEnd = article.indexOf('</header>');
    const desktopBanner = article.indexOf('data-aw-ad="top-banner"');
    const phoneBanner = article.indexOf('data-aw-ad="top-banner-mobile"');
    const main = article.indexOf('<main');
    check(
      headerEnd > 0 &&
        headerEnd < desktopBanner &&
        desktopBanner < phoneBanner &&
        phoneBanner < main,
      'adsterra: top banner sits between the header and the page body',
    );
  }
  check(
    /class="[^"]*hidden py-2 md:block[^"]*" data-aw-ad="top-banner" data-aw-ad-format="728x90"/.test(
      article,
    ) &&
      /class="[^"]*py-2 md:hidden[^"]*" data-aw-ad="top-banner-mobile" data-aw-ad-format="320x50"/.test(
        article,
      ),
    'adsterra: top banner is 728x90 from 768px up and 320x50 below',
  );
  check(
    /class="aw-rail aw-rail-l">\s*<div[^>]*data-aw-ad="rail-left" data-aw-ad-format="160x600"/.test(
      article,
    ) &&
      /\.aw-rail,\.aw-side-track\{display:none\}/.test(article) &&
      /@media \(min-width:1680px\) and \(min-height:840px\)\{\s*html\.aw-ads-on \.aw-rail\{display:block;position:fixed/.test(
        article,
      ),
    'adsterra: side rails are 160x600, hidden unless the screen is wide and tall enough',
  );
  check(
    /<div class="aw-sticky-space" aria-hidden="true"><\/div>\s*<div class="aw-sticky" id="aw-sticky">/.test(
      article,
    ) &&
      /class="[^"]*hidden md:block[^"]*" data-aw-ad="sticky-bottom" data-aw-ad-format="728x90"/.test(
        article,
      ) &&
      /class="[^"]*md:hidden[^"]*" data-aw-ad="sticky-bottom-mobile" data-aw-ad-format="320x50"/.test(
        article,
      ) &&
      /\.aw-sticky,\.aw-sticky-space\{display:none\}/.test(article) &&
      article.indexOf('id="aw-sticky"') > article.indexOf('</footer>'),
    'adsterra: bottom sticky bar is 728x90 from 768px up and 320x50 below, after the footer, hidden by default',
  );
  const formatOf = (pos: string) =>
    article.match(new RegExp(`data-aw-ad="${pos}" data-aw-ad-format="([^"]+)"`))?.[1];
  check(
    ['sidebar', 'sidebar-2', 'sidebar-3', 'sidebar-4'].map(formatOf).join() ===
      '160x300,160x600,160x300,160x600',
    'adsterra: sidebar stack alternates 160x300 and 160x600 (column under 300px)',
  );
  check(
    /data-aw-side-first[\s\S]*?class="sticky top-20[^"]*"[\s\S]*?data-aw-ad="sidebar"/.test(
      article,
    ) && (article.match(/class="aw-side-track[^"]*" style="flex:1 1 \d+px"/g) ?? []).length === 3,
    'adsterra: first sidebar unit is in the sticky block, the others each in a track of their own',
  );
  check(
    formatOf('article-end') === '468x60' &&
      /class="[^"]*hidden md:block[^"]*" data-aw-ad="article-end"/.test(article),
    'adsterra: 468x60 at the end of the article, not on phones',
  );
  check(
    formatOf('in-content') === '300x250' &&
      !/md:block[^"]*" data-aw-ad="in-content"/.test(article) &&
      !/md:hidden[^"]*" data-aw-ad="in-content"/.test(article),
    'adsterra: in-content unit is 300x250 on every screen size',
  );

  const boxes = [
    ...article.matchAll(/<div class="[^"]*" style="([^"]*)" data-aw-ad-box[^>]*>/g),
  ].map((m) => m[1]);
  check(
    boxes.length === slots.length &&
      [
        'width:300px;height:250px',
        'width:728px;height:90px',
        'width:320px;height:50px',
        'width:160px;height:600px',
        'width:160px;height:300px',
        'width:468px;height:60px',
      ].every((size) => boxes.includes(size)) &&
      boxes.some((s) => /--aw-ad-h:\d+px;--aw-ad-h-md:\d+px/.test(s)) &&
      /\.aw-ad-native\{height:var\(--aw-ad-h\)\}/.test(article),
    'adsterra: every slot reserves its size in the HTML',
    boxes.join(' | '),
  );
  const srcs = new Set([...article.matchAll(/data-src="([^"]*)"/g)].map((m) => m[1]));
  check(
    [...srcs].sort().join() === [...new Set(Object.values(ADSTERRA_KEYS))].sort().join() &&
      (article.match(new RegExp(`data-key="${KEY}"`, 'g')) ?? []).length === slots.length,
    'adsterra: each slot carries its script URL unchanged, key taken from the last path segment',
    [...srcs].join(' '),
  );
  const labels = (article.match(/>Advertisement<\/span>/g) ?? []).length;
  check(
    labels === slots.length,
    'adsterra: every slot carries the "Advertisement" label',
    `${labels}/${slots.length}`,
  );
  check(
    /html:not\(\.aw-ads-on\):not\(\.aw-house-on\) \.aw-ad\{display:none!important\}/.test(article),
    'adsterra: slots are hidden until consent',
  );
  check(
    !/<script[^>]+src="https?:\/\/(?!ads-check\.example)/.test(article) &&
      !/<iframe/.test(article.replace(/<script[\s\S]*?<\/script>/g, '')),
    'adsterra: no external script tag and no iframe in the static HTML',
  );

  // Order on the page: quick answer card → first section → in-content → end of article.
  // The in-content unit placed at build time comes before the late-placement wrappers.
  const quick = article.indexOf('data-summary-text');
  const firstH2 = article.indexOf('<h2');
  const secondH2 = article.indexOf('<h2', firstH2 + 1);
  const inContent = article.indexOf('data-aw-ad="in-content"');
  const late = article.indexOf('data-aw-incontent-late');
  const end = article.indexOf('data-aw-ad="end-of-article"');
  check(
    quick > 0 &&
      quick < firstH2 &&
      firstH2 < inContent &&
      inContent < secondH2 &&
      inContent < late &&
      late < end,
    'adsterra: first in-content unit sits right after the opening section, below the quick answer',
  );
  const longFixture = read(adsterraDir, LONG_FIXTURE_ARTICLE);
  {
    const body = longFixture.slice(0, longFixture.indexOf('data-aw-incontent-late'));
    const one = body.indexOf('data-aw-ad="in-content"');
    const two = body.indexOf('data-aw-ad="in-content-2"');
    check(
      one > 0 && two > one && (body.slice(one, two).match(/<h2/g) ?? []).length >= 2,
      'adsterra: a long article gets a second in-content unit, sections apart from the first',
    );
  }

  const legalWithSlots = [...LEGAL, ...LEGAL.map((l) => `ja/${l}`)].filter((l) =>
    /data-aw-ad=/.test(read(adsterraDir, `${l}/index.html`)),
  );
  check(
    legalWithSlots.length === 0,
    'adsterra: legal pages (all locales) have no slots',
    legalWithSlots.join(', '),
  );
  check(!/data-aw-ad=/.test(read(adsterraDir, '404.html')), 'adsterra: 404 page has no slots');
  const home = slotsOf(read(adsterraDir, 'index.html'));
  check(
    home.join() === [...PAGE_SLOTS, 'home-sidebar', ...STICKY_SLOTS].join(),
    'adsterra: home page has the top banner, the rails, the sidebar unit and the bottom sticky banner',
    home.join(),
  );
  for (const [name, file] of [
    ['list page', 'bosses/index.html'],
    ['tag page', 'tags/index.html'],
    ['FAQ page', 'faq/index.html'],
    ['article under ~300 words', THIN_ARTICLE],
  ]) {
    const got = slotsOf(read(adsterraDir, file));
    check(
      got.join() === [...PAGE_SLOTS, ...STICKY_SLOTS].join(),
      `adsterra: ${name} has the top banner, the rails and the bottom sticky banner, and no article units`,
      got.join(),
    );
  }
  const componentPage = read(adsterraDir, COMPONENT_ARTICLE);
  const componentSlots = slotsOf(componentPage);
  check(
    [...PAGE_SLOTS, 'in-content', 'in-content-2', 'end-of-article', 'article-end', 'sidebar'].every(
      (s) => componentSlots.includes(s),
    ),
    'adsterra: component-built article (short source, 300+ rendered words) gets its slots',
    componentSlots.join(',') || 'no slots',
  );
  check(
    componentPage.indexOf('data-aw-ad="in-content"') >
      componentPage.indexOf('data-aw-incontent-late'),
    'adsterra: component-built article has no build-time in-content unit (placed in the browser)',
  );

  const privacy = read(adsterraDir, 'privacy-policy/index.html');
  check(
    /Advertising partner: Adsterra/.test(privacy) && /adsterra\.com\/privacy-policy/.test(privacy),
    'adsterra: Privacy page names Adsterra',
  );
  check(
    /id="cookie-consent"[\s\S]*?served by Adsterra/.test(article) &&
      /data-consent-switch="ads"/.test(article) &&
      !/data-consent-switch="stats"/.test(article) &&
      !/Umami|Google/.test(article.slice(article.indexOf('id="cookie-consent"'))),
    'adsterra: consent pop-up names Adsterra and lists only the purposes this build has',
  );
  const ja = read(adsterraDir, 'ja/bosses/emberfang/index.html');
  check(
    /id="cookie-consent"[\s\S]*?Adsterra/.test(ja) && />広告<\/span>/.test(ja),
    'adsterra: ja pop-up names Adsterra, label is localized',
  );
  const adsense = filesMatching(adsterraDir, ADSENSE_TRACE);
  check(
    adsense.length === 0,
    'adsterra: no AdSense markup or loader although AdSense keys are set',
    adsense.slice(0, 3).join(', '),
  );
}

// adsense (Adsterra keys still set — the one-env-change switch)
const adsenseDir = build('adsense', { PUBLIC_AD_PROVIDER: 'adsense' });
{
  const leftovers = filesMatching(adsenseDir, ADSTERRA_TRACE);
  check(
    leftovers.length === 0,
    'adsense: zero Adsterra leftovers in any HTML/JS/CSS file',
    leftovers.slice(0, 3).join(', '),
  );
  const article = read(adsenseDir, LONG_ARTICLE);
  const units = (article.match(/<ins class="adsbygoogle/g) ?? []).length;
  check(units >= 1 && units <= 3, 'adsense: article renders AdSense units (max 3)', String(units));
  check(
    /pagead2\.googlesyndication\.com/.test(article) && /id="cookie-consent"/.test(article),
    'adsense: loader is defined behind the cookie banner',
  );
  check(
    !/<script[^>]+src="https:\/\/pagead2/.test(article),
    'adsense: loader is not a static script tag (consent-gated)',
  );
  const legalWithAds = LEGAL.filter((l) =>
    /adsbygoogle"/.test(
      read(adsenseDir, `${l}/index.html`).replace(/<script[\s\S]*?<\/script>/g, ''),
    ),
  );
  check(
    legalWithAds.length === 0,
    'adsense: legal pages have no ad units',
    legalWithAds.join(', '),
  );
  check(
    !/<ins class="adsbygoogle/.test(read(adsenseDir, THIN_ARTICLE)),
    'adsense: article under ~300 words has no ad units',
  );
  check(
    /<ins class="adsbygoogle/.test(read(adsenseDir, COMPONENT_ARTICLE)),
    'adsense: component-built article (short source, 300+ rendered words) gets ad units',
  );
  check(
    !/Adsterra/.test(read(adsenseDir, 'privacy-policy/index.html')),
    'adsense: Privacy page does not mention Adsterra',
  );
}

// consent modes (PUBLIC_CONSENT_MODE): the adsterra build above is the default, `region`.
const allDir = build('adsterra, consent mode all, with Umami', {
  PUBLIC_AD_PROVIDER: 'adsterra',
  PUBLIC_CONSENT_MODE: 'all',
  PUBLIC_UMAMI_SRC: `https://${UMAMI_HOST}/script.js`,
  PUBLIC_UMAMI_WEBSITE_ID: '01234567-89ab-cdef-0123-456789abcdef',
});
const noPromptDir = build('adsterra, consent mode none', {
  PUBLIC_AD_PROVIDER: 'adsterra',
  PUBLIC_CONSENT_MODE: 'none',
});
{
  const page = read(allDir, LONG_ARTICLE);
  check(
    /<script defer src="https:\/\/stats\.invalid\/script\.js" data-website-id="[^"]+" data-auto-track="false">/.test(
      page,
    ),
    'umami: with a consent pop-up on the site, page views wait for the audience-measurement purpose',
  );
  check(
    /data-consent-switch="stats"/.test(page) && /Page-view counts with Umami/.test(page),
    'umami: the pop-up lists audience measurement and names Umami',
  );
  const privacy = read(adsterraDir, 'privacy-policy/index.html');
  check(
    /Your choices/.test(privacy) &&
      /United Kingdom, the European Economic Area and Switzerland/.test(privacy) &&
      /not\s+asked/.test(privacy) &&
      /Cookie settings/.test(privacy),
    'privacy page: says who is asked, who is not, and how to switch ads off',
  );
  check(
    /does not show a consent pop-up/.test(read(noPromptDir, 'privacy-policy/index.html')),
    'privacy page: mode none says there is no pop-up',
  );
}

// ─── Part 2: real browser ────────────────────────────────────────────────

function findChrome(): string | null {
  const candidates = [
    process.env.CHROME_PATH,
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Chromium.app/Contents/MacOS/Chromium',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  ];
  return candidates.find((c): c is string => !!c && fs.existsSync(c)) ?? null;
}

const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.xml': 'application/xml',
  '.txt': 'text/plain',
};

function serve(dir: string): Promise<http.Server> {
  const server = http.createServer((req, res) => {
    const urlPath = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const base = path.join(dir, urlPath);
    const file = [base, `${base}.html`, path.join(base, 'index.html')].find(
      (f) => f.startsWith(dir) && fs.existsSync(f) && fs.statSync(f).isFile(),
    );
    if (!file) {
      res.writeHead(404).end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Refuse everything the way a visitor does: "Manage options", switches left off, "Confirm choices". */
async function refuse(page: Page) {
  await page.click('[data-consent-manage]');
  await page.evaluate(() => {
    for (const sw of Array.from(
      document.querySelectorAll('#cookie-consent [data-consent-switch]'),
    )) {
      if (sw.getAttribute('aria-checked') === 'true') (sw as HTMLElement).click();
    }
  });
  await page.click('[data-consent-view="2"] [data-consent-confirm]');
}

interface Session {
  page: Page;
  external: string[];
  /** Requests to the dummy Umami host (our own counter). */
  umami: string[];
  close: () => Promise<void>;
}

/** A fresh, storage-isolated page. Every request leaving localhost is recorded and blocked. */
async function open(
  browser: Browser,
  viewport: { width: number; height: number },
  mobile = false,
): Promise<Session> {
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setViewport({ ...viewport, isMobile: mobile, hasTouch: mobile });
  const external: string[] = [];
  const umami: string[] = [];
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.protocol === 'data:' || u.protocol === 'about:' || u.hostname === '127.0.0.1') {
      void req.continue();
      return;
    }
    // Site content that is not advertising (video thumbnails) is blocked but not counted.
    if (u.hostname === UMAMI_HOST) umami.push(u.pathname);
    else if (!CONTENT_HOSTS.has(u.hostname)) external.push(u.hostname);
    void req.abort();
  });
  // Layout shift, as Chrome reports it. One shift is left out: the site
  // header's right-hand cluster can repaint once during the first ~50ms of
  // parsing. It happens with ads OFF too (measured on the `none` build), so
  // it is not an ad effect and would only make this check flaky.
  // tsx (esbuild) wraps named functions in a `__name(...)` helper; functions sent
  // to the page with evaluate() need it to exist there.
  await page.evaluateOnNewDocument('window.__name = (fn) => fn;');
  await page.evaluateOnNewDocument(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Array<
        PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources: Array<{
            node: Node | null;
            previousRect: DOMRectReadOnly;
            currentRect: DOMRectReadOnly;
          }>;
        }
      >) {
        if (e.hadRecentInput) continue;
        const headerOnly =
          e.sources.length > 0 &&
          e.sources.every((s) => s.node instanceof Element && !!s.node.closest('header'));
        // A second one is left out for the same reason: on a wide screen the article is
        // centred until the parser reaches the column after it (table of contents), then
        // moves sideways. That column is there with ads off too. Only a purely sideways
        // move of the article alone is skipped; an ad arriving late moves things down.
        const articleSideways =
          e.sources.length === 1 &&
          e.sources[0].node instanceof Element &&
          e.sources[0].node.tagName === 'ARTICLE' &&
          e.sources[0].previousRect.y === e.sources[0].currentRect.y &&
          e.sources[0].previousRect.height === e.sources[0].currentRect.height;
        if (!headerOnly && !articleSideways) {
          (window as unknown as { __cls: number }).__cls += e.value;
          const w = window as unknown as { __clsSrc?: string[] };
          (w.__clsSrc ??= []).push(
            `${e.value.toFixed(4)}@${Math.round(e.startTime)}ms:` +
              e.sources
                .map((s) =>
                  s.node instanceof Element
                    ? `${s.node.tagName.toLowerCase()}.${String(s.node.className).slice(0, 40)}`
                    : '?',
                )
                .join('|'),
          );
        }
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return { page, external, umami, close: () => context.close() };
}

async function scrollThrough(page: Page) {
  await page.evaluate(async () => {
    const step = Math.round(window.innerHeight * 0.5);
    for (let y = 0; y <= document.documentElement.scrollHeight; y += step) {
      window.scrollTo({ top: y, behavior: 'instant' });
      await new Promise((r) => setTimeout(r, 60));
    }
    window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' });
  });
  await sleep(400);
}

const snapshot = (page: Page) =>
  page.evaluate(() => {
    const frames = Array.from(document.querySelectorAll('[data-aw-ad-box] iframe'));
    const shown = (el: Element) => el.getClientRects().length > 0;
    return {
      visibleSlots: Array.from(document.querySelectorAll('.aw-ad')).filter(shown).length,
      loaded: frames
        .map((f) => f.closest('[data-aw-ad]')?.getAttribute('data-aw-ad') ?? '?')
        .sort(),
      sandboxed: frames.every((f) =>
        (f.getAttribute('sandbox') ?? '').includes('allow-top-navigation-by-user-activation'),
      ),
      sizes: frames.map((f) => {
        const r = f.getBoundingClientRect();
        const box = (f.parentElement as HTMLElement).getBoundingClientRect();
        return `${Math.round(r.width)}x${Math.round(r.height)}=${Math.round(box.width)}x${Math.round(box.height)}`;
      }),
      allFrames: document.querySelectorAll('iframe').length,
      banner:
        !!document.getElementById('cookie-consent') &&
        !document.getElementById('cookie-consent')!.hidden,
      cls: (window as unknown as { __cls: number }).__cls,
    };
  });

/** Where the units sit, in page coordinates. Read after a full scroll, back at the top. */
const layout = (page: Page) =>
  page.evaluate(() => {
    const rect = (el: Element | null) => {
      if (!el || el.getClientRects().length === 0) return null;
      const r = el.getBoundingClientRect();
      return {
        top: Math.round(r.top + window.scrollY),
        bottom: Math.round(r.bottom + window.scrollY),
        left: Math.round(r.left),
        right: Math.round(r.right),
      };
    };
    const slot = (name: string) => rect(document.querySelector(`[data-aw-ad="${name}"]`));
    const body = document.querySelector('[data-pagefind-body]');
    const article = document.querySelector('article');
    const column = article?.nextElementSibling ?? null;
    const sidebar = Array.from(document.querySelectorAll('[data-aw-ad^="sidebar"]'))
      .map((el) => rect(el))
      .filter((r): r is NonNullable<typeof r> => !!r);
    return {
      screen: window.innerHeight,
      header: rect(document.querySelector('header')),
      main: rect(document.getElementById('main')),
      content: rect(document.querySelector('#main > *')),
      top: slot('top-banner') ?? slot('top-banner-mobile'),
      railLeft: slot('rail-left'),
      railRight: slot('rail-right'),
      inContent: slot('in-content'),
      inContent2: slot('in-content-2'),
      inContentCount: document.querySelectorAll('[data-aw-ad^="in-content"]').length,
      lateLeft: document.querySelectorAll('[data-aw-incontent-late]:empty').length,
      h2Before: Array.from(body?.querySelectorAll('h2') ?? []).filter((h) => {
        const first = document.querySelector('[data-aw-ad="in-content"]');
        return !!first && !!(h.compareDocumentPosition(first) & Node.DOCUMENT_POSITION_FOLLOWING);
      }).length,
      article: rect(article),
      column: rect(column),
      sidebar,
      pageHeight: document.documentElement.scrollHeight,
    };
  });

/** The consent pop-up, the three modes and the house banners. */
async function consentChecks(browser: Browser, origin: string) {
  const ARTICLE = '/bosses/emberfang';
  const DESKTOP = { width: 1280, height: 900 };
  const SMALL = { width: 360, height: 740 };
  const state = (page: Page) =>
    page.evaluate(() => {
      const wrap = document.getElementById('cookie-consent');
      const box = wrap?.querySelector('[data-consent-dialog]')?.getBoundingClientRect();
      return {
        open: !!wrap && !wrap.hidden && wrap.getClientRects().length > 0,
        stored: localStorage.getItem('aw-cookie-consent'),
        frames: document.querySelectorAll('[data-aw-ad-box] iframe').length,
        house: Array.from(document.querySelectorAll('.aw-house')).filter(
          (el) => el.getClientRects().length > 0,
        ).length,
        houseLinks: Array.from(document.querySelectorAll<HTMLAnchorElement>('.aw-house')).map((a) =>
          a.getAttribute('href'),
        ),
        focusInside: !!wrap && wrap.contains(document.activeElement),
        scrollLocked: getComputedStyle(document.documentElement).overflow === 'hidden',
        fits:
          !!box &&
          box.left >= 0 &&
          box.right <= document.documentElement.clientWidth &&
          box.top >= 0 &&
          box.bottom <= window.innerHeight,
        settings: document.querySelectorAll('[data-consent-open]').length,
        cls: (window as unknown as { __cls: number }).__cls,
      };
    });
  /** Open a page as a visitor from `country` (the cookie the Worker would set). */
  const from = async (
    base: string,
    country: string | null,
    viewport = DESKTOP,
    opts: { gpc?: boolean } = {},
  ) => {
    const s = await open(browser, viewport, viewport.width < 500);
    if (country) await s.page.setCookie({ name: 'aw-geo', value: country, url: base });
    if (opts.gpc) {
      await s.page.evaluateOnNewDocument(
        'Object.defineProperty(Navigator.prototype, "globalPrivacyControl", { get: () => true });',
      );
    }
    await s.page.goto(base + ARTICLE, { waitUntil: 'networkidle0' });
    await sleep(400);
    return s;
  };
  const serveDir = async (dir: string) => {
    const server = await serve(dir);
    return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  };

  console.log('\n▶ consent: mode region (default)');
  {
    let s = await from(origin, 'US');
    let st = await state(s.page);
    check(
      !st.open && st.frames > 0 && s.external.some((h) => AD_HOSTS.has(h)) && st.stored === null,
      'region, visitor in the US: no pop-up, ads load straight away',
      JSON.stringify({ open: st.open, frames: st.frames }),
    );
    check(st.settings === 1, 'region, visitor in the US: "Cookie settings" is on the page');
    await s.page.click('[data-consent-open]');
    await sleep(300);
    st = await state(s.page);
    check(st.open, '"Cookie settings" reopens the pop-up for a visitor who was never asked');
    await Promise.all([s.page.waitForNavigation({ waitUntil: 'networkidle0' }), refuse(s.page)]);
    await sleep(400);
    const afterReload = s.external.length;
    await scrollThrough(s.page);
    st = await state(s.page);
    check(
      st.stored === 'declined' && st.frames === 0 && s.external.length === afterReload && !st.open,
      'switching ads off reloads the page: no ad frame and no outside request afterwards',
      JSON.stringify({ stored: st.stored, frames: st.frames }),
    );
    await s.close();

    for (const [who, country, opts] of [
      ['in Germany', 'DE', {}],
      ['in the UK', 'GB', {}],
      ['in Switzerland', 'CH', {}],
      ['with an unknown country', 'XX', {}],
      ['with no country cookie', null, {}],
      ['in the US with Global Privacy Control', 'US', { gpc: true }],
    ] as const) {
      s = await from(origin, country, DESKTOP, opts);
      await scrollThrough(s.page);
      st = await state(s.page);
      check(
        st.open && st.frames === 0 && s.external.length === 0,
        `region, visitor ${who}: pop-up shown, nothing loads before the answer`,
        JSON.stringify({ open: st.open, frames: st.frames, external: s.external }),
      );
      await s.close();
    }
  }

  for (const [name, viewport] of [
    ['desktop', DESKTOP],
    ['360px phone', SMALL],
  ] as const) {
    console.log(`\n▶ consent: the pop-up (${name})`);
    const s = await from(origin, 'DE', viewport);
    let st = await state(s.page);
    check(
      st.open && st.focusInside && st.scrollLocked && st.fits,
      `${name}: pop-up is open at once, inside the screen, focus in it, page scroll locked`,
      JSON.stringify(st),
    );
    await s.page.keyboard.press('Escape');
    await s.page.mouse.click(3, 3);
    for (let i = 0; i < 12; i++) await s.page.keyboard.press('Tab');
    st = await state(s.page);
    check(
      st.open && st.focusInside,
      `${name}: Escape and a click outside do nothing; Tab stays inside the pop-up`,
    );
    // The pointer is moved away first: a hovered button has its hover colour.
    const pair = async (view: string, sels: string[]) => {
      await s.page.mouse.move(1, 1);
      await sleep(250);
      return measure(view, sels);
    };
    const measure = (view: string, sels: string[]) =>
      s.page.evaluate(
        (v, list) =>
          list.map((sel) => {
            const el = document.querySelector<HTMLElement>(`[data-consent-view="${v}"] ${sel}`)!;
            const r = el.getBoundingClientRect();
            return {
              text: el.textContent!.trim(),
              w: Math.round(r.width),
              h: Math.round(r.height),
              top: Math.round(r.top),
              bg: getComputedStyle(el).backgroundColor,
              inView: r.top >= 0 && r.bottom <= window.innerHeight,
            };
          }),
        view,
        sels,
      );
    const sameLook = (l: Awaited<ReturnType<typeof pair>>) =>
      l[0].w === l[1].w &&
      l[0].h === l[1].h &&
      l[0].top === l[1].top &&
      l[0].bg === l[1].bg &&
      l.every((b) => b.inView);
    const labels = await pair('1', ['[data-consent-manage]', '[data-consent-accept]']);
    check(
      labels.map((l) => l.text).join('|') === 'Manage options|Consent' && sameLook(labels),
      `${name}: "Manage options" and "Consent" side by side, same size and colour, in view`,
      JSON.stringify(labels),
    );
    // "Learn more" opens the questions; a question opens its answer.
    await s.page.click('[data-consent-more]');
    await s.page.click('#cookie-consent-more [data-consent-toggle]');
    const learn = await s.page.evaluate(() => ({
      questions: Array.from(
        document.querySelectorAll('#cookie-consent-more [data-consent-toggle]'),
      ).filter((el) => el.getClientRects().length > 0).length,
      answers: Array.from(document.querySelectorAll('#cookie-consent-more p')).filter(
        (el) => el.getClientRects().length > 0,
      ).length,
    }));
    st = await state(s.page);
    const stillPinned = await pair('1', ['[data-consent-manage]', '[data-consent-accept]']);
    check(
      learn.questions === 4 && learn.answers === 1 && st.fits && sameLook(stillPinned),
      `${name}: "Learn more" lists four questions, one answer opens, the buttons stay pinned`,
      JSON.stringify(learn),
    );
    await s.page.click('[data-consent-manage]');
    await sleep(250);
    const second = await s.page.evaluate(() => ({
      switches: Array.from(document.querySelectorAll('#cookie-consent [role="switch"]'))
        .filter((el) => el.getClientRects().length > 0)
        .map(
          (el) =>
            `${el.getAttribute('aria-label')}:${el.getAttribute('aria-checked')}${(el as HTMLButtonElement).disabled ? ':fixed' : ''}`,
        ),
      details: Array.from(
        document.querySelectorAll('[data-consent-view="2"] [data-consent-toggle]'),
      ).length,
    }));
    const footer2 = await pair('2', ['[data-consent-accept-all]', '[data-consent-confirm]']);
    st = await state(s.page);
    check(
      second.switches.join('|') === 'Advertising (Adsterra):false|Essential:true:fixed' &&
        footer2.map((b) => b.text).join('|') === 'Accept all|Confirm choices' &&
        sameLook(footer2) &&
        second.details === 2 &&
        st.fits &&
        st.focusInside,
      `${name}: "Manage options" lists Advertising (off) and Essential (always on), each with "View details"; "Accept all" and "Confirm choices" pinned, same size and colour`,
      JSON.stringify({ second, footer2 }),
    );
    // Vendors: only the companies this build uses; a vendor's switch is its purpose's switch.
    await s.page.click('[data-consent-view="2"] [data-consent-vendors]');
    await sleep(200);
    await s.page.click('[data-consent-vendor="ads"]');
    const third = await s.page.evaluate(() => ({
      vendors: Array.from(document.querySelectorAll('[data-consent-vendor-card]')).map((el) =>
        el.getAttribute('data-consent-vendor-card'),
      ),
      links: Array.from(document.querySelectorAll('[data-consent-vendor-card] a')).map((a) =>
        a.getAttribute('href'),
      ),
      purpose: document.querySelector('[data-consent-switch="ads"]')!.getAttribute('aria-checked'),
    }));
    const footer3 = await pair('3', ['[data-consent-accept-all]', '[data-consent-confirm]']);
    st = await state(s.page);
    check(
      third.vendors.join('|') === 'Adsterra|Cloudflare' &&
        third.links.length === 2 &&
        third.links.every((h) => !!h && h.startsWith('https://')) &&
        third.purpose === 'true' &&
        sameLook(footer3) &&
        st.fits &&
        st.focusInside,
      `${name}: "Vendor preferences" lists Adsterra and Cloudflare with their privacy policies; the Adsterra switch sets Advertising`,
      JSON.stringify({ third, footer3 }),
    );
    await s.page.click('[data-consent-view="3"] [data-consent-back]');
    await sleep(150);
    // Confirm with Advertising switched on: ads load, without a reload.
    await s.page.click('[data-consent-view="2"] [data-consent-confirm]');
    await sleep(600);
    st = await state(s.page);
    check(
      st.stored === 'ads' && !st.open && st.frames > 0 && !st.scrollLocked,
      `${name}: confirming with Advertising on stores the choice and loads ads`,
      JSON.stringify({ stored: st.stored, frames: st.frames }),
    );
    await s.close();
  }

  console.log('\n▶ consent: refusing and the house banners');
  for (const [name, viewport] of [
    ['desktop', DESKTOP],
    ['360px phone', SMALL],
  ] as const) {
    const s = await from(origin, 'DE', viewport);
    await refuse(s.page);
    await sleep(500);
    await scrollThrough(s.page);
    let st = await state(s.page);
    check(
      st.stored === 'declined' && st.frames === 0 && s.external.length === 0,
      `${name}: "Manage options" then "Confirm choices" with the switches off loads nothing from any outside host`,
      JSON.stringify({ stored: st.stored, external: s.external }),
    );
    check(
      st.house >= 3 && st.houseLinks.every((h) => !!h && h.startsWith('/')),
      `${name}: the ad slots show our own banners, links to this site`,
      JSON.stringify({ shown: st.house, links: st.houseLinks }),
    );
    const hidden = await s.page.evaluate(
      () =>
        Array.from(document.querySelectorAll('.aw-rail, .aw-side-track, .aw-sticky')).filter(
          (el) => el.getClientRects().length > 0,
        ).length,
    );
    check(
      hidden === 0,
      `${name}: rails, the bottom sticky bar and extra sidebar units stay hidden without ads`,
    );
    // Next page view: slots are reserved from first paint, nothing shifts, still no request.
    await s.page.goto(origin + ARTICLE, { waitUntil: 'networkidle0' });
    await scrollThrough(s.page);
    st = await state(s.page);
    check(
      !st.open && st.house >= 3 && st.cls === 0 && s.external.length === 0,
      `${name}: on the next page the house banners are there from the start (CLS 0), no pop-up`,
      JSON.stringify({ open: st.open, house: st.house, cls: st.cls }),
    );
    await s.close();
  }

  console.log('\n▶ consent: mode all (with Umami)');
  {
    const { server, base } = await serveDir(allDir);
    let s = await from(base, 'US');
    let st = await state(s.page);
    check(
      st.open && st.frames === 0 && s.external.length === 0,
      'all, visitor in the US: pop-up shown, nothing loads before the answer',
    );
    check(
      s.umami.length > 0,
      'all: the Umami script is our own counter and loads without waiting (no cookie)',
    );
    const calls = async () =>
      s.page.evaluate(() => (window as unknown as { __umami: string[] }).__umami);
    await s.close();

    // A stand-in for Umami records what the page sends to it.
    s = await open(browser, DESKTOP);
    await s.page.setCookie({ name: 'aw-geo', value: 'US', url: base });
    await s.page.evaluateOnNewDocument(
      'window.__umami = []; window.umami = { track: (name) => window.__umami.push(name || "pageview") };',
    );
    await s.page.goto(base + ARTICLE, { waitUntil: 'networkidle0' });
    await sleep(500);
    let sent = await calls();
    check(
      sent.includes('consent-prompt-shown') &&
        sent.includes('consent-region') &&
        !sent.includes('pageview'),
      'umami: before the answer only the consent counters are sent, no page view',
      sent.join(),
    );
    await s.page.click('[data-consent-manage]');
    await sleep(200);
    const both = await s.page.evaluate(() =>
      Array.from(document.querySelectorAll('#cookie-consent [data-consent-switch]')).map(
        (el) => `${el.getAttribute('data-consent-switch')}:${el.getAttribute('aria-checked')}`,
      ),
    );
    check(
      both.join() === 'ads:false,stats:false',
      'umami: Advertising and Audience measurement each have a switch, both off by default',
      both.join(),
    );
    await s.page.click('[data-consent-switch="stats"]');
    await s.page.click('[data-consent-view="2"] [data-consent-confirm]');
    await sleep(600);
    sent = await calls();
    st = await state(s.page);
    check(
      st.stored === 'stats' &&
        sent.includes('pageview') &&
        sent.includes('consent-manage-opened') &&
        sent.includes('consent-confirm-choices') &&
        st.frames === 0 &&
        s.external.length === 0 &&
        st.house >= 1,
      'umami: measurement on, advertising off: the page view is counted, no ad loads, house banners show',
      JSON.stringify({ stored: st.stored, sent, frames: st.frames, house: st.house }),
    );
    await s.close();
    server.close();
  }

  console.log('\n▶ consent: mode none');
  {
    const { server, base } = await serveDir(noPromptDir);
    const s = await from(base, 'DE');
    const st = await state(s.page);
    check(
      !st.open && st.frames > 0 && st.settings === 1,
      'none, visitor in Germany: no pop-up, ads load, "Cookie settings" is still there',
      JSON.stringify({ open: st.open, frames: st.frames }),
    );
    await s.close();
    server.close();
  }
}

async function browserChecks(chrome: string) {
  const server = await serve(adsterraDir);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox'],
  });
  const ARTICLE = `${origin}/bosses/emberfang`;
  const HOME = `${origin}/`;
  const COMPONENT = `${origin}/guides/ads-check-rendered-words`;
  const LONG = `${origin}/guides/ads-check-long-article`;
  const DESKTOP = { width: 1280, height: 900 };
  const WIDE = { width: 1760, height: 1000 };
  const PHONE = { width: 390, height: 844 };

  /** A storage-isolated page whose visitor already accepted the cookie banner. */
  const returning = async (viewport: { width: number; height: number }, mobile = false) => {
    const s = await open(browser, viewport, mobile);
    await s.page.goto(`${origin}/privacy-policy`, { waitUntil: 'networkidle0' });
    await s.page.evaluate(() => localStorage.setItem('aw-cookie-consent', 'accepted'));
    return s;
  };
  const visit = async (s: Session, url: string) => {
    // Every ad request is blocked here, so each page ends in "no fill". Forget that, so
    // the next page is judged on its own (the pause itself is checked further down).
    await s.page.evaluate(() => sessionStorage.removeItem('aw-nofill'));
    await s.page.goto(url, { waitUntil: 'networkidle0' });
    await scrollThrough(s.page);
    await s.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await sleep(300);
  };

  try {
    for (const [name, url] of [
      ['article', ARTICLE],
      ['home', HOME],
    ] as const) {
      console.log(`\n▶ browser: first visit, no choice made (desktop, ${name})`);
      const s = await open(browser, DESKTOP);
      await s.page.goto(url, { waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const snap = await snapshot(s.page);
      check(
        s.external.length === 0,
        `no consent, ${name}: no request to any outside host`,
        s.external.join(', '),
      );
      check(
        snap.allFrames === 0 && snap.visibleSlots === 0,
        `no consent, ${name}: no iframe, no visible ad box`,
        JSON.stringify(snap),
      );
      check(snap.banner, `no consent, ${name}: cookie banner is showing`);
      await s.close();
    }

    console.log('\n▶ browser: decline (desktop)');
    {
      const s = await open(browser, DESKTOP);
      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      await refuse(s.page);
      await scrollThrough(s.page);
      await s.page.reload({ waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const snap = await snapshot(s.page);
      check(
        s.external.length === 0,
        'declined: no request to any outside host, also after reload',
        s.external.join(', '),
      );
      const houseShown = await s.page.evaluate(
        () =>
          Array.from(document.querySelectorAll('.aw-ad')).filter(
            (el) => el.getClientRects().length > 0,
          ).length ===
          Array.from(document.querySelectorAll('.aw-house')).filter(
            (el) => el.getClientRects().length > 0,
          ).length,
      );
      check(
        snap.allFrames === 0 && houseShown,
        'declined: no iframe, no empty ad box (every slot shown holds a house banner)',
      );
      await s.close();
    }

    console.log('\n▶ browser: accept, then scroll (desktop)');
    {
      const s = await open(browser, DESKTOP);
      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      check(s.external.length === 0, 'before Accept: no request to any outside host');
      await s.page.click('[data-consent-accept]');
      await sleep(500);
      let snap = await snapshot(s.page);
      const far = ['end-of-article', 'article-end', 'sidebar-2', 'sidebar-3', 'sidebar-4'];
      check(
        snap.loaded.includes('top-banner') && far.every((n) => !snap.loaded.includes(n)),
        'accepted, still at the top: the banner under the header loads, units further down wait (lazy)',
        snap.loaded.join(),
      );
      await scrollThrough(s.page);
      snap = await snapshot(s.page);
      check(
        ['top-banner', 'in-content', 'end-of-article', 'article-end', 'sidebar'].every((n) =>
          snap.loaded.includes(n),
        ),
        'accepted: desktop loads the top banner, in-content, end-of-article, 468x60 and the sidebar',
        snap.loaded.join(),
      );
      check(
        !snap.loaded.some((n) => n.startsWith('rail-') || n === 'top-banner-mobile'),
        'accepted: at 1280px no side rail and no phone banner loads',
        snap.loaded.join(),
      );
      check(
        snap.allFrames <= 12,
        'accepted: ad iframes stay under the loader limit',
        String(snap.allFrames),
      );
      check(snap.sandboxed, 'accepted: every ad iframe is sandboxed');
      check(
        snap.sizes.every((x) => x.split('=')[0] === x.split('=')[1]) &&
          ['300x250=300x250', '728x90=728x90', '160x300=160x300', '468x60=468x60'].every((x) =>
            snap.sizes.includes(x),
          ),
        'accepted: each iframe is exactly the reserved box',
        snap.sizes.join(' '),
      );
      check(
        s.external.length > 0 &&
          [...AD_HOSTS].every((h) => s.external.includes(h)) &&
          s.external.every((h) => AD_HOSTS.has(h)),
        'accepted: outside requests go to the hosts in the configured script URLs, and nowhere else',
        [...new Set(s.external)].join(', '),
      );
      await s.close();
    }

    console.log('\n▶ browser: layout, article (desktop 1280)');
    {
      const s = await returning(DESKTOP);
      await visit(s, ARTICLE);
      const l = await layout(s.page);
      check(
        !!l.top &&
          !!l.header &&
          !!l.main &&
          l.top.top >= l.header.bottom &&
          l.top.bottom <= l.main.top,
        'top banner sits between the header and the page body',
        JSON.stringify({ header: l.header, top: l.top, main: l.main }),
      );
      check(!l.railLeft && !l.railRight, 'rails are hidden at 1280px');
      check(
        !!l.article && !!l.column && l.column.bottom <= l.article.bottom + 1,
        'sidebar stack does not make the page longer than the article',
        JSON.stringify({ article: l.article, column: l.column }),
      );
      check(
        l.sidebar.length >= 1 &&
          l.sidebar.every((r, i) => i === 0 || r.top >= l.sidebar[i - 1].bottom) &&
          l.sidebar.every((r) => !!l.column && r.bottom <= l.column.bottom + 1),
        'sidebar units stack down the column without overlapping',
        JSON.stringify(l.sidebar),
      );
      check(
        l.inContentCount === 1 && !!l.inContent && l.h2Before === 1,
        'one in-content unit on this article, after the opening section; late slots removed',
        JSON.stringify({ count: l.inContentCount, h2Before: l.h2Before }),
      );
      await s.close();
    }

    for (const [name, viewport, mobile, slotName, barHeight] of [
      ['desktop', DESKTOP, false, 'sticky-bottom', 119],
      ['mobile', PHONE, true, 'sticky-bottom-mobile', 79],
    ] as const) {
      console.log(`\n▶ browser: bottom sticky banner (${name})`);
      const s = await returning(viewport, mobile);
      await visit(s, ARTICLE);
      const bar = () =>
        s.page.evaluate(() => {
          const el = document.getElementById('aw-sticky');
          const r = el?.getBoundingClientRect();
          const space = document.querySelector('.aw-sticky-space')?.getBoundingClientRect();
          const close = document.querySelector('[data-aw-sticky-close]')?.getBoundingClientRect();
          const footer = document.querySelector('footer')?.getBoundingClientRect();
          return {
            shown: !!el && el.getClientRects().length > 0,
            position: el ? getComputedStyle(el).position : '',
            top: Math.round(r?.top ?? 0),
            bottom: Math.round(r?.bottom ?? 0),
            closeTop: Math.round(close?.top ?? 0),
            closeSize: [Math.round(close?.width ?? 0), Math.round(close?.height ?? 0)],
            space: Math.round(space?.height ?? 0),
            footerBelowSpace: !!footer && !!space && footer.bottom <= space.top + 1,
            screen: window.innerHeight,
            scrollWidth: document.documentElement.scrollWidth,
            width: window.innerWidth,
            cls: (window as unknown as { __cls: number }).__cls,
          };
        });
      let snap = await snapshot(s.page);
      let b = await bar();
      check(
        snap.loaded.includes(slotName) &&
          !snap.loaded.includes(mobile ? 'sticky-bottom' : 'sticky-bottom-mobile'),
        `${name}: the bottom sticky unit loads, and only the one for this screen`,
        snap.loaded.join(),
      );
      check(
        b.shown && b.position === 'fixed' && b.top >= b.screen && b.closeTop >= b.screen,
        `${name}: until its unit draws, the bar (and its close button) stays off screen`,
        JSON.stringify(b),
      );
      // Ad requests are blocked here, so nothing draws. Put a creative-sized element in
      // the frame, as a filled unit would, and the loader must bring the bar in.
      await s.page.evaluate((n) => {
        const frame = document.querySelector<HTMLIFrameElement>(`[data-aw-ad="${n}"] iframe`);
        const img = frame?.contentDocument?.createElement('div');
        if (!frame || !img) return;
        img.style.cssText = 'width:300px;height:50px;background:#888';
        frame.contentDocument!.body.appendChild(img);
      }, slotName);
      await sleep(1200);
      b = await bar();
      check(
        b.bottom === b.screen && b.screen - b.top === barHeight && b.space === barHeight,
        `${name}: once drawn, the bar sits on the bottom edge (${barHeight}px) with the same space kept after the footer`,
        JSON.stringify(b),
      );
      check(
        b.footerBelowSpace && b.scrollWidth <= b.width && b.cls === 0,
        `${name}: the bar covers no footer content, adds no sideways scroll and shifts nothing (CLS 0)`,
        JSON.stringify(b),
      );
      check(
        b.closeSize[0] >= 28 && b.closeSize[1] >= 28 && b.closeTop < b.top,
        `${name}: the close button sits above the bar, not over the ad`,
        JSON.stringify(b),
      );
      await s.page.click('[data-aw-sticky-close]');
      await sleep(200);
      b = await bar();
      check(
        !b.shown && b.space === 0,
        `${name}: closing removes the bar and its space`,
        JSON.stringify(b),
      );
      await s.page.evaluate(() => sessionStorage.removeItem('aw-nofill'));
      await s.page.goto(HOME, { waitUntil: 'networkidle0' });
      await sleep(300);
      snap = await snapshot(s.page);
      b = await bar();
      check(
        !b.shown && !snap.loaded.some((n) => n.startsWith('sticky-bottom')),
        `${name}: once closed, the next page in the same session shows no bar and loads no unit for it`,
        snap.loaded.join(),
      );
      await s.close();
    }

    console.log('\n▶ browser: layout, side rails (desktop 1760)');
    {
      const s = await returning(WIDE);
      await visit(s, ARTICLE);
      const l = await layout(s.page);
      const snap = await snapshot(s.page);
      check(
        snap.loaded.includes('rail-left') && snap.loaded.includes('rail-right'),
        'wide screen: both rails load (one 160x600 key, two frames)',
        snap.loaded.join(),
      );
      check(
        !!l.railLeft &&
          !!l.railRight &&
          !!l.main &&
          l.railLeft.right <= l.main.left &&
          l.railRight.left >= l.main.right,
        'wide screen: rails sit outside the content column, never over it',
        JSON.stringify({ left: l.railLeft, main: l.main, right: l.railRight }),
      );
      check(
        !!l.railLeft && l.railLeft.left >= 0 && !!l.railRight && l.railRight.right <= WIDE.width,
        'wide screen: rails are fully on screen',
      );
      await s.close();
    }

    for (const [name, viewport, mobile] of [
      ['desktop', DESKTOP, false],
      ['mobile', PHONE, true],
    ] as const) {
      console.log(`\n▶ browser: in-content units, ${name}`);
      const s = await returning(viewport, mobile);
      await visit(s, COMPONENT);
      let l = await layout(s.page);
      check(
        l.inContentCount === 2 && l.h2Before === 1,
        `${name}, component page: first in-content unit placed after the opening section`,
        JSON.stringify({ count: l.inContentCount, h2Before: l.h2Before }),
      );
      check(
        !!l.inContent && !!l.inContent2 && l.inContent2.top - l.inContent.bottom >= l.screen,
        `${name}, component page: second in-content unit at least a screen below the first`,
        JSON.stringify({ first: l.inContent, second: l.inContent2, screen: l.screen }),
      );
      check(
        (await snapshot(s.page)).cls === 0,
        `${name}, component page: placing the units in the browser shifts nothing (CLS 0)`,
        (
          await s.page.evaluate(() => (window as unknown as { __clsSrc?: string[] }).__clsSrc ?? [])
        ).join('; '),
      );
      if (!mobile) {
        check(
          !!l.article &&
            !!l.column &&
            l.column.bottom <= l.article.bottom + 1 &&
            l.sidebar.length >= 2,
          'desktop, component page: a long page keeps more of the sidebar stack, still no longer than the article',
          JSON.stringify({ units: l.sidebar.length, article: l.article, column: l.column }),
        );
      }
      await visit(s, LONG);
      l = await layout(s.page);
      check(
        l.inContentCount === 2 &&
          !!l.inContent &&
          !!l.inContent2 &&
          l.inContent2.top - l.inContent.bottom >= l.screen,
        `${name}, long article: the two build-time in-content units are at least a screen apart`,
        JSON.stringify({ first: l.inContent, second: l.inContent2, screen: l.screen }),
      );
      await s.close();
    }

    for (const [name, viewport, mobile, expected, absent] of [
      [
        'desktop',
        DESKTOP,
        false,
        ['top-banner', 'in-content', 'end-of-article', 'article-end', 'sidebar'],
        ['top-banner-mobile', 'rail-left', 'rail-right'],
      ],
      [
        'mobile',
        PHONE,
        true,
        ['top-banner-mobile', 'in-content', 'end-of-article'],
        ['top-banner', 'article-end', 'sidebar', 'rail-left', 'rail-right'],
      ],
    ] as const) {
      console.log(`\n▶ browser: returning visitor who accepted (${name})`);
      const s = await returning(viewport, mobile);
      await s.page.reload({ waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const legal = await snapshot(s.page);
      check(
        legal.allFrames === 0 && legal.visibleSlots === 0 && s.external.length === 0,
        `${name}: legal page loads no ad even with consent`,
        JSON.stringify({ frames: legal.allFrames, external: s.external }),
      );

      await s.page.goto(`${origin}/this-page-does-not-exist`, { waitUntil: 'networkidle0' });
      const missing = await snapshot(s.page);
      check(
        missing.allFrames === 0 && missing.visibleSlots === 0,
        `${name}: a missing page shows no ad`,
      );

      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      const first = await snapshot(s.page);
      check(!first.banner, `${name}: no cookie banner for a returning visitor`);
      await scrollThrough(s.page);
      await s.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await sleep(300);
      const snap = await snapshot(s.page);
      check(
        expected.every((n) => snap.loaded.includes(n)) &&
          absent.every((n) => !snap.loaded.includes(n)),
        `${name}: loads ${expected.join(', ')}`,
        snap.loaded.join(),
      );
      check(
        snap.cls === 0,
        `${name}: layout shift (CLS) is 0 through load and a full scroll`,
        String(snap.cls),
      );

      // Every ad request is blocked in this check, so no unit can fill: after
      // the no-fill wait each slot must be invisible, with no shift.
      await sleep(5600);
      const after = await s.page.evaluate(() => ({
        visibleSlots: Array.from(document.querySelectorAll<HTMLElement>('.aw-ad')).filter(
          (el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== 'hidden',
        ).length,
        cls: (window as unknown as { __cls: number }).__cls,
      }));
      check(
        after.visibleSlots === 0 && after.cls === 0,
        `${name}: units that do not fill turn invisible without moving the page`,
        JSON.stringify(after),
      );

      await s.page.reload({ waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const before = s.external.length;
      const paused = await snapshot(s.page);
      check(
        paused.visibleSlots === 0 && paused.allFrames === 0 && s.external.length === before,
        `${name}: after a page where nothing filled, the next page shows no slot and requests nothing`,
        JSON.stringify({ slots: paused.visibleSlots, frames: paused.allFrames }),
      );

      await visit(s, HOME);
      const home = await snapshot(s.page);
      const homeLayout = await layout(s.page);
      check(
        home.loaded.includes(mobile ? 'top-banner-mobile' : 'top-banner') &&
          home.loaded.includes('home-sidebar'),
        `${name}: home page loads the top banner and its sidebar unit`,
        home.loaded.join(),
      );
      check(
        !!homeLayout.top &&
          !!homeLayout.header &&
          !!homeLayout.main &&
          homeLayout.top.top >= homeLayout.header.bottom &&
          homeLayout.top.bottom <= homeLayout.main.top,
        `${name}: home page banner sits between the header and the body`,
      );
      check(home.cls === 0, `${name}: home page layout shift (CLS) is 0`, String(home.cls));
      await s.close();
    }

    await consentChecks(browser, origin);
  } finally {
    await browser.close();
    server.close();
  }
}

const chrome = findChrome();
if (chrome) {
  await browserChecks(chrome);
} else if (process.env.CI) {
  failures.push('Chrome not found in CI (set CHROME_PATH) — the consent checks did not run');
} else {
  console.log(
    '\n⚠ Chrome not found (set CHROME_PATH): browser checks SKIPPED — the consent gate was not verified.',
  );
}

fs.rmSync(TMP, { recursive: true, force: true });

console.log(`\n${passed} passed, ${failures.length} failed`);
if (failures.length > 0) {
  console.error('❌ check-ads failed:');
  for (const f of failures) console.error(`   - ${f}`);
  process.exit(1);
}
console.log('✅ check-ads passed');
