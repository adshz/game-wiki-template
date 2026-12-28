/**
 * Who is asked for cookie consent — pure rules, no Astro imports, unit-tested
 * in tests/consent.test.ts. BaseLayout inlines the same decision into the
 * page head (an inline script cannot import), fed with the constants below.
 *
 * PUBLIC_CONSENT_MODE, per site:
 *   region (default) → visitors in the UK, the EEA and Switzerland are asked
 *                      before anything loads; so is a visitor whose country is
 *                      unknown, or whose browser sends Global Privacy Control.
 *                      Everyone else gets no prompt: ads and analytics load as
 *                      if they had accepted.
 *   all              → everyone is asked.
 *   none             → nobody is asked.
 *
 * The country is the `aw-geo` cookie, set on every HTML response by the Worker
 * in front of the static assets (worker/index.js) from Cloudflare's
 * request.cf.country. No cookie (no Worker, local preview) = unknown = ask.
 * A stored choice always wins over all of this (see CookieConsent.astro).
 */
export type ConsentMode = 'region' | 'all' | 'none';
export type CountryGroup = 'uk-eea-ch' | 'rest' | 'unknown';

export const CONSENT_MODES: readonly ConsentMode[] = ['region', 'all', 'none'];
export const GEO_COOKIE = 'aw-geo';
/** What the Worker writes when Cloudflare has no country for the request. */
export const UNKNOWN_COUNTRY = 'XX';

/** EU 27 + Iceland, Liechtenstein, Norway (EEA) + United Kingdom + Switzerland. */
export const CONSENT_COUNTRIES: readonly string[] = [
  ...['AT', 'BE', 'BG', 'HR', 'CY', 'CZ', 'DK', 'EE', 'FI', 'FR', 'DE', 'GR', 'HU', 'IE'],
  ...['IT', 'LV', 'LT', 'LU', 'MT', 'NL', 'PL', 'PT', 'RO', 'SK', 'SI', 'ES', 'SE'],
  ...['IS', 'LI', 'NO'],
  'GB',
  'CH',
];

/** An empty or unknown value means `region`; `warning` says when a value was not understood. */
export function resolveConsentMode(raw: unknown): { mode: ConsentMode; warning?: string } {
  const value = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  if (!value) return { mode: 'region' };
  if ((CONSENT_MODES as readonly string[]).includes(value)) return { mode: value as ConsentMode };
  return {
    mode: 'region',
    warning: `PUBLIC_CONSENT_MODE="${value}" is not one of ${CONSENT_MODES.join(' | ')}. Using region.`,
  };
}

export function countryGroup(country: string | null | undefined): CountryGroup {
  const code = (country ?? '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || code === UNKNOWN_COUNTRY) return 'unknown';
  return CONSENT_COUNTRIES.includes(code) ? 'uk-eea-ch' : 'rest';
}

/** True when the visitor must answer the prompt before anything loads. */
export function needsPrompt(
  mode: ConsentMode,
  visitor: { country?: string | null; globalPrivacyControl?: boolean },
): boolean {
  if (mode === 'all') return true;
  if (mode === 'none') return false;
  return countryGroup(visitor.country) !== 'rest' || !!visitor.globalPrivacyControl;
}
