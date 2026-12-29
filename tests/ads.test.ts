/**
 * Ad provider switch + placement policy (src/lib/ads.ts, src/lib/ad-loader.ts).
 *
 * The rendered-HTML and real-browser checks (no ad markup when off, reserved
 * height, legal pages, no ad-host request before consent) live in
 * scripts/check-ads.ts — this file covers the pure rules they rest on.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as path from 'node:path';
import {
  MAX_IN_CONTENT_UNITS,
  MIN_AD_PAGE_WORDS,
  SIDEBAR_STACK_MAX,
  adsEnabled,
  countHtmlWords,
  countWords,
  parseAdsterraValue,
  planArticleAds,
  planPageAds,
  resolveAdConfig,
  sidebarStack,
} from '~/lib/ads';
import { AD_SANDBOX, MAX_AD_FRAMES, buildAdDocument } from '~/lib/ad-loader';
import {
  rehypeAdAnchor,
  AD_ANCHOR_TAG,
  MIN_WORDS_AFTER,
  SECOND_UNIT_GAP_WORDS,
} from '~/lib/rehype-ad-anchor';

const KEY = '0123456789abcdef0123456789abcdef';
// Shaped like real dashboard snippets: host, a path prefix, key last. Hosts are made up.
const NATIVE_URL = `https://ads-one.example/21/${KEY}`;
const BANNER_URL = `https://ads-one.example/22/${KEY}`;
const ADSTERRA_KEYS = {
  PUBLIC_ADSTERRA_NATIVE: NATIVE_URL,
  PUBLIC_ADSTERRA_300x250: BANNER_URL,
  PUBLIC_ADSTERRA_728x90: BANNER_URL,
  PUBLIC_ADSTERRA_320x50: BANNER_URL,
  PUBLIC_ADSTERRA_160x600: BANNER_URL,
  PUBLIC_ADSTERRA_160x300: BANNER_URL,
  PUBLIC_ADSTERRA_468x60: BANNER_URL,
};
const ADSENSE_KEYS = {
  PUBLIC_ADSENSE_CLIENT: 'ca-pub-0000000000000000',
  PUBLIC_ADSENSE_SLOT_STICKY: '1111111111',
  PUBLIC_ADSENSE_SLOT_SIDEBAR: '2222222222',
  PUBLIC_ADSENSE_SLOT_INCONTENT: '3333333333',
};
const LONG = { words: MIN_AD_PAGE_WORDS + 200 };

describe('provider switch', () => {
  it('defaults to none', () => {
    const c = resolveAdConfig({});
    expect(c.provider).toBe('none');
    expect(adsEnabled(c)).toBe(false);
    expect(planArticleAds(c, LONG).enabled).toBe(false);
  });

  it('explicit none wins even when every key is set', () => {
    const c = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'none', ...ADSTERRA_KEYS, ...ADSENSE_KEYS });
    expect(c.provider).toBe('none');
    expect(adsEnabled(c)).toBe(false);
    expect(c.adsterra.units).toEqual({});
  });

  it('keeps pre-switch AdSense sites working (provider unset + client set)', () => {
    const c = resolveAdConfig({ ...ADSENSE_KEYS });
    expect(c.provider).toBe('adsense');
    expect(adsEnabled(c)).toBe(true);
  });

  it('switching adsterra → adsense is one env change and drops every Adsterra unit', () => {
    const both = { ...ADSTERRA_KEYS, ...ADSENSE_KEYS };
    const before = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'adsterra', ...both });
    const after = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'adsense', ...both });
    expect(Object.keys(before.adsterra.units)).toHaveLength(7);
    expect(after.provider).toBe('adsense');
    expect(after.adsterra.units).toEqual({});
    const plan = planArticleAds(after, { ...LONG, sidebarWidth: 224 });
    expect(plan.inContent).toBe(0);
    expect(plan.articleEnd).toBe(false);
    expect(plan.sidebar).toEqual([]);
    expect(plan.endOfArticle).toBe(true);
    expect(plan.sticky).toBe(true);
    expect(planPageAds(after)).toEqual({ topBanner: false, sideRails: false, stickyBottom: false });
  });

  it('adsterra with AdSense keys present never enables AdSense', () => {
    const c = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'adsterra', ...ADSENSE_KEYS });
    expect(c.provider).toBe('adsterra');
    expect(adsEnabled(c)).toBe(false);
  });

  it('an unknown provider name turns ads off and warns', () => {
    const c = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'popads', ...ADSTERRA_KEYS });
    expect(c.provider).toBe('none');
    expect(c.warnings.join(' ')).toContain('PUBLIC_AD_PROVIDER');
  });
});

describe('Adsterra keys', () => {
  it('empty key → no unit', () => {
    expect(parseAdsterraValue('', '300x250').unit).toBeNull();
    expect(parseAdsterraValue(undefined, 'native').unit).toBeNull();
    const c = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      PUBLIC_ADSTERRA_300x250: BANNER_URL,
    });
    expect(Object.keys(c.adsterra.units)).toEqual(['300x250']);
  });

  it('takes the script URL whole: key = last path segment, host = whatever the URL says', () => {
    const { unit } = parseAdsterraValue(BANNER_URL, '728x90');
    expect(unit).toEqual({
      format: '728x90',
      kind: 'banner',
      key: KEY,
      src: BANNER_URL,
      width: 728,
      height: 90,
    });
    expect(parseAdsterraValue(BANNER_URL, '160x600').unit).toMatchObject({
      width: 160,
      height: 600,
    });
    expect(parseAdsterraValue(BANNER_URL, '160x300').unit).toMatchObject({
      width: 160,
      height: 300,
    });
    expect(parseAdsterraValue(BANNER_URL, '468x60').unit).toMatchObject({ width: 468, height: 60 });
    expect(parseAdsterraValue(NATIVE_URL, 'native').unit).toEqual({
      format: 'native',
      kind: 'native',
      key: KEY,
      src: NATIVE_URL,
    });
  });

  it('assumes nothing about host or path', () => {
    for (const [value, src] of [
      [`https://other-host.example/${KEY}`, `https://other-host.example/${KEY}`],
      [`//cdn.ads.other.example/a/b/c/${KEY}`, `https://cdn.ads.other.example/a/b/c/${KEY}`],
      [`http://ADS.Example/22/${KEY}`, `https://ads.example/22/${KEY}`],
      // older snippet shape: key before the file name
      [`//pl1.old.example/${KEY}/invoke.js`, `https://pl1.old.example/${KEY}/invoke.js`],
    ]) {
      const { unit } = parseAdsterraValue(value, '300x250');
      expect(unit?.src, value).toBe(src);
      expect(unit?.key, value).toBe(KEY);
    }
  });

  it('a bare key is not enough: nothing rendered, with a warning', () => {
    for (const format of ['native', '300x250'] as const) {
      const r = parseAdsterraValue(KEY, format);
      expect(r.unit).toBeNull();
      expect(r.warning).toContain('whole script URL');
    }
  });

  it('rejects anything that is not a plain script URL', () => {
    for (const bad of [
      '<script>alert(1)</script>',
      `${BANNER_URL}"><script>`,
      `${BANNER_URL}?x=1`,
      `${BANNER_URL}#x`,
      `${BANNER_URL}/`,
      `https://user:pw@ads.example/22/${KEY}`,
      `https://ads.example:8443/22/${KEY}`,
      `https://ads.example/22/${KEY}/other.js`,
      'https://ads.example/22/short',
      `https://localhost/22/${KEY}`,
      'javascript:alert(1)',
    ]) {
      const r = parseAdsterraValue(bad, '300x250');
      expect(r.unit, bad).toBeNull();
      expect(r.warning, bad).toBeTruthy();
    }
  });
});

describe('page policy', () => {
  const adsterra = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'adsterra', ...ADSTERRA_KEYS });

  it('the bottom sticky banner is on by default and one env value switches it off', () => {
    const off = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      ...ADSTERRA_KEYS,
      PUBLIC_AD_STICKY_BOTTOM: 'off',
    });
    expect(planPageAds(off)).toEqual({ topBanner: true, sideRails: true, stickyBottom: false });
    expect(planPageAds(adsterra).stickyBottom).toBe(true);
    expect(planPageAds(adsterra, { adFree: true }).stickyBottom).toBe(false);
  });

  it('pages under the word minimum get no units', () => {
    expect(planArticleAds(adsterra, { words: MIN_AD_PAGE_WORDS - 1 }).enabled).toBe(false);
    expect(planArticleAds(adsterra, { words: MIN_AD_PAGE_WORDS }).enabled).toBe(true);
  });

  it('every page but an ad-free one carries the top banner and the side rails', () => {
    expect(planPageAds(adsterra)).toEqual({ topBanner: true, sideRails: true, stickyBottom: true });
    expect(planPageAds(adsterra, { adFree: true })).toEqual({ topBanner: false, sideRails: false, stickyBottom: false });
    expect(planPageAds(resolveAdConfig({ PUBLIC_AD_PROVIDER: 'none', ...ADSTERRA_KEYS }))).toEqual({
      topBanner: false,
      sideRails: false,
      stickyBottom: false,
    });
  });

  it('top banner needs one of its two keys, rails need the 160x600 key', () => {
    const phoneOnly = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      PUBLIC_ADSTERRA_320x50: BANNER_URL,
    });
    expect(planPageAds(phoneOnly)).toEqual({ topBanner: true, sideRails: false, stickyBottom: true });
  });

  it('a thin article still carries the page-level units, but none of its own', () => {
    const thin = planArticleAds(adsterra, { words: MIN_AD_PAGE_WORDS - 1, sidebarWidth: 224 });
    expect(thin).toMatchObject({ enabled: false, inContent: 0, sidebar: [] });
    expect(planPageAds(adsterra).topBanner).toBe(true);
  });

  it('article units: two in-content at most, native and 468x60 at the end, a sidebar stack', () => {
    const plan = planArticleAds(adsterra, { ...LONG, sidebarWidth: 224 });
    expect(plan).toMatchObject({
      enabled: true,
      inContent: MAX_IN_CONTENT_UNITS,
      endOfArticle: true,
      articleEnd: true,
      sticky: false,
    });
    expect(plan.sidebar).toEqual(['160x300', '160x600', '160x300', '160x600']);
  });

  it('sidebar stack: 300x250 in a column of 300px or more, 160-wide units in a narrower one', () => {
    expect(sidebarStack(adsterra, 300)).toEqual(Array(SIDEBAR_STACK_MAX).fill('300x250'));
    expect(sidebarStack(adsterra, 256)).toEqual(['160x300', '160x600', '160x300', '160x600']);
    expect(sidebarStack(adsterra, 256, 2)).toEqual(['160x300', '160x600']);
    const only600 = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      PUBLIC_ADSTERRA_160x600: BANNER_URL,
    });
    expect(sidebarStack(only600, 224)).toEqual(Array(SIDEBAR_STACK_MAX).fill('160x600'));
    // a wide column without the 300x250 key falls back to the narrow units
    expect(sidebarStack(only600, 320)[0]).toBe('160x600');
    const none = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      PUBLIC_ADSTERRA_300x250: BANNER_URL,
    });
    expect(sidebarStack(none, 224)).toEqual([]);
  });

  it('the full layout fits under the loader limit', () => {
    // top banner + 2 rails + sidebar stack + in-content + native + 468x60
    const plan = planArticleAds(adsterra, { ...LONG, sidebarWidth: 224 });
    const frames = 1 + 2 + plan.sidebar.length + plan.inContent + 2;
    expect(frames).toBeLessThanOrEqual(MAX_AD_FRAMES);
  });

  it('a missing key drops only its own unit', () => {
    const c = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      PUBLIC_ADSTERRA_300x250: BANNER_URL,
    });
    const plan = planArticleAds(c, { ...LONG, sidebarWidth: 224 });
    expect(plan).toMatchObject({
      inContent: MAX_IN_CONTENT_UNITS,
      endOfArticle: false,
      articleEnd: false,
      sidebar: [],
      sticky: false,
    });
    expect(planPageAds(c)).toEqual({ topBanner: false, sideRails: false, stickyBottom: false });
  });

  it('counts words: strips MDX syntax, halves CJK characters', () => {
    expect(
      countWords(
        'import X from \'~/x.astro\';\n\n## Hello **big** world\n\n<X a="b" /> [link](/a/b) done',
      ),
    ).toBe(5);
    expect(countWords('あ'.repeat(600), 'ja')).toBe(300);
  });
});

describe('rendered word count', () => {
  it('counts the text a reader sees, not markup, scripts, styles, SVG or entities', () => {
    const html = `
      <h2 id="a">Pet odds</h2>
      <table><tr><th>Pet</th><th>Chance</th></tr><tr><td>Golden&nbsp;Cat</td><td>1 in 500</td></tr></table>
      <script>var ignored = "these words do not count";</script>
      <style>.x{color:red}</style>
      <svg viewBox="0 0 1 1"><title>icon words</title><path d="M0 0"/></svg>
      <p class="note">Updated &amp; checked</p>`;
    // Pet odds | Pet Chance | Golden Cat | 1 in 500 | Updated checked
    expect(countHtmlWords(html)).toBe(11);
  });

  it('a page of component output passes the minimum even when its source would not', () => {
    const source = "import Table from '~/components/Table.astro';\n\n## Odds\n\n<Table />";
    const rendered = `<h2>Odds</h2><table>${'<tr><td>Pet name</td><td>one in five hundred</td></tr>'.repeat(60)}</table>`;
    expect(countWords(source)).toBeLessThan(MIN_AD_PAGE_WORDS);
    expect(countHtmlWords(rendered)).toBeGreaterThanOrEqual(MIN_AD_PAGE_WORDS);
  });

  it('CJK: two characters count as one word', () => {
    expect(countHtmlWords(`<p>${'あ'.repeat(600)}</p>`, 'ja')).toBe(300);
  });
});

describe('ad iframe document', () => {
  it('banner: the dashboard snippet — atOptions, then the script URL as given', () => {
    const html = buildAdDocument({
      kind: 'banner',
      key: KEY,
      src: BANNER_URL,
      width: 300,
      height: 250,
    });
    expect(html).toContain(
      `<script>atOptions = {"key":"${KEY}","format":"iframe","height":250,"width":300,"params":{}};</script>`,
    );
    expect(html).toContain(`<script data-cfasync="false" src="${BANNER_URL}"></script>`);
  });

  it('native: the script URL as given + container div named after the key', () => {
    const html = buildAdDocument({ kind: 'native', key: KEY, src: NATIVE_URL });
    expect(html).toContain(`src="${NATIVE_URL}"></script><div id="container-${KEY}"></div>`);
  });

  it('refuses a src or key that could break out of the markup, or that disagree', () => {
    const doc = (src: string, key = KEY) => buildAdDocument({ kind: 'banner', key, src });
    expect(doc('https://x.example/22/"><script>')).toBe('');
    expect(doc(BANNER_URL, 'a"b')).toBe('');
    expect(doc(BANNER_URL.replace('https:', 'http:'))).toBe('');
    expect(doc(`${BANNER_URL}?a=1`)).toBe('');
    expect(doc(BANNER_URL, 'f'.repeat(32))).toBe('');
  });

  it('sandbox lets clicks through but not self-started top navigation', () => {
    const flags = AD_SANDBOX.split(' ');
    expect(flags).toContain('allow-top-navigation-by-user-activation');
    expect(flags).not.toContain('allow-top-navigation');
    expect(flags).not.toContain('allow-modals');
  });
});

describe('in-content anchors', () => {
  type Node = {
    type: string;
    tagName?: string;
    value?: string;
    properties?: Record<string, unknown>;
    children?: Node[];
  };
  const h2 = (): Node => ({
    type: 'element',
    tagName: 'h2',
    children: [{ type: 'text', value: 'Heading' }],
  });
  const p = (wordCount = 10): Node => ({
    type: 'element',
    tagName: 'p',
    children: [{ type: 'text', value: Array(wordCount).fill('word').join(' ') }],
  });
  const run = (children: Node[]) => {
    const tree = { type: 'root', children: [...children] };
    rehypeAdAnchor()(tree);
    return tree.children.map((n) =>
      n.tagName === AD_ANCHOR_TAG ? `${AD_ANCHOR_TAG}:${n.properties?.n}` : n.tagName,
    );
  };
  const A1 = `${AD_ANCHOR_TAG}:1`;
  const A2 = `${AD_ANCHOR_TAG}:2`;

  it('first unit goes right after the opening section: before the second H2, never the first', () => {
    expect(run([p(), h2(), p(), h2(), p(), h2(), p()])).toEqual([
      'p',
      'h2',
      'p',
      A1,
      'h2',
      'p',
      'h2',
      'p',
    ]);
    expect(run([h2(), p(), h2(), p()])).toEqual(['h2', 'p', A1, 'h2', 'p']);
  });

  it('articles with fewer than two H2s get no anchor', () => {
    expect(run([p(), h2(), p(SECOND_UNIT_GAP_WORDS * 3)])).toEqual(['p', 'h2', 'p']);
  });

  it('long page: a second unit, at least a screen of text after the first', () => {
    const long = SECOND_UNIT_GAP_WORDS;
    // sections of 170 words: the gap is reached at the third heading after the first unit
    const out = run([h2(), p(), h2(), p(170), h2(), p(170), h2(), p(170), h2(), p(long)]);
    expect(out).toEqual(['h2', 'p', A1, 'h2', 'p', 'h2', 'p', 'h2', 'p', A2, 'h2', 'p']);
  });

  it('no second unit when the next heading is too close, or too near the end', () => {
    expect(run([h2(), p(), h2(), p(SECOND_UNIT_GAP_WORDS - 50), h2(), p(500)])).not.toContain(A2);
    expect(
      run([h2(), p(), h2(), p(SECOND_UNIT_GAP_WORDS), h2(), p(MIN_WORDS_AFTER - 20)]),
    ).not.toContain(A2);
  });

  it('counts two CJK characters as one word', () => {
    const ja = (chars: number): Node => ({
      type: 'element',
      tagName: 'p',
      children: [{ type: 'text', value: 'あ'.repeat(chars) }],
    });
    expect(run([h2(), ja(20), h2(), ja(SECOND_UNIT_GAP_WORDS * 2), h2(), ja(600)])).toContain(A2);
    expect(run([h2(), ja(20), h2(), ja(SECOND_UNIT_GAP_WORDS), h2(), ja(600)])).not.toContain(A2);
  });
});

describe('article row reserves the sidebar column', () => {
  // The sidebar column follows the article in the HTML. On a long page over a
  // slow connection the article is painted before the column is parsed; unless
  // the row already holds the column's track, the article jumps when it arrives.
  const src = fs.readFileSync(
    path.resolve(__dirname, '..', 'src/components/article/ArticlePage.astro'),
    'utf8',
  );
  const rem = (cls: string) => Number(cls.replace(/^.*w-/, '')) / 4;

  it('is a grid from lg, with one fixed track per sidebar width', () => {
    const row = src.match(/<div class="([^"]*)">\s*<article /)?.[1] ?? '';
    const column = src.match(/class:list=\{\['(hidden w-\d+ shrink-0 xl:w-\d+)'/)?.[1] ?? '';
    expect(row, 'row that wraps <article>').toContain('lg:grid');
    const [lgW, xlW] = [column.match(/\bw-\d+/)?.[0] ?? '', column.match(/xl:w-\d+/)?.[0] ?? ''];
    expect(lgW && xlW, 'sidebar column widths').toBeTruthy();
    // Same widths in both places: w-56 = 14rem, xl:w-64 = 16rem.
    expect(row).toContain(`lg:grid-cols-[minmax(0,1fr)_${rem(lgW)}rem]`);
    expect(row).toContain(`xl:grid-cols-[minmax(0,1fr)_${rem(xlW)}rem]`);
  });

  it('keeps the column after the article (the track-fit script reads previousElementSibling)', () => {
    expect(src.indexOf('</article>')).toBeLessThan(src.indexOf("'hidden w-56 shrink-0 xl:w-64'"));
  });
});

describe('forbidden formats stay out of the code base', () => {
  // Hard rule: no Popunder, Smartlink / Direct Link, Interstitial, Social Bar
  // or anti-adblock code. This guards the shipped code (components + client
  // loader), not prose in docs or the comment in ads.ts that states the rule.
  const files = [
    'src/lib/ad-loader.ts',
    'src/components/ads/AdsterraSlot.astro',
    'src/components/ads/InContentAd.astro',
    'src/components/ads/EndOfArticleAd.astro',
    'src/components/ads/SidebarAd.astro',
    'src/components/ads/StickyBanner.astro',
    'src/components/ads/TopBannerAd.astro',
    'src/components/ads/SideRailAds.astro',
  ];
  const banned =
    /pop-?under|smart-?link|direct-?link|interstitial|social-?bar|anti-?ad-?block|adblock/i;
  for (const rel of files) {
    it(rel, () => {
      const src = fs.readFileSync(path.resolve(__dirname, '..', rel), 'utf8');
      expect(src.match(banned)?.[0]).toBeUndefined();
    });
  }
});
