/**
 * pnpm check-permalinks: validates `permalink` frontmatter.
 *
 * Fails when a permalink is malformed, used twice in one locale, written over
 * several lines (src/lib/permalinks.ts reads one line), or collides with a
 * fixed page in src/pages (e.g. /about, /faq, /tags, /recent).
 */
import fs from 'node:fs';
import path from 'node:path';
import { loadPermalinks, PERMALINK_PATTERN } from '../src/lib/permalinks';

const root = process.cwd();
const pagesDir = path.join(root, 'src', 'pages');
const fixed = new Set<string>(['/']);
for (const name of fs.readdirSync(pagesDir)) {
  const m = /^([a-z0-9-]+)\.(astro|ts)$/.exec(name);
  if (m && m[1] !== 'index') fixed.add('/' + m[1].replace(/\.(xml|txt)$/, ''));
  if (fs.statSync(path.join(pagesDir, name)).isDirectory() && !name.startsWith('[')) fixed.add('/' + name);
}

const errors: string[] = [];
const contentDir = path.join(root, 'src', 'content', 'wiki');
const walk = (d: string): string[] =>
  fs.existsSync(d) ? fs.readdirSync(d).flatMap((n) => (fs.statSync(path.join(d, n)).isDirectory() ? walk(path.join(d, n)) : n.endsWith('.mdx') ? [path.join(d, n)] : [])) : [];
for (const f of walk(contentDir)) {
  const fm = /^---\r?\n([\s\S]*?)\r?\n---/.exec(fs.readFileSync(f, 'utf8'))?.[1] ?? '';
  if (/^permalink:\s*$/m.test(fm)) errors.push(`${path.relative(root, f)}: permalink must be on one line, e.g. permalink: '/codes'`);
}
const { byEntry } = loadPermalinks(contentDir);
for (const [locale, entries] of byEntry) {
  const seen = new Map<string, string>();
  for (const [entry, link] of entries) {
    if (!PERMALINK_PATTERN.test(link)) errors.push(`${locale}/${entry}: bad permalink "${link}" (lowercase, hyphens, no trailing slash)`);
    if (fixed.has(link) || link.startsWith('/tags/'))
      errors.push(`${locale}/${entry}: permalink "${link}" collides with a fixed page in src/pages`);
    if (seen.has(link)) errors.push(`${locale}: permalink "${link}" used by both ${seen.get(link)} and ${entry}`);
    seen.set(link, entry);
  }
}
if (errors.length) {
  console.error(errors.map((e) => '✗ ' + e).join('\n'));
  process.exit(1);
}
console.log(`✓ permalinks OK (${[...byEntry.values()].reduce((n, m) => n + m.size, 0)} set)`);
