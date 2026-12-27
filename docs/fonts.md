# Web fonts

Custom fonts are declared in one place, `src/config/fonts.ts`. `BaseLayout` turns that list into
`@font-face` rules and preload links through `src/components/layout/FontFaces.astro`.

```ts
// src/config/fonts.ts
export const fonts: WebFont[] = [
  { family: 'Atkinson Hyperlegible', file: '/fonts/atkinson-400.woff2', preload: true }, // body text, above the fold
  { family: 'Atkinson Hyperlegible', file: '/fonts/atkinson-700.woff2', weight: 700 },
  { family: 'Lilita One', file: '/fonts/lilita-one.woff2', preload: true },              // hero heading
];
```

Then point your CSS or Tailwind `font-family` at those family names. Leave the list empty to keep
the system font stack, which is the fastest option and never shifts the layout.

## Metric-matched fallbacks (optional, per face)

With `font-display: optional`, a visitor whose font arrives late reads the page in the fallback font,
and a fallback that is wider or taller than the web font changes where lines break. Eldforge's real
cause was Arial running 14% wider than Atkinson Hyperlegible: the nav wrapped to two lines and pushed
the page down by 0.52. A `fallback` scales a local system font to the web font's metrics:

```ts
{
  family: 'Atkinson Hyperlegible', file: '/fonts/atkinson-400.woff2', preload: true,
  fallback: { local: ['Arial', 'ArialMT'], sizeAdjust: 98.2, ascentOverride: 96.7, descentOverride: 29.5 },
},
```

This emits an extra face, `'Atkinson Hyperlegible Fallback'`, with `src: local(...)` and the overrides
(`line-gap-override: 0%` is added when ascent/descent are set). Put it second in the stack:

```css
font-family: 'Atkinson Hyperlegible', 'Atkinson Hyperlegible Fallback', sans-serif;
```

Working out the numbers from the two fonts' metrics (`unitsPerEm`, `ascender`, `descender`, and the average
advance width of ordinary text, `avgWidth`):

- `sizeAdjust` = 100 × (web avgWidth / web unitsPerEm) ÷ (fallback avgWidth / fallback unitsPerEm)
- `ascentOverride` = 100 × (web ascender / web unitsPerEm) ÷ (sizeAdjust / 100)
- `descentOverride` = 100 × (|web descender| / web unitsPerEm) ÷ (sizeAdjust / 100)

Then check by eye: render the same paragraph in both fonts at 1366px wide. Line breaks and block height
should match. Common local fallbacks: `Arial`/`ArialMT` (sans), `Arial Bold`/`Arial-BoldMT`,
`Georgia` (serif), `Arial Black`/`Arial-Black` (heavy display faces). Each weight takes its own numbers.

## The rules, and why

| Rule | Enforced by | Why |
|---|---|---|
| Every face gets `font-display: optional` | `fontFaceCss()` always writes it | A font that arrives after first paint is not swapped in on that visit, so headings and the nav never re-wrap. Late swaps (`swap`) caused desktop layout shift of 0.10–0.52 on ported wikis, where the nav and the sidebar moved when the font landed. |
| Preload only the faces used above the fold, at most 2 | the build (`validateFonts`) and `pnpm check-fonts` | Preloads compete with the page for bandwidth, and a preloaded face is ready in time for `optional` to use it on the first visit. |
| A `fallback`, when set, has at least one safe local font name and percentages in range | the build and `pnpm check-fonts` | The overrides are written into CSS. |
| Own files only: `.woff2` under `/fonts/` that exist in `public/fonts/` | the build fails, and so does `pnpm check-fonts` | Two ports copied another site's preload lines and preloaded files they did not have (404s). |
| No `@font-face` rule or font preload `<link>` anywhere else in `src/` | `pnpm check-fonts` (also in CI) | Hand-written rules bypass all of the above. |

## Checking a site

- `pnpm check-fonts` checks the config and scans `src/` for stray `@font-face` rules and font preloads.
- `pnpm build` fails with a list of problems if a font file is missing or isn't one of our own.
- After deploy, measure layout shift at desktop width (1366×768) as well as mobile. A font swap that
  re-wraps a wide nav often shows only on desktop.

## Porting a site that already has fonts

1. Move each face from the old `@font-face` rules into `src/config/fonts.ts`, keeping the same family names.
2. Delete the old `@font-face` rules and any `<link rel="preload" as="font">` lines.
3. Mark `preload: true` on the body face and on the hero or heading face if the hero uses it.
4. Run `pnpm check-fonts && pnpm build`.
