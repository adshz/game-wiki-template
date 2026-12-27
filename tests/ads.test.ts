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
  ADSTERRA_DEFAULT_BANNER_HOST,
  MAX_AD_UNITS_PER_PAGE,
  MIN_AD_PAGE_WORDS,
  adsEnabled,
  countWords,
  parseAdsterraValue,
  planArticleAds,
  resolveAdConfig,
} from '~/lib/ads';
import { AD_SANDBOX, buildAdDocument } from '~/lib/ad-loader';
import { rehypeAdAnchor, AD_ANCHOR_TAG } from '~/lib/rehype-ad-anchor';

const KEY = '0123456789abcdef0123456789abcdef';
const NATIVE_URL = `//pl12345678.example-host.com/${KEY}/invoke.js`;
const ADSTERRA_KEYS = {
  PUBLIC_ADSTERRA_NATIVE: NATIVE_URL,
  PUBLIC_ADSTERRA_300x250: KEY,
  PUBLIC_ADSTERRA_728x90: KEY,
  PUBLIC_ADSTERRA_320x50: KEY,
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
    const c = resolveAdConfig({ PUBLIC_AD_PROVIDER: 'adsterra', PUBLIC_ADSTERRA_300x250: KEY });
    expect(Object.keys(c.adsterra.units)).toEqual(['300x250']);
  });

  it('bare banner key uses the default banner host and the format size', () => {
    const { unit } = parseAdsterraValue(KEY, '728x90');
    expect(unit).toMatchObject({
      kind: 'banner',
      width: 728,
      height: 90,
      src: `https://${ADSTERRA_DEFAULT_BANNER_HOST}/${KEY}/invoke.js`,
    });
  });

  it('accepts the snippet script URL (any scheme form) and forces https', () => {
    for (const v of [NATIVE_URL, `https:${NATIVE_URL}`, `http:${NATIVE_URL}`]) {
      expect(parseAdsterraValue(v, 'native').unit?.src).toBe(
        `https://pl12345678.example-host.com/${KEY}/invoke.js`,
      );
    }
  });

  it('native needs the script URL: a bare key renders nothing and warns', () => {
    const r = parseAdsterraValue(KEY, 'native');
    expect(r.unit).toBeNull();
    expect(r.warning).toContain('PUBLIC_ADSTERRA_NATIVE');
  });

  it('rejects anything that is not a key or an invoke.js URL', () => {
    for (const bad of [
      '<script>alert(1)</script>',
      `${KEY}"><script>`,
      `//evil.example/${KEY}/other.js`,
      `//host.example/${KEY}/invoke.js?x=1`,
      'javascript:alert(1)',
      'short',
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
      PUBLIC_ADSTERRA_300x250: KEY,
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

describe('ad iframe document', () => {
  it('banner: Adsterra snippet with the reserved size', () => {
    const html = buildAdDocument({
      kind: 'banner',
      key: KEY,
      src: `https://${ADSTERRA_DEFAULT_BANNER_HOST}/${KEY}/invoke.js`,
      width: 300,
      height: 250,
    });
    expect(html).toContain(`"key":"${KEY}"`);
    expect(html).toContain('"height":250');
    expect(html).toContain('"width":300');
    expect(html).toContain(`src="https://${ADSTERRA_DEFAULT_BANNER_HOST}/${KEY}/invoke.js"`);
  });

  it('native: script + container div', () => {
    const html = buildAdDocument({
      kind: 'native',
      key: KEY,
      src: `https://pl1.example-host.com/${KEY}/invoke.js`,
    });
    expect(html).toContain(`<div id="container-${KEY}"></div>`);
  });

  it('refuses a src or key that could break out of the markup', () => {
    expect(buildAdDocument({ kind: 'banner', key: KEY, src: 'https://x.example/"><script>' })).toBe(
      '',
    );
    expect(
      buildAdDocument({ kind: 'banner', key: 'a"b', src: `https://x.example/${KEY}/invoke.js` }),
    ).toBe('');
    expect(
      buildAdDocument({ kind: 'banner', key: KEY, src: `http://x.example/${KEY}/invoke.js` }),
    ).toBe('');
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
