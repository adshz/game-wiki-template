/**
 * Permalinks: let an article keep a URL other than /<category>/<slug>.
 *
 * Why: sites ported onto this template already have live, indexed URLs that
 * are flat (/codes, /beginner-guide) or nested differently (/fruits/x). Set
 * `permalink: '/codes'` in an article's frontmatter and every link, canonical,
 * breadcrumb, sitemap entry, hreflang alternate, RSS item and llms.txt line
 * uses it, and the route is built only at that path (never also at the
 * default path, so there is no duplicate).
 *
 * Read straight from the MDX files with fs so this stays usable from url.ts
 * (no astro:content import, vitest-loadable). Frontmatter must hold the value
 * on one line: `permalink: '/codes'`. scripts/check-permalinks.ts validates.
 *
 * A permalink is locale-neutral: '/codes' in English becomes '/ja/codes' for
 * a ja article (localizePath adds the prefix). Locale files may set their own
 * permalink; if they don't, the English one applies.
 */
import fs from 'node:fs';
import path from 'node:path';

const CONTENT_DIR = path.join(process.cwd(), 'src', 'content', 'wiki');
const LINE = /^permalink:\s*['"]?(\/[^'"\s#]*)['"]?\s*(?:#.*)?$/m;
export const PERMALINK_PATTERN = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*)(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*$/;

export interface PermalinkMaps {
  /** "category/slug" → "/permalink", per locale ("en", "ja", ...). */
  byEntry: Map<string, Map<string, string>>;
  /** "/permalink" → { category, slug }, per locale. */
  byPath: Map<string, Map<string, { category: string; slug: string }>>;
}

let cache: PermalinkMaps | null = null;

function walk(dir: string, out: string[] = []): string[] {
  if (!fs.existsSync(dir)) return out;
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    if (fs.statSync(p).isDirectory()) walk(p, out);
    else if (name.endsWith('.mdx')) out.push(p);
  }
  return out;
}

/** Frontmatter block of an MDX file, or '' if it has none. */
function frontmatter(src: string): string {
  const m = /^---\r?\n([\s\S]*?)\r?\n---/.exec(src);
  return m ? m[1] : '';
}

export function loadPermalinks(contentDir = CONTENT_DIR): PermalinkMaps {
  const byEntry = new Map<string, Map<string, string>>();
  const byPath = new Map<string, Map<string, { category: string; slug: string }>>();
  for (const file of walk(contentDir)) {
    const rel = path.relative(contentDir, file).split(path.sep);
    if (rel.length < 3) continue; // <locale>/<category>/<slug...>.mdx
    const [locale, category, ...rest] = rel;
    const slug = rest.join('/').replace(/\.mdx$/, '');
    const m = LINE.exec(frontmatter(fs.readFileSync(file, 'utf8')));
    if (!m) continue;
    const link = m[1].replace(/\/+$/, '') || '/';
    if (!byEntry.has(locale)) byEntry.set(locale, new Map());
    if (!byPath.has(locale)) byPath.set(locale, new Map());
    byEntry.get(locale)!.set(`${category}/${slug}`, link);
    byPath.get(locale)!.set(link, { category, slug });
  }
  return { byEntry, byPath };
}

function maps(): PermalinkMaps {
  // Re-read in dev so editing frontmatter takes effect without a restart.
  if (!cache || process.env.NODE_ENV === 'development') cache = loadPermalinks();
  return cache;
}

/** Locale-neutral permalink for an article, or undefined. Falls back to the English one. */
export function permalinkFor(category: string, slug: string, locale = 'en'): string | undefined {
  const { byEntry } = maps();
  const key = `${category}/${slug}`;
  return byEntry.get(locale)?.get(key) ?? byEntry.get('en')?.get(key);
}

/** The article that owns a permalink path (without locale prefix), or undefined. */
export function entryForPermalink(p: string, locale = 'en'): { category: string; slug: string } | undefined {
  const { byPath } = maps();
  const clean = '/' + p.replace(/^\/+|\/+$/g, '');
  return byPath.get(locale)?.get(clean) ?? byPath.get('en')?.get(clean);
}

/** True when some article's permalink takes over the list page path /<category>. */
export function listPathTaken(category: string, locale = 'en'): boolean {
  return entryForPermalink(`/${category}`, locale) !== undefined;
}

/** For tests: reset the cache, optionally preloading maps built from another folder. */
export function _resetPermalinks(preload?: PermalinkMaps): void {
  cache = preload ?? null;
}
