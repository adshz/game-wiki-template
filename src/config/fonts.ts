/**
 * Web fonts — the ONLY place a site declares custom fonts.
 *
 * 👉 APPLY TEMPLATE: list your self-hosted .woff2 files here (put them in public/fonts/).
 * Leave the list empty to use the system font stack (fastest, no layout shift).
 *
 * BaseLayout turns this list into @font-face rules and preload links (FontFaces.astro):
 *   - every face gets `font-display: optional`, so a font that arrives after first paint is
 *     simply not swapped in on that visit. The page never re-wraps, so the font causes no layout shift (CLS);
 *   - only faces marked `preload: true` get <link rel="preload">: mark the 1–2 faces used
 *     above the fold (body text, and the heading face if the hero uses it);
 *   - files must be our own: a path under /fonts/ that exists in public/fonts/. The build fails
 *     otherwise, and so does `pnpm check-fonts`.
 *
 * Don't write @font-face rules in CSS files or preload links in layouts: `pnpm check-fonts`
 * fails on both, because that is how the late-swap layout shifts got into the ported wikis.
 * Point Tailwind's / your CSS font-family at the `family` names below, followed by the
 * `<family> Fallback` name for faces that set `fallback`, then a generic family:
 *   font-family: 'Atkinson Hyperlegible', 'Atkinson Hyperlegible Fallback', sans-serif;
 */
export interface WebFont {
  /** CSS font-family name, e.g. 'Atkinson Hyperlegible'. */
  family: string;
  /** Path served from public/, e.g. '/fonts/atkinson-400.woff2'. Must be under /fonts/ and end in .woff2. */
  file: string;
  /** A weight (400) or a variable-font range ('100 900'). Default 400. */
  weight?: number | string;
  /** Default 'normal'. */
  style?: 'normal' | 'italic';
  /** Preload this face: only for faces used above the fold. At most 2 per site. */
  preload?: boolean;
  /** Optional unicode-range, e.g. 'U+0000-00FF' for a Latin subset. */
  unicodeRange?: string;
  /**
   * Optional metric-matched fallback: a local system font scaled to take the same space as this
   * web font, so text set in the fallback wraps exactly like the web font (no shift if it swaps,
   * and the right line breaks when `optional` keeps the fallback). Emitted as an extra face named
   * `<family> Fallback`; put that name second in your font-family stack (see fallbackFamily()).
   * Measure the numbers against your woff2 (docs/fonts.md shows how).
   */
  fallback?: FontFallback;
}

export interface FontFallback {
  /** Local font names to try, in order, e.g. ['Arial', 'ArialMT'] (PostScript names help on macOS). */
  local: string[];
  /** size-adjust in percent, e.g. 98.2. */
  sizeAdjust: number;
  /** ascent-override in percent, e.g. 96.7. */
  ascentOverride?: number;
  /** descent-override in percent, e.g. 29.5. */
  descentOverride?: number;
  /** line-gap-override in percent. Default 0 when ascent/descent are set. */
  lineGapOverride?: number;
}

export const fonts: WebFont[] = [];
