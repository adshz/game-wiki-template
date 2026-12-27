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
 * Quality contract enforced here (both providers):
 *   - ads only on article pages with at least MIN_AD_PAGE_WORDS words
 *     (never on legal pages, the 404 page, lists or the home page);
 *   - at most MAX_AD_UNITS_PER_PAGE units per viewport;
 *   - an empty or malformed key renders nothing.
 *
 * Adsterra formats supported: Native Banner and standard Banner only. There
 * is deliberately no code path for Popunder, Smartlink / Direct Link,
 * Interstitial, Social Bar or anti-adblock — do not add one.
 */

export type AdProvider = 'none' | 'adsterra' | 'adsense';
export type AdsterraFormat = 'native' | '300x250' | '728x90' | '320x50';

export const AD_PROVIDERS: readonly AdProvider[] = ['none', 'adsterra', 'adsense'];
export const MAX_AD_UNITS_PER_PAGE = 3;
export const MIN_AD_PAGE_WORDS = 300;

/** Host Adsterra's banner snippet loads invoke.js from when only a key is given. */
export const ADSTERRA_DEFAULT_BANNER_HOST = 'www.highperformanceformat.com';

export const ADSTERRA_ENV: Record<AdsterraFormat, string> = {
  native: 'PUBLIC_ADSTERRA_NATIVE',
  '300x250': 'PUBLIC_ADSTERRA_300x250',
  '728x90': 'PUBLIC_ADSTERRA_728x90',
  '320x50': 'PUBLIC_ADSTERRA_320x50',
};

const BANNER_SIZES: Record<Exclude<AdsterraFormat, 'native'>, { width: number; height: number }> = {
  '300x250': { width: 300, height: 250 },
  '728x90': { width: 728, height: 90 },
  '320x50': { width: 320, height: 50 },
};

/** Reserved height of the Native Banner box (px). Tune per site after looking at real creatives. */
export const ADSTERRA_NATIVE_HEIGHT_DEFAULT = { mobile: 420, desktop: 260 } as const;

export interface AdsterraUnit {
  format: AdsterraFormat;
  kind: 'banner' | 'native';
  key: string;
  /** Absolute https URL of the unit's invoke.js. */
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
    nativeHeight: { mobile: number; desktop: number };
  };
  /** Human-readable config problems (bad provider name, malformed key…). */
  warnings: string[];
}

type Env = Record<string, unknown>;

const str = (v: unknown): string => (typeof v === 'string' ? v.trim() : '');

const KEY_RE = /^[a-z0-9]{16,64}$/i;
const INVOKE_URL_RE =
  /^(?:https?:)?\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)\/([a-z0-9]{16,64})\/invoke\.js$/i;

/**
 * Parse one PUBLIC_ADSTERRA_* value. Accepted:
 *   - the bare key from the dashboard snippet (banners only — the banner
 *     host is the same for every account);
 *   - the snippet's script URL, `//host/<key>/invoke.js` (required for
 *     Native Banner, whose host is specific to the account).
 * Anything else returns null: values end up inside generated markup, so
 * nothing is accepted that is not a plain key or a plain invoke.js URL.
 */
export function parseAdsterraValue(
  raw: unknown,
  format: AdsterraFormat,
): { unit: AdsterraUnit | null; warning?: string } {
  const value = str(raw);
  if (!value) return { unit: null };
  const kind = format === 'native' ? 'native' : 'banner';
  const size = format === 'native' ? {} : BANNER_SIZES[format];

  const url = value.match(INVOKE_URL_RE);
  if (url) {
    const [, host, key] = url;
    return {
      unit: { format, kind, key, src: `https://${host.toLowerCase()}/${key}/invoke.js`, ...size },
    };
  }
  if (KEY_RE.test(value)) {
    if (format === 'native') {
      return {
        unit: null,
        warning: `${ADSTERRA_ENV.native} needs the script URL from the Adsterra snippet (//…/<key>/invoke.js): the Native Banner host differs per account, so a bare key cannot be loaded. Slot not rendered.`,
      };
    }
    return {
      unit: {
        format,
        kind,
        key: value,
        src: `https://${ADSTERRA_DEFAULT_BANNER_HOST}/${value}/invoke.js`,
        ...size,
      },
    };
  }
  return {
    unit: null,
    warning: `${ADSTERRA_ENV[format]} is not an Adsterra key or invoke.js URL. Slot not rendered.`,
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

export interface ArticleAdPlan {
  /** Any unit at all on this page. */
  enabled: boolean;
  /** Mid-article unit (Adsterra 300x250). */
  inContent: boolean;
  /** Unit after the article body (Adsterra Native Banner / AdSense in-content slot). */
  endOfArticle: boolean;
  /** Desktop-only sticky unit (Adsterra 728x90 / AdSense sticky slot). */
  sticky: boolean;
  /**
   * The sticky unit is the fixed bar that waits for the first-screen cards to
   * scroll away (Adsterra) — the page must render the `data-aw-first-screen-end` marker.
   */
  stickyWaitsForFirstScreen: boolean;
  /** Mobile-only inline 320x50 near the end of the page (Adsterra). */
  mobileBanner: boolean;
  /** Units that can show on a desktop / mobile viewport — never above MAX_AD_UNITS_PER_PAGE. */
  desktopUnits: string[];
  mobileUnits: string[];
}

const NO_ADS: ArticleAdPlan = {
  enabled: false,
  inContent: false,
  endOfArticle: false,
  sticky: false,
  stickyWaitsForFirstScreen: false,
  mobileBanner: false,
  desktopUnits: [],
  mobileUnits: [],
};

/**
 * Decide which units an article page gets. Pages under MIN_AD_PAGE_WORDS get
 * none. Units are listed in priority order and cut at MAX_AD_UNITS_PER_PAGE
 * per viewport, so adding a placement later cannot push a page over the cap.
 */
export function planArticleAds(config: AdConfig, page: { words: number }): ArticleAdPlan {
  if (!adsEnabled(config) || page.words < MIN_AD_PAGE_WORDS) return NO_ADS;

  let desktop: string[] = [];
  let mobile: string[] = [];
  if (config.provider === 'adsterra') {
    const u = config.adsterra.units;
    if (u['300x250']) {
      desktop.push('inContent');
      mobile.push('inContent');
    }
    if (u.native) {
      desktop.push('endOfArticle');
      mobile.push('endOfArticle');
    }
    if (u['728x90']) desktop.push('sticky');
    if (u['320x50']) mobile.push('mobileBanner');
  } else {
    const s = config.adsense.slots;
    if (s.incontent) {
      desktop.push('endOfArticle');
      mobile.push('endOfArticle');
    }
    if (s.sticky) desktop.push('sticky');
  }
  desktop = desktop.slice(0, MAX_AD_UNITS_PER_PAGE);
  mobile = mobile.slice(0, MAX_AD_UNITS_PER_PAGE);
  const has = (name: string) => desktop.includes(name) || mobile.includes(name);

  return {
    enabled: desktop.length + mobile.length > 0,
    inContent: has('inContent'),
    endOfArticle: has('endOfArticle'),
    sticky: has('sticky'),
    stickyWaitsForFirstScreen: config.provider === 'adsterra' && has('sticky'),
    mobileBanner: has('mobileBanner'),
    desktopUnits: desktop,
    mobileUnits: mobile,
  };
}
