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

## The rules, and why

| Rule | Enforced by | Why |
|---|---|---|
| Every face gets `font-display: optional` | `fontFaceCss()` always writes it | A font that arrives after first paint is not swapped in on that visit, so headings and the nav never re-wrap. Late swaps (`swap`) caused desktop layout shift of 0.10–0.52 on ported wikis, where the nav and the sidebar moved when the font landed. |
| Preload only the faces used above the fold, at most 2 | the build (`validateFonts`) and `pnpm check-fonts` | Preloads compete with the page for bandwidth, and a preloaded face is ready in time for `optional` to use it on the first visit. |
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
