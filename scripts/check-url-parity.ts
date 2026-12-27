/**
 * pnpm check-url-parity <old-urls>: no live URL may go missing in a port.
 *
 * <old-urls> is a sitemap.xml file or URL, or a text file with one URL or path
 * per line (take it from the live site BEFORE the port:
 *   curl -s https://<site>/sitemap.xml > old-sitemap.xml).
 * Every old path must exist in dist/ (as <path>.html, <path>/index.html or a
 * file), or be the source of a 301 in dist/_redirects. Run after `pnpm build`.
 * Also lists new paths that the old site did not have (for information).
 */
import fs from 'node:fs';
import path from 'node:path';

const src = process.argv[2];
if (!src) {
  console.error('usage: pnpm check-url-parity <old-sitemap.xml | url | urls.txt>');
  process.exit(2);
}
const text = /^https?:\/\//.test(src) ? await (await fetch(src)).text() : fs.readFileSync(src, 'utf8');
const urls = /<loc>/.test(text)
  ? [...text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)].map((m) => m[1])
  : text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'));
const toPath = (u: string) => {
  const p = /^https?:\/\//.test(u) ? new URL(u).pathname : u;
  return p === '/' ? '/' : p.replace(/\/+$/, '');
};
const dist = path.join(process.cwd(), 'dist');
if (!fs.existsSync(dist)) {
  console.error('dist/ not found: run pnpm build first');
  process.exit(2);
}
const redirects = new Set<string>();
const rf = path.join(dist, '_redirects');
if (fs.existsSync(rf))
  for (const line of fs.readFileSync(rf, 'utf8').split(/\r?\n/)) {
    const [from, , code] = line.trim().split(/\s+/);
    if (from && !from.startsWith('#') && (code === '301' || code === '308')) redirects.add(from.replace(/\/+$/, '') || '/');
  }
const exists = (p: string) =>
  p === '/'
    ? fs.existsSync(path.join(dist, 'index.html'))
    : [`${p}.html`, `${p}/index.html`, p].some((c) => fs.existsSync(path.join(dist, c)) && fs.statSync(path.join(dist, c)).isFile());
const missing = urls.map(toPath).filter((p) => !exists(p) && !redirects.has(p));
const builtSitemap = path.join(dist, 'sitemap-0.xml');
const newPaths = fs.existsSync(builtSitemap)
  ? [...fs.readFileSync(builtSitemap, 'utf8').matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => toPath(m[1])).filter((p) => !urls.map(toPath).includes(p))
  : [];
if (newPaths.length) console.log(`ℹ ${newPaths.length} new paths not on the old site:\n  ` + newPaths.join('\n  '));
if (missing.length) {
  console.error(`✗ ${missing.length} of ${urls.length} old URLs are missing (add the page, a permalink, or a 301 in public/_redirects):\n  ` + missing.join('\n  '));
  process.exit(1);
}
console.log(`✓ URL parity OK: all ${urls.length} old URLs resolve`);
