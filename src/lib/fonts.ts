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
const LOCAL_PATTERN = /^[A-Za-z0-9 _-]+$/;

/** Name of the metric-matched fallback face for a family. */
export const fallbackFamily = (family: string): string => `${family} Fallback`;

function fallbackProblems(f: WebFont): string[] {
  const fb = f.fallback;
  if (!fb) return [];
  const out: string[] = [];
  const name = `font "${f.family}" fallback`;
  if (!fb.local.length) out.push(`${name}: list at least one local font name`);
  for (const l of fb.local)
    if (!LOCAL_PATTERN.test(l))
      out.push(
        `${name}: local font name "${l}" has characters other than letters, digits, spaces, _ or -`,
      );
  const pct = (v: number | undefined, label: string, min: number, max: number) => {
    if (v === undefined) return;
    if (!Number.isFinite(v) || v < min || v > max)
      out.push(`${name}: ${label} ${v} must be a percentage from ${min} to ${max}`);
  };
  pct(fb.sizeAdjust, 'sizeAdjust', 1, 300);
  if (fb.sizeAdjust === undefined) out.push(`${name}: sizeAdjust is required`);
  pct(fb.ascentOverride, 'ascentOverride', 0, 200);
  pct(fb.descentOverride, 'descentOverride', 0, 200);
  pct(fb.lineGapOverride, 'lineGapOverride', 0, 200);
  return out;
}

/** Problems with the font list; empty when it is valid. `publicDir` is the site's public/ folder. */
export function validateFonts(fonts: WebFont[], publicDir: string): string[] {
  const problems: string[] = [];
  const seen = new Set<string>();
  for (const f of fonts) {
    if (!FAMILY_PATTERN.test(f.family))
      problems.push(`font family "${f.family}": use letters, digits, spaces, _ or - only`);
    problems.push(...fallbackProblems(f));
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

const pctValue = (v: number) => `${Number(v.toFixed(2))}%`;

/** The metric-matched fallback face for one web font, or '' if it has none. */
export function fallbackFaceCss(f: WebFont): string {
  const fb = f.fallback;
  if (!fb) return '';
  const hasMetrics = fb.ascentOverride !== undefined || fb.descentOverride !== undefined;
  return [
    '@font-face{',
    `font-family:'${fallbackFamily(f.family)}';`,
    `src:${fb.local.map((l) => `local('${l}')`).join(',')};`,
    `font-weight:${f.weight ?? 400};`,
    `font-style:${f.style ?? 'normal'};`,
    `size-adjust:${pctValue(fb.sizeAdjust)};`,
    fb.ascentOverride !== undefined ? `ascent-override:${pctValue(fb.ascentOverride)};` : '',
    fb.descentOverride !== undefined ? `descent-override:${pctValue(fb.descentOverride)};` : '',
    fb.lineGapOverride !== undefined
      ? `line-gap-override:${pctValue(fb.lineGapOverride)};`
      : hasMetrics
        ? 'line-gap-override:0%;'
        : '',
    '}',
  ].join('');
}

/** @font-face rules, every web font with font-display: optional, plus any metric-matched fallbacks. */
export function fontFaceCss(fonts: WebFont[]): string {
  const faces = fonts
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
  return faces + fonts.map(fallbackFaceCss).join('');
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
