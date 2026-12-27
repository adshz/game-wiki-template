/**
 * pnpm check-fonts: web fonts follow the rules in src/config/fonts.ts.
 *
 * Fails when:
 *   - a font in src/config/fonts.ts is not our own .woff2 under /fonts/, is missing from public/,
 *     is listed twice, or more than 2 fonts have preload: true;
 *   - any file in src/ (CSS, Astro, TS, MDX) has its own @font-face rule or font preload <link>.
 *     Those bypass font-display: optional and caused the late-swap layout shifts on ported wikis.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fonts } from '../src/config/fonts';
import { findStrayFontCode, validateFonts } from '../src/lib/fonts';

const root = process.cwd();
const errors = validateFonts(fonts, path.join(root, 'public')).map(
  (p) => `src/config/fonts.ts: ${p}`,
);
// The two files that implement the rules are allowed to mention them.
const allowed = new Set(['src/components/layout/FontFaces.astro', 'src/lib/fonts.ts']);
const walk = (d: string): string[] =>
  fs.readdirSync(d).flatMap((n) => {
    const p = path.join(d, n);
    return fs.statSync(p).isDirectory()
      ? walk(p)
      : /\.(css|scss|astro|ts|tsx|mdx)$/.test(n)
        ? [p]
        : [];
  });
for (const f of walk(path.join(root, 'src'))) {
  const rel = path.relative(root, f).split(path.sep).join('/');
  if (allowed.has(rel)) continue;
  for (const p of findStrayFontCode(fs.readFileSync(f, 'utf8'))) errors.push(`${rel}: ${p}`);
}
if (errors.length) {
  console.error(errors.map((e) => '✗ ' + e).join('\n'));
  process.exit(1);
}
console.log(
  `✓ fonts OK (${fonts.length} declared, ${fonts.filter((f) => f.preload).length} preloaded, all font-display: optional)`,
);
