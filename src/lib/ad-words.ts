/**
 * Word count of an article AS RENDERED — for the "no ads on pages under
 * ~300 words" rule (planArticleAds in ./ads).
 *
 * Counting the MDX source alone undercounts pages whose content comes from
 * components (data tables, calculators, cards): a page with 1,500 rendered
 * words can have a 200-word source. So the article body is rendered once
 * more, to a string, and its text is counted. Build-time only; the extra
 * render never reaches the page.
 *
 * Astro-only module (uses the container API), kept apart from ./ads so that
 * file stays importable in plain unit tests.
 */
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { loadRenderers } from 'astro:container';
import { getContainerRenderer as mdxContainerRenderer } from '@astrojs/mdx';
import type { AstroComponentFactory } from 'astro/runtime/server/index.js';
import { countHtmlWords } from './ads';

let containerPromise: Promise<AstroContainer> | undefined;
function getContainer(): Promise<AstroContainer> {
  containerPromise ??= loadRenderers([mdxContainerRenderer()]).then((renderers) =>
    AstroContainer.create({ renderers }),
  );
  return containerPromise;
}

/** Rendered word count of an entry's `Content`; 0 if it cannot be rendered on its own. */
export async function countRenderedWords(
  Content: AstroComponentFactory,
  locale = 'en',
): Promise<number> {
  try {
    const container = await getContainer();
    return countHtmlWords(await container.renderToString(Content), locale);
  } catch {
    return 0;
  }
}
