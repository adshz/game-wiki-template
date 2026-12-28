/**
 * Consent rules (src/lib/consent.ts), the Worker that reports the visitor's
 * country (worker/index.js) and the house banner list (src/config/house-ads.ts).
 * The pop-up itself and the three modes are checked in a real browser by
 * scripts/check-ads.ts.
 */
import { describe, expect, it } from 'vitest';
import { CONSENT_COUNTRIES, countryGroup, needsPrompt, resolveConsentMode } from '~/lib/consent';
import { usableHouseAds } from '~/config/house-ads';
// @ts-expect-error plain JS Worker module, no types
import worker from '../worker/index.js';

describe('consent mode', () => {
  it('defaults to region', () => {
    expect(resolveConsentMode(undefined)).toEqual({ mode: 'region' });
    expect(resolveConsentMode('  ')).toEqual({ mode: 'region' });
  });

  it('accepts region, all and none in any case', () => {
    expect(resolveConsentMode('ALL').mode).toBe('all');
    expect(resolveConsentMode(' none ').mode).toBe('none');
    expect(resolveConsentMode('region').mode).toBe('region');
  });

  it('an unknown value falls back to region and warns', () => {
    const r = resolveConsentMode('off');
    expect(r.mode).toBe('region');
    expect(r.warning).toContain('PUBLIC_CONSENT_MODE');
  });
});

describe('who is asked', () => {
  it('country groups: UK, EEA and Switzerland; the rest; unknown', () => {
    for (const c of ['GB', 'DE', 'FR', 'IE', 'NO', 'IS', 'LI', 'CH', 'de']) {
      expect(countryGroup(c), c).toBe('uk-eea-ch');
    }
    for (const c of ['US', 'CA', 'BR', 'JP', 'AU', 'IN']) expect(countryGroup(c), c).toBe('rest');
    for (const c of ['', 'XX', null, undefined, 'USA', '1']) {
      expect(countryGroup(c as string), String(c)).toBe('unknown');
    }
    expect(CONSENT_COUNTRIES).toHaveLength(32); // EU 27 + IS, LI, NO + GB + CH
  });

  it('region: asks in the UK, EEA and Switzerland, and when the country is unknown', () => {
    expect(needsPrompt('region', { country: 'DE' })).toBe(true);
    expect(needsPrompt('region', { country: 'GB' })).toBe(true);
    expect(needsPrompt('region', { country: 'CH' })).toBe(true);
    expect(needsPrompt('region', { country: 'XX' })).toBe(true);
    expect(needsPrompt('region', {})).toBe(true);
    expect(needsPrompt('region', { country: 'US' })).toBe(false);
  });

  it('region: Global Privacy Control means ask, wherever the visitor is', () => {
    expect(needsPrompt('region', { country: 'US', globalPrivacyControl: true })).toBe(true);
  });

  it('all asks everyone, none asks no one', () => {
    expect(needsPrompt('all', { country: 'US' })).toBe(true);
    expect(needsPrompt('none', { country: 'DE' })).toBe(false);
    expect(needsPrompt('none', { country: 'US', globalPrivacyControl: true })).toBe(false);
  });
});

describe('country Worker', () => {
  const assets = (type: string) => ({
    fetch: async () => new Response('body', { headers: { 'content-type': type } }),
  });
  const call = (url: string, country?: string, type = 'text/html; charset=utf-8', env = {}) => {
    const request = new Request(url) as Request & { cf?: { country?: string } };
    if (country) Object.defineProperty(request, 'cf', { value: { country } });
    return worker.fetch(request, { ASSETS: assets(type), ...env }) as Promise<Response>;
  };

  it('HTML responses carry the country Cloudflare reports, in the aw-geo cookie', async () => {
    const res = await call('https://wiki.example/guides', 'DE');
    expect(res.headers.get('set-cookie')).toBe(
      'aw-geo=DE; Path=/; Max-Age=86400; SameSite=Lax; Secure',
    );
    expect(await res.text()).toBe('body');
  });

  it('no country from Cloudflare: XX, which the page treats as unknown', async () => {
    const res = await call('https://wiki.example/');
    expect(res.headers.get('set-cookie')).toContain('aw-geo=XX;');
  });

  it('other files pass through untouched', async () => {
    const res = await call('https://wiki.example/sitemap-index.xml', 'DE', 'application/xml');
    expect(res.headers.get('set-cookie')).toBeNull();
  });

  it('?aw-geo= overrides the country for testing; anything but two letters is ignored', async () => {
    expect(
      (await call('https://wiki.example/?aw-geo=us', 'DE')).headers.get('set-cookie'),
    ).toContain('aw-geo=US;');
    expect(
      (await call('https://wiki.example/?aw-geo=U;S', 'DE')).headers.get('set-cookie'),
    ).toContain('aw-geo=DE;');
  });

  it('with CANONICAL_HOST set, www and workers.dev redirect to the apex', async () => {
    const env = { CANONICAL_HOST: 'wiki.example' };
    const www = await call('https://www.wiki.example/codes?x=1', 'US', 'text/html', env);
    expect(www.status).toBe(301);
    expect(www.headers.get('location')).toBe('https://wiki.example/codes?x=1');
    const dev = await call('https://wiki.someone.workers.dev/codes', 'US', 'text/html', env);
    expect(dev.status).toBe(301);
    expect((await call('https://wiki.example/codes', 'US', 'text/html', env)).status).toBe(200);
  });
});

describe('house banners', () => {
  it('the default list is usable', () => {
    expect(usableHouseAds().length).toBeGreaterThan(0);
  });

  it('keeps own paths and https links, drops everything else', () => {
    const list = usableHouseAds([
      { title: 'Own page', href: '/guides' },
      { title: 'Other wiki', text: 'Codes and guides', href: 'https://other.example/' },
      { title: 'Script', href: 'javascript:alert(1)' },
      { title: 'Plain http', href: 'http://other.example/' },
      { title: 'Protocol-relative', href: '//other.example/' },
      { title: '  ', href: '/x' },
    ]);
    expect(list.map((a) => a.title)).toEqual(['Own page', 'Other wiki']);
  });

  it("an image must be one of the site's own files", () => {
    const [own, remote] = usableHouseAds([
      { title: 'A', href: '/', image: '/images/a.webp' },
      { title: 'B', href: '/', image: 'https://cdn.example/b.webp' },
    ]);
    expect(own.image).toBe('/images/a.webp');
    expect(remote.image).toBeUndefined();
  });
});
