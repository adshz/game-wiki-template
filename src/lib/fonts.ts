/**
 * Web-font helpers for FontFaces.astro and scripts/check-fonts.ts.
 * Rules (see src/config/fonts.ts): own files only, font-display: optional always, preload ≤ 2 faces.
 */
import fs from 'node:fs';
import path from 'node:path';
import type { WebFont } from '~/config/fonts';

export const MAX_PRELOADS = 2;
const FILE_PATTERN = /^\/fonts\/[A-Za-z0-9._-]+\.woff2$/;
const FAMILY_PATTERN = /^[A-Za-z0-9 _-]+$/;

/** Problems with the font list; empty when it is valid. `publicDir` is the site's public/ folder. */
export function validateFonts(fonts: WebFont[], publicDir: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const f of fonts) {
    if (!FAMILY_PATTERN.test(f.family))
      problems.push(`font family "${f.family}": use letters, digits, spaces, _ or - only`);
    if (!FILE_PATTERN.test(f.file)) {
      problems.push(
        `font file "${f.file}": must be our own .woff2 under /fonts/ (no other hosts, no other folders)`,
      );
      continue;
    }
    if (!fs.existsSync(path.join(publicDir, f.file)))
      problems.push(`font file "${f.file}" is missing from public${f.file}`);
    const key = `${f.family}|${f.weight ?? 400}|${f.style ?? 'normal'}`;
    if (seen.has(key))
      problems.push(
        `font "${f.family}" weight ${f.weight ?? 400} ${f.style ?? 'normal'} is listed twice`,
      );
    seen.add(key);
  }
  const preloads = fonts.filter((f) => f.preload).length;
  if (preloads > MAX_PRELOADS)
    problems.push(
      `${preloads} fonts have preload: true; preload at most ${MAX_PRELOADS} (the faces used above the fold)`,
    );
  return problems;
}

/** @font-face rules, every one with font-display: optional. */
export function fontFaceCss(fonts: WebFont[]): string {
  return fonts
    .map((f) =>
      [
        '@font-face{',
        `font-family:'${f.family}';`,
        `src:url('${f.file}') format('woff2');`,
        `font-weight:${f.weight ?? 400};`,
        `font-style:${f.style ?? 'normal'};`,
        'font-display:optional;',
        f.unicodeRange ? `unicode-range:${f.unicodeRange};` : '',
        '}',
      ].join(''),
    )
    .join('');
}

/** Files to preload, in list order. */
export function preloadFiles(fonts: WebFont[]): string[] {
  return fonts.filter((f) => f.preload).map((f) => f.file);
}

/**
 * Problems in hand-written CSS or layout source, for check-fonts:
 * any @font-face outside the font config, and any font preload link.
 */
export function findStrayFontCode(source: string): string[] {
  const out: string[] = [];
  if (/@font-face\s*\{/i.test(source))
    out.push('@font-face rule (declare fonts in src/config/fonts.ts instead)');
  const links = source.match(/<link\b[^>]*>/gi) ?? [];
  if (links.some((l) => /rel=["']?preload/i.test(l) && /as=["']?font/i.test(l)))
    out.push('font preload <link> (set preload: true in src/config/fonts.ts instead)');
  return out;
}
