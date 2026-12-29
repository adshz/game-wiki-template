/**
 * Privacy page guard (src/lib/ad-privacy.ts): while ads are on, a built
 * Privacy page must render AdPrivacy, name the network and not deny ads.
 */
import { describe, expect, it } from 'vitest';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import {
  AD_PRIVACY_MARKER,
  findPrivacyPages,
  privacyBuildProblems,
  privacyPageProblems,
  visibleText,
} from '~/lib/ad-privacy';

const page = (body: string) =>
  `<html><body><div role="dialog">Advertising (Adsterra)</div><main id="main">${body}</main></body></html>`;

/** What AdPrivacy.astro renders with Adsterra on, shortened. */
const good = (provider = 'adsterra') => `
  <h2>What we collect</h2><p>Nothing that identifies you. There are no accounts, forms or comments.</p>
  <p>Umami records which page was viewed and it sets no cookies.</p>
  <h2>Advertising and cookies</h2>
  <p>This site shows ads served by ${provider === 'adsterra' ? 'Adsterra' : 'Google AdSense'}.</p>
  <h2 ${AD_PRIVACY_MARKER}="${provider}">Your choices</h2>
  <ul><li>With the Advertising switch off no ad is loaded and nothing is requested from an advertising company.
  The ad spaces may then show our own banners: plain links that use no cookies and contact no other site.</li></ul>`;

describe('privacyPageProblems', () => {
  it('passes a page that renders AdPrivacy and names the network', () => {
    expect(privacyPageProblems(page(good()), 'adsterra')).toEqual([]);
    expect(privacyPageProblems(page(good('adsense')), 'adsense')).toEqual([]);
  });

  it('checks nothing while no provider is on', () => {
    expect(
      privacyPageProblems(page('<p>There are no cookies or ads on this site.</p>'), 'none'),
    ).toEqual([]);
  });

  it('fails the page that went live on a ported wiki', () => {
    const old = page(`
      <p>Nothing that identifies you. There are no accounts, forms, comments, cookies or ads on this site.</p>
      <h2>Advertising and cookies (not active)</h2>
      <p>We may show ads in the future, for example through Google AdSense.</p>`);
    const problems = privacyPageProblems(old, 'adsterra');
    expect(problems.some((p) => p.includes('<AdPrivacy />'))).toBe(true);
    expect(problems.some((p) => p.includes('never names the ad network'))).toBe(true);
    expect(problems.some((p) => p.includes('cookies or ads'))).toBe(true);
    expect(problems.some((p) => p.includes('not active'))).toBe(true);
  });

  it('does not count the consent pop-up outside <main> as naming the network', () => {
    const problems = privacyPageProblems(page('<p>Static pages only.</p>'), 'adsterra');
    expect(problems.some((p) => p.includes('never names the ad network'))).toBe(true);
  });

  it('fails a page with the right section that still denies ads elsewhere', () => {
    for (const denial of [
      'This site has no ads.',
      'No accounts, no cookies and no advertising.',
      'We do not show ads.',
      'We don’t use advertising.',
      'The wiki is ad-free.',
    ]) {
      const problems = privacyPageProblems(page(good() + `<p>${denial}</p>`), 'adsterra');
      expect(problems.length, denial).toBeGreaterThan(0);
    }
  });

  it('wants the marker of the active provider, not of another one', () => {
    expect(privacyPageProblems(page(good('adsense')), 'adsterra')).not.toEqual([]);
  });
});

describe('visibleText', () => {
  it('drops scripts, styles and tags', () => {
    expect(
      visibleText('<main><script>var a="no ads"</script><p>Hello <b>there</b></p></main>'),
    ).toBe('Hello there');
  });
});

describe('privacyBuildProblems', () => {
  const build = (files: Record<string, string>) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ad-privacy-'));
    for (const [file, html] of Object.entries(files)) {
      fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
      fs.writeFileSync(path.join(dir, file), html);
    }
    return dir;
  };

  it('finds the default page and each locale page', () => {
    const dir = build({
      'privacy-policy/index.html': page(good()),
      'ja/privacy-policy/index.html': page('<p>広告</p>'),
      'codes/index.html': page(''),
    });
    expect(findPrivacyPages(dir)).toHaveLength(2);
    const problems = privacyBuildProblems(dir, 'adsterra');
    expect(problems.length).toBeGreaterThan(0);
    expect(problems.every((p) => p.startsWith(path.join('ja', 'privacy-policy')))).toBe(true);
  });

  it('reports a build with ads and no Privacy page', () => {
    expect(privacyBuildProblems(build({ 'index.html': page('') }), 'adsterra')).toHaveLength(1);
    expect(privacyBuildProblems(build({ 'index.html': page('') }), 'none')).toEqual([]);
  });
});
