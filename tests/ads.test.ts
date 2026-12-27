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
  MAX_AD_UNITS_PER_PAGE,
  MIN_AD_PAGE_WORDS,
  adsEnabled,
  countHtmlWords,
  countWords,
  parseAdsterraValue,
  planArticleAds,
  resolveAdConfig,
} from '~/lib/ads';
import { AD_SANDBOX, buildAdDocument } from '~/lib/ad-loader';
import { rehypeAdAnchor, AD_ANCHOR_TAG } from '~/lib/rehype-ad-anchor';

const KEY = '0123456789abcdef0123456789abcdef';
// Shaped like real dashboard snippets: host, a path prefix, key last. Hosts are made up.
const NATIVE_URL = `https://ads-one.example/21/${KEY}`;
const BANNER_URL = `https://ads-one.example/22/${KEY}`;
const ADSTERRA_KEYS = {
  PUBLIC_ADSTERRA_NATIVE: NATIVE_URL,
  PUBLIC_ADSTERRA_300x250: BANNER_URL,
  PUBLIC_ADSTERRA_728x90: BANNER_URL,
  PUBLIC_ADSTERRA_320x50: BANNER_URL,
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
    expect(Object.keys(before.adsterra.units)).toHaveLength(4);
    expect(after.provider).toBe('adsense');
    expect(after.adsterra.units).toEqual({});
    const plan = planArticleAds(after, LONG);
    expect(plan.inContent).toBe(false);
    expect(plan.mobileBanner).toBe(false);
    expect(plan.endOfArticle).toBe(true);
    expect(plan.sticky).toBe(true);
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

  it('pages under the word minimum get no units', () => {
    expect(planArticleAds(adsterra, { words: MIN_AD_PAGE_WORDS - 1 }).enabled).toBe(false);
    expect(planArticleAds(adsterra, { words: MIN_AD_PAGE_WORDS }).enabled).toBe(true);
  });

  it('maps positions: in-content 300x250, end native, sticky desktop, 320x50 mobile', () => {
    const plan = planArticleAds(adsterra, LONG);
    expect(plan.desktopUnits).toEqual(['inContent', 'endOfArticle', 'sticky']);
    expect(plan.mobileUnits).toEqual(['inContent', 'endOfArticle', 'mobileBanner']);
  });

  it(`never plans more than ${MAX_AD_UNITS_PER_PAGE} units per viewport`, () => {
    for (const env of [
      { PUBLIC_AD_PROVIDER: 'adsterra', ...ADSTERRA_KEYS },
      { PUBLIC_AD_PROVIDER: 'adsense', ...ADSENSE_KEYS },
    ]) {
      const plan = planArticleAds(resolveAdConfig(env), LONG);
      expect(plan.desktopUnits.length).toBeLessThanOrEqual(MAX_AD_UNITS_PER_PAGE);
      expect(plan.mobileUnits.length).toBeLessThanOrEqual(MAX_AD_UNITS_PER_PAGE);
    }
  });

  it('a missing key drops only its own unit', () => {
    const c = resolveAdConfig({
      PUBLIC_AD_PROVIDER: 'adsterra',
      PUBLIC_ADSTERRA_300x250: BANNER_URL,
    });
    const plan = planArticleAds(c, LONG);
    expect(plan).toMatchObject({
      inContent: true,
      endOfArticle: false,
      sticky: false,
      mobileBanner: false,
    });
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

describe('mid-article anchor', () => {
  const h2 = () => ({ type: 'element', tagName: 'h2', children: [] });
  const p = () => ({ type: 'element', tagName: 'p', children: [] });
  const run = (children: Array<{ type: string; tagName: string; children: never[] }>) => {
    const tree = { type: 'root', children: [...children] };
    rehypeAdAnchor()(tree);
    return tree.children.map((n) => n.tagName);
  };

  it('goes before a middle H2, never before the first', () => {
    expect(run([p(), h2(), p(), h2(), p(), h2(), p(), h2(), p()])).toEqual([
      'p',
      'h2',
      'p',
      'h2',
      'p',
      AD_ANCHOR_TAG,
      'h2',
      'p',
      'h2',
      'p',
    ]);
    expect(run([h2(), p(), h2(), p()])).toEqual(['h2', 'p', AD_ANCHOR_TAG, 'h2', 'p']);
  });

  it('articles with fewer than two H2s get no anchor', () => {
    expect(run([p(), h2(), p()])).toEqual(['p', 'h2', 'p']);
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
