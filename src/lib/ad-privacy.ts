/**
 * Privacy page guard: a site that shows ads must not publish a Privacy page
 * that leaves them out or denies them.
 *
 * Why it exists: a ported wiki kept its own Privacy page file, which said "no
 * cookies or ads", and went live with Adsterra on. The template's own Privacy
 * text (LegalContent.astro) was correct but that page never rendered it.
 *
 * The rule, checked on the built HTML after every build (astro.config.ts):
 * while an ad provider is on, each Privacy page must
 *   1. render AdPrivacy.astro (directly or through LegalContent), seen by its
 *      marker attribute carrying the active provider;
 *   2. name the ad network;
 *   3. contain no sentence that says the site has no ads or no cookies.
 * With no provider on there is nothing to check.
 *
 * Pure functions, no Astro imports: unit-tested in tests/ad-privacy.test.ts.
 */
import * as fs from 'node:fs';
import * as path from 'node:path';
import type { AdProvider } from './ads';

/** Attribute AdPrivacy.astro puts on its "Your choices" heading; the value is the provider. */
export const AD_PRIVACY_MARKER = 'data-ad-privacy';

/** What the page must mention for each network. */
const NETWORK: Record<Exclude<AdProvider, 'none'>, { name: string; pattern: RegExp }> = {
  adsterra: { name: 'Adsterra', pattern: /adsterra/i },
  adsense: { name: 'Google AdSense', pattern: /google/i },
};

/**
 * Wording that denies ads or advertising cookies. Kept narrow on purpose: the
 * template's own sentences ("no ad is loaded", "Umami sets no cookies", "use
 * no cookies and contact no other site") must pass.
 */
const DENIALS: readonly RegExp[] = [
  /\bno\s+(?:\w+\s+){0,2}ads\b/i, // "no ads", "no third-party ads"
  /\bno\s+advertis(?:ing|ements?)\b/i,
  /\bcookies\s+or\s+ads\b/i, // "no accounts, forms, comments, cookies or ads"
  /\bno\s+cookies\s*(?:,|and|or)\s+(?:no\s+)?(?:ads|advertis)/i, // "no cookies and no ads"
  /\b(?:do|does|will)\s+not\s+(?:show|display|serve|run|use|have)\s+(?:any\s+)?(?:ads|advertis(?:ing|ements?))\b/i,
  /\b(?:don[’']t|doesn[’']t|won[’']t)\s+(?:show|display|serve|run|use|have)\s+(?:any\s+)?(?:ads|advertis(?:ing|ements?))\b/i,
  /\bad[- ]free\b/i,
  /\bwithout\s+(?:any\s+)?(?:ads|advertis(?:ing|ements?))\b/i,
  /\badvertising[^.<]{0,40}\(?not\s+active\)?/i, // "Advertising and cookies (not active)"
  /\bmay\s+show\s+ads\s+in\s+the\s+future\b/i,
];

/** The page body a visitor reads: inside <main> when there is one, scripts, styles and tags removed. */
export function visibleText(html: string): string {
  const main = html.match(/<main\b[^>]*>([\s\S]*)<\/main>/i)?.[1] ?? html;
  return main
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&(?:#39|#x27|apos|rsquo);/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

/** Problems with one built Privacy page. Empty list = the page is fine. */
export function privacyPageProblems(html: string, provider: AdProvider): string[] {
  if (provider === 'none') return [];
  const network = NETWORK[provider];
  const problems: string[] = [];
  const main = html.match(/<main\b[^>]*>([\s\S]*)<\/main>/i)?.[1] ?? html;

  if (!new RegExp(`${AD_PRIVACY_MARKER}="${provider}"`).test(main)) {
    problems.push(
      `it does not render <AdPrivacy /> (src/components/ads/AdPrivacy.astro), so it has no "Your choices" section for ${network.name}`,
    );
  }
  const text = visibleText(html);
  if (!network.pattern.test(text)) {
    problems.push(`it never names the ad network (${network.name})`);
  }
  const seen = new Set<number>();
  for (const denial of DENIALS) {
    const hit = text.match(denial);
    if (!hit) continue;
    const at = hit.index ?? 0;
    if (seen.has(at)) continue;
    seen.add(at);
    const around = text.slice(Math.max(0, at - 40), at + hit[0].length + 40).trim();
    problems.push(`it says the site has no ads or cookies: "…${around}…"`);
  }
  return problems;
}

/** Built Privacy pages under the output folder: the default locale's and one per locale folder. */
export function findPrivacyPages(distDir: string): string[] {
  const found: string[] = [];
  const candidates = (dir: string) => [
    path.join(dir, 'privacy-policy', 'index.html'),
    path.join(dir, 'privacy-policy.html'),
    path.join(dir, 'privacy', 'index.html'),
    path.join(dir, 'privacy.html'),
  ];
  const look = (dir: string) => {
    for (const file of candidates(dir)) if (fs.existsSync(file)) found.push(file);
  };
  if (!fs.existsSync(distDir)) return found;
  look(distDir);
  for (const entry of fs.readdirSync(distDir, { withFileTypes: true })) {
    if (entry.isDirectory()) look(path.join(distDir, entry.name));
  }
  return found;
}

/** Every problem in a build, one line each, with the file it is in. */
export function privacyBuildProblems(distDir: string, provider: AdProvider): string[] {
  if (provider === 'none') return [];
  const pages = findPrivacyPages(distDir);
  if (pages.length === 0) {
    return ['the build has no Privacy page (expected /privacy-policy) although ads are on'];
  }
  return pages.flatMap((file) =>
    privacyPageProblems(fs.readFileSync(file, 'utf8'), provider).map(
      (problem) => `${path.relative(distDir, file)}: ${problem}`,
    ),
  );
}
