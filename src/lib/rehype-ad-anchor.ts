/**
 * rehype-ad-anchor — marks the spots for the in-content ads of an MDX article.
 *
 * Leaves empty `<aw-ad-anchor>` elements between top-level sections:
 *   1. before the second H2, so the first unit comes right after the opening
 *      section (never above it);
 *   2. before a later H2, only when at least SECOND_UNIT_GAP_WORDS words of
 *      body text lie between the two anchors (about 1,400px of plain prose on
 *      a desktop, more on a phone: over one screen on either) and
 *      MIN_WORDS_AFTER words follow it, so the second unit is neither close to
 *      the first nor at the very end of the page.
 *
 * ArticlePage maps the tag to the InContentAd component (or to nothing when
 * the page gets no ads), so each slot is part of the static HTML with its
 * height reserved: no client-side DOM moving, no layout shift.
 *
 * Articles with fewer than two top-level H2s get no anchor here. That is the
 * case for pages built from data components, whose headings sit inside the
 * components; ArticlePage places their units in the browser instead.
 *
 * This plugin knows nothing about providers or keys: with ads off the tag
 * renders as nothing.
 */
interface HastNode {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export const AD_ANCHOR_TAG = 'aw-ad-anchor';
/** Body words between the first and the second in-content unit, at least. */
export const SECOND_UNIT_GAP_WORDS = 500;
/** Body words that must follow the second unit. */
export const MIN_WORDS_AFTER = 120;

const CJK_RE = /[\u3040-\u30ff\u3400-\u9fff\uac00-\ud7af]/g;

/** Words of visible text under a node. Two CJK characters count as one word, as elsewhere. */
function words(node: HastNode): number {
  if (node.type === 'text') {
    const text = node.value ?? '';
    const cjk = text.match(CJK_RE)?.length ?? 0;
    return text.replace(CJK_RE, ' ').split(/\s+/).filter(Boolean).length + Math.floor(cjk / 2);
  }
  return (node.children ?? []).reduce((sum, child) => sum + words(child), 0);
}

const anchor = (n: number): HastNode => ({
  type: 'element',
  tagName: AD_ANCHOR_TAG,
  properties: { n: String(n) },
  children: [],
});

export function rehypeAdAnchor() {
  return (tree: HastNode) => {
    const children = tree.children ?? [];
    const h2s: number[] = [];
    children.forEach((node, i) => {
      if (node.type === 'element' && node.tagName === 'h2') h2s.push(i);
    });
    if (h2s.length < 2) return;

    const first = h2s[1];
    const span = (from: number, to: number) =>
      children.slice(from, to).reduce((sum, node) => sum + words(node), 0);
    const second = h2s
      .slice(2)
      .find(
        (at) =>
          span(first, at) >= SECOND_UNIT_GAP_WORDS && span(at, children.length) >= MIN_WORDS_AFTER,
      );

    // Later index first, so the earlier one stays valid.
    if (second !== undefined) children.splice(second, 0, anchor(2));
    children.splice(first, 0, anchor(1));
  };
}
