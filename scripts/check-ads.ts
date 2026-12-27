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
 *   adsterra  → slots with label + reserved size on articles; none on legal
 *               pages, 404, lists, home or thin articles; at most 3 units per
 *               viewport; Privacy page and cookie banner name Adsterra
 *   both ad providers → a page built from components (short MDX source,
 *               300+ rendered words) still gets its slots
 *   adsense   (Adsterra keys still set) → AdSense units; zero Adsterra
 *               leftovers in any HTML or JS file (switching is one env change)
 *
 * Part 2 — opens the adsterra build in headless Chrome:
 *   no consent / declined → no request to any ad host (or any other outside
 *                           host except video thumbnails), no visible slot
 *   accepted              → nothing loads until a slot is near the viewport;
 *                           then at most 3 sandboxed iframes, each exactly
 *                           the reserved size
 *   returning visitor     → layout shift (CLS) is 0 on desktop and mobile;
 *                           a unit that does not fill turns invisible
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
};
const AD_HOSTS = new Set(Object.values(ADSTERRA_KEYS).map((u) => new URL(u).hostname));
/** Outside hosts the demo content itself uses (YouTube thumbnails of the Video component). */
const CONTENT_HOSTS = new Set(['i.ytimg.com']);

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

// Fixture: an article whose MDX source is far under 300 words but whose
// RENDERED page is well over it, because its content comes from a component
// (the shape of a data-table page on a real wiki). It must get ad slots — the
// 300-word rule measures the page, not the source. The two files exist only
// while this script runs and are removed again on every kind of exit.
const FIXTURE_COMPONENT = path.join(ROOT, 'src/components/mdx/AdsCheckFixtureWords.astro');
const FIXTURE_ARTICLE = path.join(ROOT, 'src/content/wiki/en/guides/ads-check-rendered-words.mdx');
const COMPONENT_ARTICLE = 'guides/ads-check-rendered-words/index.html';
function removeFixture() {
  fs.rmSync(FIXTURE_COMPONENT, { force: true });
  fs.rmSync(FIXTURE_ARTICLE, { force: true });
}
process.on('exit', removeFixture);
process.on('SIGINT', () => process.exit(130));
process.on('SIGTERM', () => process.exit(143));
fs.writeFileSync(
  FIXTURE_COMPONENT,
  `---
// Written by scripts/check-ads.ts for the length of one run. Safe to delete.
const rows = Array.from({ length: 80 }, (_, i) => i + 1);
---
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

## First table

<Words />

## Second table

<Words />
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
    'aw-sticky-on',
    'aw-ad-anchor',
    'atOptions',
  ].join('|'),
  'i',
);
const ADSENSE_TRACE = /adsbygoogle|googlesyndication/i;
const SLOT_RE = /data-aw-ad="([a-z-]+)"/g;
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
  check(!read(noneDir, LONG_ARTICLE).includes('id="cookie-consent"'), 'none: no cookie banner');
  check(
    !/Adsterra/.test(read(noneDir, 'privacy-policy/index.html')),
    'none: Privacy page does not mention Adsterra',
  );
}

// adsterra
const adsterraDir = build('adsterra', { PUBLIC_AD_PROVIDER: 'adsterra' });
{
  const article = read(adsterraDir, LONG_ARTICLE);
  const slots = [...article.matchAll(SLOT_RE)].map((m) => m[1]).sort();
  check(
    slots.join() === 'end-of-article,in-content,mobile-banner,sticky',
    'adsterra: long article has in-content, end-of-article, sticky and mobile-banner slots',
    slots.join(),
  );
  // Per viewport: sticky is desktop-only, mobile-banner is mobile-only.
  const desktop = slots.filter((s) => s !== 'mobile-banner').length;
  const mobile = slots.filter((s) => s !== 'sticky').length;
  check(
    desktop <= 3 && mobile <= 3,
    'adsterra: at most 3 units per viewport',
    `${desktop}/${mobile}`,
  );
  check(
    /data-aw-ad="mobile-banner"/.test(article) && /aw-ad not-prose[^"]*md:hidden/.test(article),
    'adsterra: 320x50 is mobile-only',
  );
  check(
    /class="hidden md:block">\s*<div id="sticky-banner"[^>]*hidden/.test(article),
    'adsterra: sticky is desktop-only and starts hidden',
  );

  const boxes = [
    ...article.matchAll(/<div class="[^"]*" style="([^"]*)" data-aw-ad-box[^>]*>/g),
  ].map((m) => m[1]);
  check(
    boxes.length === 4 &&
      boxes.includes('width:300px;height:250px') &&
      boxes.includes('width:728px;height:90px') &&
      boxes.includes('width:320px;height:50px') &&
      boxes.some((s) => /--aw-ad-h:\d+px;--aw-ad-h-md:\d+px/.test(s)) &&
      /\.aw-ad-native\{height:var\(--aw-ad-h\)\}/.test(article),
    'adsterra: every slot reserves its size in the HTML',
    boxes.join(' | '),
  );
  const srcs = [...article.matchAll(/data-src="([^"]*)"/g)].map((m) => m[1]).sort();
  check(
    srcs.join() === Object.values(ADSTERRA_KEYS).sort().join() &&
      (article.match(new RegExp(`data-key="${KEY}"`, 'g')) ?? []).length === 4,
    'adsterra: each slot carries its script URL unchanged, key taken from the last path segment',
    srcs.join(' '),
  );
  const labels = (article.match(/>Advertisement<\/span>/g) ?? []).length;
  check(labels === 4, 'adsterra: every slot carries the "Advertisement" label', String(labels));
  check(
    /html:not\(\.aw-ads-on\) \.aw-ad\{display:none!important\}/.test(article),
    'adsterra: slots are hidden until consent',
  );
  check(
    !/<script[^>]+src="https?:\/\/(?!ads-check\.example)/.test(article) &&
      !/<iframe/.test(article.replace(/<script[\s\S]*?<\/script>/g, '')),
    'adsterra: no external script tag and no iframe in the static HTML',
  );

  // Order on the page: quick answer card → … → in-content → end of article.
  const quick = article.indexOf('data-summary-text');
  const firstH2 = article.indexOf('<h2');
  const inContent = article.indexOf('data-aw-ad="in-content"');
  const end = article.indexOf('data-aw-ad="end-of-article"');
  check(
    quick > 0 && quick < firstH2 && firstH2 < inContent && inContent < end,
    'adsterra: in-flow slots sit below the quick answer and the first section',
  );

  const legalWithSlots = [...LEGAL, ...LEGAL.map((l) => `ja/${l}`)].filter((l) =>
    /data-aw-ad=/.test(read(adsterraDir, `${l}/index.html`)),
  );
  check(
    legalWithSlots.length === 0,
    'adsterra: legal pages (all locales) have no slots',
    legalWithSlots.join(', '),
  );
  check(!/data-aw-ad=/.test(read(adsterraDir, '404.html')), 'adsterra: 404 page has no slots');
  check(!/data-aw-ad=/.test(read(adsterraDir, 'index.html')), 'adsterra: home page has no slots');
  check(
    !/data-aw-ad=/.test(read(adsterraDir, 'bosses/index.html')),
    'adsterra: list page has no slots',
  );
  check(
    !/data-aw-ad=/.test(read(adsterraDir, THIN_ARTICLE)),
    'adsterra: article under ~300 words has no slots',
  );
  const componentPage = read(adsterraDir, COMPONENT_ARTICLE);
  const componentSlots = [...componentPage.matchAll(/data-aw-ad="([a-z-]+)"/g)].map((m) => m[1]);
  check(
    ['in-content', 'end-of-article', 'sticky', 'mobile-banner'].every((s) =>
      componentSlots.includes(s),
    ),
    'adsterra: component-built article (short source, 300+ rendered words) gets its slots',
    componentSlots.join(',') || 'no slots',
  );

  const privacy = read(adsterraDir, 'privacy-policy/index.html');
  check(
    /Advertising partner: Adsterra/.test(privacy) && /adsterra\.com\/privacy-policy/.test(privacy),
    'adsterra: Privacy page names Adsterra',
  );
  check(
    /id="cookie-consent"[\s\S]*?ads served by Adsterra/.test(article),
    'adsterra: cookie banner names Adsterra',
  );
  const ja = read(adsterraDir, 'ja/bosses/emberfang/index.html');
  check(
    /id="cookie-consent"[\s\S]*?Adsterra/.test(ja) && />広告<\/span>/.test(ja),
    'adsterra: ja banner names Adsterra, label is localized',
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

interface Session {
  page: Page;
  external: string[];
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
  await page.setRequestInterception(true);
  page.on('request', (req) => {
    const u = new URL(req.url());
    if (u.protocol === 'data:' || u.protocol === 'about:' || u.hostname === '127.0.0.1') {
      void req.continue();
      return;
    }
    // Site content that is not advertising (video thumbnails) is blocked but not counted.
    if (!CONTENT_HOSTS.has(u.hostname)) external.push(u.hostname);
    void req.abort();
  });
  // Layout shift, as Chrome reports it. One shift is left out: the site
  // header's right-hand cluster can repaint once during the first ~50ms of
  // parsing. It happens with ads OFF too (measured on the `none` build), so
  // it is not an ad effect and would only make this check flaky.
  await page.evaluateOnNewDocument(() => {
    (window as unknown as { __cls: number }).__cls = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as Array<
        PerformanceEntry & {
          value: number;
          hadRecentInput: boolean;
          sources: Array<{ node: Node | null }>;
        }
      >) {
        if (e.hadRecentInput) continue;
        const headerOnly =
          e.sources.length > 0 &&
          e.sources.every((s) => s.node instanceof Element && !!s.node.closest('header'));
        if (!headerOnly) (window as unknown as { __cls: number }).__cls += e.value;
      }
    }).observe({ type: 'layout-shift', buffered: true });
  });
  return { page, external, close: () => context.close() };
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
    return {
      visibleSlots: Array.from(document.querySelectorAll('.aw-ad')).filter(
        (el) => el.getClientRects().length > 0,
      ).length,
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
      stickyShown:
        !!document.getElementById('sticky-banner') &&
        !document.getElementById('sticky-banner')!.hidden,
      cls: (window as unknown as { __cls: number }).__cls,
    };
  });

async function browserChecks(chrome: string) {
  const server = await serve(adsterraDir);
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const browser = await puppeteer.launch({
    executablePath: chrome,
    headless: true,
    args: ['--no-sandbox'],
  });
  const ARTICLE = `${origin}/bosses/emberfang`;
  const DESKTOP = { width: 1280, height: 900 };
  const PHONE = { width: 390, height: 844 };

  try {
    console.log('\n▶ browser: first visit, no choice made (desktop)');
    {
      const s = await open(browser, DESKTOP);
      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const snap = await snapshot(s.page);
      check(
        s.external.length === 0,
        'no consent: no request to any outside host',
        s.external.join(', '),
      );
      check(
        snap.allFrames === 0 && snap.visibleSlots === 0,
        'no consent: no iframe, no visible ad box',
        JSON.stringify(snap),
      );
      check(snap.banner, 'no consent: cookie banner is showing');
      await s.close();
    }

    console.log('\n▶ browser: decline (desktop)');
    {
      const s = await open(browser, DESKTOP);
      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      await s.page.click('[data-consent-decline]');
      await scrollThrough(s.page);
      await s.page.reload({ waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const snap = await snapshot(s.page);
      check(
        s.external.length === 0,
        'declined: no request to any outside host, also after reload',
        s.external.join(', '),
      );
      check(
        snap.allFrames === 0 && snap.visibleSlots === 0,
        'declined: no iframe, no empty ad box',
      );
      await s.close();
    }

    console.log('\n▶ browser: accept, then scroll (desktop)');
    {
      const s = await open(browser, DESKTOP);
      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      await s.page.click('[data-consent-accept]');
      await sleep(500);
      let snap = await snapshot(s.page);
      check(
        s.external.length === 0 && snap.loaded.length === 0 && !snap.stickyShown,
        'accepted, still at the top: nothing loaded yet (lazy), sticky not shown on the first screen',
        JSON.stringify({ external: s.external, loaded: snap.loaded, sticky: snap.stickyShown }),
      );
      await scrollThrough(s.page);
      snap = await snapshot(s.page);
      check(
        snap.loaded.join() === 'end-of-article,in-content,sticky',
        'accepted: desktop loads in-content, end-of-article and sticky (3 units)',
        snap.loaded.join(),
      );
      check(snap.allFrames <= 3, 'accepted: never more than 3 ad iframes', String(snap.allFrames));
      check(snap.sandboxed, 'accepted: every ad iframe is sandboxed');
      check(
        snap.sizes.every((x) => x.split('=')[0] === x.split('=')[1]) &&
          snap.sizes.includes('300x250=300x250') &&
          snap.sizes.includes('728x90=728x90'),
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
      check(
        snap.stickyShown,
        'accepted: sticky bar appears after scrolling past the first-screen cards',
      );
      await s.close();
    }

    for (const [name, viewport, mobile, expected] of [
      ['desktop', DESKTOP, false, 'end-of-article,in-content,sticky'],
      ['mobile', PHONE, true, 'end-of-article,in-content,mobile-banner'],
    ] as const) {
      console.log(`\n▶ browser: returning visitor who accepted (${name})`);
      const s = await open(browser, viewport, mobile);
      await s.page.goto(`${origin}/privacy-policy`, { waitUntil: 'networkidle0' });
      await s.page.evaluate(() => localStorage.setItem('aw-cookie-consent', 'accepted'));
      await s.page.reload({ waitUntil: 'networkidle0' });
      await scrollThrough(s.page);
      const legal = await snapshot(s.page);
      check(
        legal.allFrames === 0 && legal.visibleSlots === 0 && s.external.length === 0,
        `${name}: legal page loads no ad even with consent`,
        JSON.stringify({ frames: legal.allFrames, external: s.external }),
      );

      await s.page.goto(ARTICLE, { waitUntil: 'networkidle0' });
      const first = await snapshot(s.page);
      check(!first.banner, `${name}: no cookie banner for a returning visitor`);
      await scrollThrough(s.page);
      await s.page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
      await sleep(300);
      const snap = await snapshot(s.page);
      check(snap.loaded.join() === expected, `${name}: loads ${expected}`, snap.loaded.join());
      check(snap.allFrames <= 3, `${name}: never more than 3 ad iframes`, String(snap.allFrames));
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
      await s.close();
    }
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
