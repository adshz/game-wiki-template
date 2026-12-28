/**
 * Ad configuration and placement policy — pure functions, no Astro imports,
 * so the rules are unit-tested (tests/ads.test.ts) and shared by every ad
 * component.
 *
 * Provider switch: PUBLIC_AD_PROVIDER = none | adsterra | adsense.
 *   - Unset → `none`, except when PUBLIC_ADSENSE_CLIENT is set: sites that
 *     configured AdSense before the switch existed keep working.
 *   - An explicit value always wins (`none` + keys = no ads at all).
 *
 * Where units go (the Adsterra layout; see docs/ads.md):
 *   - every page except legal pages and the 404 page: a banner between the
 *     header and the body, a banner fixed to the bottom of the screen, and side
 *     rails on very wide screens (planPageAds);
 *   - article pages with at least MIN_AD_PAGE_WORDS words, counted on the page
 *     as rendered (see ./ad-words): in-content units, a stack of units down
 *     the sidebar column, and the end-of-article units (planArticleAds);
 *   - an empty or malformed key renders nothing.
 * AdSense keeps its two article units (end of article, desktop sticky).
 *
 * Adsterra formats supported: Native Banner and standard Banner only. There
 * is deliberately no code path for Popunder, Smartlink / Direct Link,
 * Interstitial, Social Bar or anti-adblock — do not add one.
 */

export type AdProvider = 'none' | 'adsterra' | 'adsense';
export type AdsterraFormat =
  'native' | '300x250' | '728x90' | '320x50' | '160x600' | '160x300' | '468x60';

export const AD_PROVIDERS: readonly AdProvider[] = ['none', 'adsterra', 'adsense'];
export const MIN_AD_PAGE_WORDS = 300;
/** In-content units an article can carry (the second one only on long pages). */
export const MAX_IN_CONTENT_UNITS = 2;
/** Units stacked down the article's sidebar column, at most (the page length decides how many stay). */
export const SIDEBAR_STACK_MAX = 4;
/** A sidebar column at least this wide (px) takes 300x250 units; a narrower one takes 160-wide units. */
export const SIDEBAR_WIDE_PX = 300;

export const ADSTERRA_ENV: Record<AdsterraFormat, string> = {
  native: 'PUBLIC_ADSTERRA_NATIVE',
  '300x250': 'PUBLIC_ADSTERRA_300x250',
  '728x90': 'PUBLIC_ADSTERRA_728x90',
  '320x50': 'PUBLIC_ADSTERRA_320x50',
  '160x600': 'PUBLIC_ADSTERRA_160x600',
  '160x300': 'PUBLIC_ADSTERRA_160x300',
  '468x60': 'PUBLIC_ADSTERRA_468x60',
};

const BANNER_SIZES: Record<Exclude<AdsterraFormat, 'native'>, { width: number; height: number }> = {
  '300x250': { width: 300, height: 250 },
  '728x90': { width: 728, height: 90 },
  '320x50': { width: 320, height: 50 },
  '160x600': { width: 160, height: 600 },
  '160x300': { width: 160, height: 300 },
  '468x60': { width: 468, height: 60 },
};

/** Reserved height of the Native Banner box (px). Tune per site after looking at real creatives. */
export const ADSTERRA_NATIVE_HEIGHT_DEFAULT = { mobile: 420, desktop: 260 } as const;

export interface AdsterraUnit {
  format: AdsterraFormat;
  kind: 'banner' | 'native';
  key: string;
  /** Absolute https URL of the unit's script, exactly as the dashboard snippet gives it. */
  src: string;
  /** Fixed size for banners; undefined for native (height comes from nativeHeight). */
  width?: number;
  height?: number;
}

export interface AdConfig {
  provider: AdProvider;
  adsense: {
    client: string;
    slots: { sticky: string; sidebar: string; incontent: string };
  };
  adsterra: {
    units: Partial<Record<AdsterraFormat, AdsterraUnit>>;
    /** Run each unit in a sandboxed iframe (blocks top-level redirects without a click). */
    sandbox: boolean;
    /** Banner fixed to the bottom of the screen (on unless PUBLIC_AD_STICKY_BOTTOM=off). */
    stickyBottom: boolean;
    nativeHeight: { mobile: number; desktop: number };
  };
  /** Human-readable config problems (bad provider name, malformed key…). */
  warnings: string[];
}

type Env = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

/**
 * `//host/<path…>/<key>` — the `src` of the script tag in the dashboard
 * snippet. Host and path are whatever Adsterra hands out (they differ per
 * account and change over time), so nothing about them is assumed; the key
 * is the last path segment. Older snippets end in `/<key>/invoke.js`; there
 * the key is the segment before the file name.
 */
const SCRIPT_URL_RE =
  /^(?:https?:)?\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)((?:\/[a-z0-9._-]+)*)\/([a-z0-9]{16,64})(\/invoke\.js)?$/i;

/**
 * Parse one PUBLIC_ADSTERRA_* value: the WHOLE script URL from the unit's
 * snippet. The ad host is read from that URL — the template knows no
 * Adsterra host of its own — and the key from its last path segment.
 *
 * Anything else returns null with a warning. A bare key is not enough (there
 * is no host to load it from), and since the value ends up inside generated
 * markup, nothing is accepted that is not a plain script URL (no query, no
 * fragment, no credentials, no port).
 */
export function parseAdsterraValue(
  raw: unknown,
  format: AdsterraFormat,
): { unit: AdsterraUnit | null; warning?: string } {
  const value = str(raw);
  if (!value) return { unit: null };
  const kind = format === 'native' ? 'native' : 'banner';
  const size = format === 'native' ? {} : BANNER_SIZES[format];

  const url = value.match(SCRIPT_URL_RE);
  if (!url) {
    return {
      unit: null,
      warning: `${ADSTERRA_ENV[format]} must be the whole script URL from the Adsterra snippet (the src of its <script> tag, e.g. https://<host>/<path>/<key>). Slot not rendered.`,
    };
  }
  const [, host, path, key, file = ''] = url;
  return {
    unit: { format, kind, key, src: `https://${host.toLowerCase()}${path}/${key}${file}`, ...size },
  };
}

function parseNativeHeight(raw: unknown): { mobile: number; desktop: number } {
  const parts = str(raw)
    .split(',')
    .map((p) => Number.parseInt(p, 10))
    .filter((n) => Number.isFinite(n) && n >= 50 && n <= 1200);
  if (parts.length === 2) return { mobile: parts[0], desktop: parts[1] };
  if (parts.length === 1) return { mobile: parts[0], desktop: parts[0] };
  return { ...ADSTERRA_NATIVE_HEIGHT_DEFAULT };
}

/** Read every ad-related env var once. Pass `import.meta.env` (or a plain object in tests). */
export function resolveAdConfig(env: Env): AdConfig {
  const warnings: string[] = [];
  const adsense = {
    client: str(env.PUBLIC_ADSENSE_CLIENT),
    slots: {
      sticky: str(env.PUBLIC_ADSENSE_SLOT_STICKY),
      sidebar: str(env.PUBLIC_ADSENSE_SLOT_SIDEBAR),
      incontent: str(env.PUBLIC_ADSENSE_SLOT_INCONTENT),
    },
  };

  const rawProvider = str(env.PUBLIC_AD_PROVIDER).toLowerCase();
  let provider: AdProvider;
  if (!rawProvider) {
    provider = adsense.client ? 'adsense' : 'none';
  } else if ((AD_PROVIDERS as readonly string[]).includes(rawProvider)) {
    provider = rawProvider as AdProvider;
  } else {
    provider = 'none';
    warnings.push(
      `PUBLIC_AD_PROVIDER="${rawProvider}" is not one of ${AD_PROVIDERS.join(' | ')}. Ads are off.`,
    );
  }

  const units: Partial<Record<AdsterraFormat, AdsterraUnit>> = {};
  if (provider === 'adsterra') {
    for (const format of Object.keys(ADSTERRA_ENV) as AdsterraFormat[]) {
      const { unit, warning } = parseAdsterraValue(env[ADSTERRA_ENV[format]], format);
      if (unit) units[format] = unit;
      if (warning) warnings.push(warning);
    }
  }

  return {
    provider,
    adsense,
    adsterra: {
      units,
      sandbox: str(env.PUBLIC_ADSTERRA_SANDBOX).toLowerCase() !== 'off',
      stickyBottom: str(env.PUBLIC_AD_STICKY_BOTTOM).toLowerCase() !== 'off',
      nativeHeight: parseNativeHeight(env.PUBLIC_ADSTERRA_NATIVE_HEIGHT),
    },
    warnings,
  };
}

/** True when the provider is on and at least one unit can render somewhere. */
export function adsEnabled(config: AdConfig): boolean {
  if (config.provider === 'adsterra') return Object.keys(config.adsterra.units).length > 0;
  if (config.provider === 'adsense') {
    const { client, slots } = config.adsense;
    return !!client && !!(slots.sticky || slots.sidebar || slots.incontent);
  }
  return false;
}

const CJK_LOCALES: readonly string[] = ['ja', 'zh', 'ko'];

/**
 * Rough word count of article source text. MDX syntax (imports, tags, link
 * targets) is stripped first; CJK locales have no spaces, so two characters
 * count as one word (the same ratio the reading-time estimate uses).
 */
export function countWords(text: string, locale = 'en'): number {
  const plain = text
    .replace(/^\s*(import|export)\s.*$/gm, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\]\([^)]*\)/g, '] ')
    .replace(/[#*_`>|~[\]-]+/g, ' ');
  if (CJK_LOCALES.includes(locale)) return Math.floor(plain.replace(/\s+/g, '').length / 2);
  return plain.split(/\s+/).filter(Boolean).length;
}

/**
 * Word count of rendered HTML: the text a reader sees, without scripts,
 * styles, inline SVG or entities. Used on the rendered article body (see
 * ./ad-words) so pages built from components are measured by what is on the
 * page, not by how short their MDX source is.
 */
export function countHtmlWords(html: string, locale = 'en'): number {
  const text = html
    .replace(/<(script|style|svg|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z0-9#]+;/gi, ' ');
  return countWords(text, locale);
}

export interface PageAdPlan {
  /** Banner between the header and the page body: 728x90 from 768px up, 320x50 below. */
  topBanner: boolean;
  /** 160x600 fixed left and right of the content on very wide screens. */
  sideRails: boolean;
  /**
   * Banner fixed to the bottom of the screen, with a close button: 728x90 from
   * 768px up, 320x50 below (the top banner's keys). Off with PUBLIC_AD_STICKY_BOTTOM=off.
   */
  stickyBottom: boolean;
}

/**
 * Units every page carries, home, hub and list pages included. `adFree` pages
 * (legal pages; the 404 page does not use the site layout at all) get none.
 * Adsterra only: AdSense keeps to article pages.
 */
export function planPageAds(config: AdConfig, page: { adFree?: boolean } = {}): PageAdPlan {
  if (page.adFree || config.provider !== 'adsterra')
    return { topBanner: false, sideRails: false, stickyBottom: false };
  const u = config.adsterra.units;
  const banner = !!(u['728x90'] || u['320x50']);
  return {
    topBanner: banner,
    sideRails: !!u['160x600'],
    stickyBottom: banner && config.adsterra.stickyBottom,
  };
}

/**
 * Formats for a stack of units down a sidebar column, top to bottom. A column
 * of SIDEBAR_WIDE_PX or more takes 300x250; a narrower one alternates 160x300
 * and 160x600 (whichever have a key), the shorter one first because it shares
 * the top of the column with the table of contents. One key may repeat: every
 * unit runs in its own iframe (see ./ad-loader).
 */
export function sidebarStack(
  config: AdConfig,
  columnWidth: number,
  max = SIDEBAR_STACK_MAX,
): AdsterraFormat[] {
  if (config.provider !== 'adsterra') return [];
  const u = config.adsterra.units;
  const narrow = (['160x300', '160x600'] as const).filter((f) => u[f]);
  const pool: AdsterraFormat[] =
    columnWidth >= SIDEBAR_WIDE_PX && u['300x250'] ? ['300x250'] : narrow;
  if (pool.length === 0) return [];
  return Array.from({ length: max }, (_, i) => pool[i % pool.length]);
}

export interface ArticleAdPlan {
  /** Any article unit at all on this page (the page-level units are planPageAds). */
  enabled: boolean;
  /**
   * In-content units this page may carry (Adsterra 300x250): the first after
   * the opening section, the second only where at least a screen of content
   * lies between the two. 0 = none.
   */
  inContent: number;
  /** Unit after the article body (Adsterra Native Banner / AdSense in-content slot). */
  endOfArticle: boolean;
  /** 468x60 at the very end of the article, tablets and desktop (Adsterra). */
  articleEnd: boolean;
  /** Formats stacked down the sidebar column, top to bottom (Adsterra). */
  sidebar: AdsterraFormat[];
  /** Desktop-only sticky strip under the header (AdSense sticky slot). */
  sticky: boolean;
}

const NO_ADS: ArticleAdPlan = {
  enabled: false,
  inContent: 0,
  endOfArticle: false,
  articleEnd: false,
  sidebar: [],
  sticky: false,
};

/**
 * Decide which units an article page gets in and around its body. Pages under
 * MIN_AD_PAGE_WORDS get none of these (they still carry the page-level units).
 * `sidebarWidth` is the width in px of the page's sidebar column.
 */
export function planArticleAds(
  config: AdConfig,
  page: { words: number; sidebarWidth?: number },
): ArticleAdPlan {
  if (!adsEnabled(config) || page.words < MIN_AD_PAGE_WORDS) return NO_ADS;

  if (config.provider === 'adsterra') {
    const u = config.adsterra.units;
    const plan: ArticleAdPlan = {
      enabled: false,
      inContent: u['300x250'] ? MAX_IN_CONTENT_UNITS : 0,
      endOfArticle: !!u.native,
      articleEnd: !!u['468x60'],
      sidebar: sidebarStack(config, page.sidebarWidth ?? 0),
      sticky: false,
    };
    plan.enabled =
      plan.inContent > 0 || plan.endOfArticle || plan.articleEnd || plan.sidebar.length > 0;
    return plan;
  }

  const s = config.adsense.slots;
  return {
    ...NO_ADS,
    enabled: !!(s.incontent || s.sticky),
    endOfArticle: !!s.incontent,
    sticky: !!s.sticky,
  };
}
