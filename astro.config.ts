import { defineConfig } from 'astro/config';
import type { AstroIntegration } from 'astro';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import mdx from '@astrojs/mdx';
import sitemap from '@astrojs/sitemap';
import tailwind from '@astrojs/tailwind';
import icon from 'astro-icon';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { locales, defaultLocale } from './src/i18n/routing';
import { rehypeAdAnchor } from './src/lib/rehype-ad-anchor';
import { resolveAdConfig, adsEnabled } from './src/lib/ads';
import { privacyBuildProblems } from './src/lib/ad-privacy';

// Vite's own .env reader, taken from the copy Astro builds with (vite is not a direct dependency).
const nodeRequire = createRequire(import.meta.url);
const { loadEnv } = createRequire(nodeRequire.resolve('astro/package.json'))('vite') as {
  loadEnv: (mode: string, dir: string, prefix: string) => Record<string, string>;
};

/**
 * Build a map of page path → lastmod ISO date, read from MDX frontmatter
 * (`lastModified` falling back to `date`). Used by the sitemap `serialize`
 * hook so Google gets the one sitemap field it actually trusts for crawl
 * scheduling (Google Search Central docs).
 *
 * Also collects `noindex: true` article paths — pages excluded from search
 * must not appear in the sitemap (rss.xml/llms.txt already filter them; this
 * closes the loop for the third generator).
 *
 * Plain fs scan at config time — `astro:content` is not importable here.
 */
function buildLastmodMap(noindexPaths: Set<string>): Map<string, string> {
  const map = new Map<string, string>();
  const base = path.resolve('./src/content/wiki');
  if (!fs.existsSync(base)) return map;

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(p);
        continue;
      }
      if (!entry.name.endsWith('.mdx')) continue;
      const src = fs.readFileSync(p, 'utf8');
      // Drafts never publish — their dates must not leak into list-page
      // lastmod (would tell Google a page updated that didn't).
      if (/^draft:\s*true\s*$/m.test(src.split('---')[1] ?? '')) continue;
      const fm = src.split('---')[1] ?? '';
      const lm = fm.match(/^lastModified:\s*(.+)$/m)?.[1]?.trim();
      const dt = fm.match(/^date:\s*(.+)$/m)?.[1]?.trim();
      const iso = (lm || dt || '').replace(/['"]/g, '');
      if (!iso) continue;
      const date = new Date(iso);
      if (Number.isNaN(date.getTime())) continue;

      // Path relative to the content base → locale/category/slug.
      const rel = path.relative(base, p).replace(/\.mdx$/, '');
      const [loc, cat, ...rest] = rel.split(path.sep);
      const slugPath = rest.join('/');
      const articlePath =
        loc === defaultLocale ? `/${cat}/${slugPath}` : `/${loc}/${cat}/${slugPath}`;
      if (/^noindex:\s*true\s*$/m.test(fm)) noindexPaths.add(articlePath);
      map.set(articlePath, date.toISOString());

      // List pages: newest article in the category wins.
      const listPath = loc === defaultLocale ? `/${cat}` : `/${loc}/${cat}`;
      const existing = map.get(listPath);
      if (!existing || existing < date.toISOString()) {
        map.set(listPath, date.toISOString());
      }
    }
  };
  walk(base);
  return map;
}

/**
 * Fails the build when ads are on and a Privacy page leaves them out or says
 * the site has none (rules in src/lib/ad-privacy.ts). A site with its own
 * Privacy page file gets the right text by rendering <AdPrivacy />.
 */
function adPrivacyGuard(): AstroIntegration {
  return {
    name: 'ad-privacy-guard',
    hooks: {
      'astro:build:done': ({ dir }) => {
        // The same values the pages were built with: .env files, then the real environment.
        const env = { ...loadEnv('production', process.cwd(), 'PUBLIC_'), ...process.env };
        const config = resolveAdConfig(env);
        if (!adsEnabled(config)) return;
        const problems = privacyBuildProblems(fileURLToPath(dir), config.provider);
        if (problems.length === 0) return;
        throw new Error(
          `Privacy page does not match the ads this build shows (PUBLIC_AD_PROVIDER=${config.provider}):\n` +
            problems.map((p) => `  - ${p}`).join('\n') +
            '\nFix: render <AdPrivacy /> from ~/components/ads/AdPrivacy.astro in the Privacy page and remove the wording above. See docs/ads.md, "Privacy page".',
        );
      },
    },
  };
}

const noindexPaths = new Set<string>();
const lastmodMap = buildLastmodMap(noindexPaths);

// https://astro.build/config
export default defineConfig({
  site: process.env.SITE_URL || 'https://anvilwiki.pages.dev',
  output: 'static',
  trailingSlash: 'never',
  image: {
    // Emit explicit width/height on responsive <Image> output to prevent CLS.
    responsiveStyles: true,
  },
  // Prefetch all internal links on hover — faster page transitions, no
  // View Transitions runtime needed. Adds a small IntersectionObserver script.
  prefetch: {
    prefetchAll: true,
    defaultStrategy: 'hover',
  },
  i18n: {
    // Spread to convert readonly tuple to mutable array (Astro's Locales type).
    locales: [...locales],
    defaultLocale,
    routing: {
      prefixDefaultLocale: false,
    },
  },
  markdown: {
    // Marks the mid-article ad position (renders as nothing while ads are off).
    rehypePlugins: [rehypeAdAnchor],
  },
  integrations: [
    mdx(),
    sitemap({
      i18n: {
        defaultLocale,
        locales: Object.fromEntries(locales.map((l) => [l, l])),
      },
      // noindex articles stay out of the sitemap (self-contradictory signal
      // otherwise — the page asks not to be indexed while the sitemap submits it).
      filter: (url) => !noindexPaths.has(decodeURIComponent(new URL(url).pathname)),
      // Inject <lastmod> from article frontmatter (see buildLastmodMap).
      serialize(item) {
        try {
          // Decode: non-ASCII slugs (CJK filenames) come percent-encoded in
          // item.url, while lastmodMap keys are raw filesystem names —
          // without decoding the lookup silently misses.
          const pagePath = decodeURIComponent(new URL(item.url).pathname);
          const lm = lastmodMap.get(pagePath);
          if (lm) item.lastmod = lm;
        } catch {
          /* non-URL entries keep default behavior */
        }
        return item;
      },
    }),
    tailwind({ applyBaseStyles: false }),
    icon(),
    adPrivacyGuard(),
  ],
  vite: {
    resolve: {
      alias: {
        '~': '/src',
      },
    },
  },
});
