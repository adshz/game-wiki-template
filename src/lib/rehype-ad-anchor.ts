/**
 * rehype-ad-anchor — marks the mid-article spot for the in-content ad.
 *
 * Inserts one empty `<aw-ad-anchor>` element before a middle H2 of every MDX
 * article. ArticlePage maps that tag to the InContentAd component (or to
 * nothing when the page gets no ads), so the slot is part of the static HTML
 * with its height reserved — no client-side DOM moving, no layout shift.
 *
 * The anchor never goes before the first H2: the opening section stays
 * uninterrupted, and nothing sits above the quick answer / codes card.
 * Articles with fewer than two H2s get no anchor (no mid-article ad).
 *
 * This plugin knows nothing about providers or keys — with ads off the tag
 * renders as nothing.
 */
interface HastNode {
  type: string;
  tagName?: string;
  properties?: Record<string, unknown>;
  children?: HastNode[];
}

export const AD_ANCHOR_TAG = 'aw-ad-anchor';

export function rehypeAdAnchor() {
  return (tree: HastNode) => {
    const children = tree.children ?? [];
    const h2s: number[] = [];
    children.forEach((node, i) => {
      if (node.type === 'element' && node.tagName === 'h2') h2s.push(i);
    });
    if (h2s.length < 2) return;
    const at = h2s[Math.floor(h2s.length / 2)];
    children.splice(at, 0, {
      type: 'element',
      tagName: AD_ANCHOR_TAG,
      properties: {},
      children: [],
    });
  };
}
