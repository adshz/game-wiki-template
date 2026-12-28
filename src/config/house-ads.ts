/**
 * House banners — our own cookie-free banners, shown in the ad slots of a
 * visitor who chose "Do not consent" (or switched Advertising off), so the
 * slots are not left empty. They are plain links built by the page itself:
 * no ad network, no cookie, no request to another host.
 *
 * 👉 APPLY TEMPLATE: replace the default with links to your other wikis or
 * to pages of this site you want to promote. The slots take them in turn.
 *
 *   title   bold line (keep it short: the smallest slot is 320x50)
 *   text    optional second line, shown where the slot is tall enough
 *   href    a path on this site ("/guides") or a full https:// URL
 *   image   optional picture from this site's own files ("/images/x.webp"),
 *           shown in slots at least 250px tall. Never a URL on another host.
 *
 * An empty list switches house banners off: after "Do not consent" the slots
 * are then simply not shown.
 */
import { site } from './site';

export interface HouseAd {
  title: string;
  text?: string;
  href: string;
  image?: string;
}

export const houseAds: HouseAd[] = [
  { title: `More ${site.game.name} guides`, text: `Browse everything on ${site.name}`, href: '/' },
  { title: 'Latest updates', text: 'See what changed most recently', href: '/recent' },
];

/** Entries that are safe to render: own path or https link, own-file image only. */
export function usableHouseAds(list: readonly HouseAd[] = houseAds): HouseAd[] {
  const ownPath = (v: string) => /^\/(?!\/)[^\s"'<>]*$/.test(v);
  const link = (v: string) => ownPath(v) || /^https:\/\/[^\s"'<>]+$/.test(v);
  return list
    .filter((ad) => !!ad.title?.trim() && link(ad.href))
    .map(({ title, text, href, image }) => ({
      title: title.trim(),
      ...(text?.trim() ? { text: text.trim() } : {}),
      href,
      ...(image && ownPath(image) ? { image } : {}),
    }));
}
