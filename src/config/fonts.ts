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
 * Point Tailwind's / your CSS font-family at the `family` names below.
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
}

export const fonts: WebFont[] = [];
