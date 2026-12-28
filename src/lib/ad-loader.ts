/**
 * Client-side loader for Adsterra slots (see AdsterraSlot.astro).
 *
 * Nothing here talks to an ad host until BOTH are true:
 *   1. the visitor accepted the cookie banner (CookieConsent → the
 *      `aw:consent` event / `window.__awConsent`), and
 *   2. the slot is near the viewport (IntersectionObserver, 200px margin).
 *
 * Each unit runs inside its own iframe (srcdoc) with the fixed size the slot
 * already reserved, so a creative can never move the page (CLS 0), units do
 * not clash on Adsterra's global `atOptions`, and — with the sandbox on —
 * a creative cannot redirect the tab unless the visitor clicks it.
 *
 * One key may sit in several slots of a page (both side rails, the sidebar
 * stack): each frame makes its own request, as a second page view would.
 *
 * Safety limit: MAX_AD_FRAMES iframes per page view, whatever the markup
 * contains.
 *
 * Fill: a slot is INVISIBLE, label included, from the moment its frame is
 * created until the unit has drawn something, so a visitor never sees a blank
 * labelled box. Its space stays reserved, so nothing moves either way. A unit
 * that has drawn nothing after NO_FILL_CHECK_MS stays invisible (it comes back
 * if it draws later). When no unit on a page drew at all, that is remembered
 * for the tab and the slots are not shown, and nothing is requested, for
 * NO_FILL_PAUSE_MS.
 *
 * House banners: a visitor who refused advertising gets our own cookie-free
 * banners in the slots instead (src/config/house-ads.ts): plain links built
 * here from a JSON list in the page. No request leaves the site.
 */

/** Upper bound on ad iframes per page view. The full layout uses 11. */
export const MAX_AD_FRAMES = 12;

/** Clicks may open a tab or navigate; nothing may navigate the page on its own. */
export const AD_SANDBOX =
  'allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-forms allow-top-navigation-by-user-activation';

/** How long a unit gets to draw something before its slot is hidden. */
export const NO_FILL_CHECK_MS = 5000;

/** Same shape src/lib/ads.ts accepts: https, plain host and path, key last (or before invoke.js). */
const SAFE_SRC =
  /^https:\/\/[a-z0-9-]+(?:\.[a-z0-9-]+)+(?:\/[a-z0-9._-]+)*\/([a-z0-9]{16,64})(?:\/invoke\.js)?$/i;

export interface SlotData {
  kind: string;
  src: string;
  key: string;
  width?: number;
  height?: number;
}

/** The document an ad iframe renders: Adsterra's own snippet, nothing else. */
export function buildAdDocument(slot: SlotData): string {
  // The key must be the one in the URL: the snippet uses it twice (script
  // path and container id / atOptions) and they have to agree.
  const match = slot.src.match(SAFE_SRC);
  if (!match || match[1] !== slot.key) return '';
  const head =
    '<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden;background:#fff}</style></head><body>';
  const tail = '</body></html>';
  if (slot.kind === 'native') {
    return `${head}<script async fetchpriority="high" data-cfasync="false" src="${slot.src}"></script><div id="container-${slot.key}"></div>${tail}`;
  }
  const options = JSON.stringify({
    key: slot.key,
    format: 'iframe',
    height: Number(slot.height) || 0,
    width: Number(slot.width) || 0,
    params: {},
  });
  return `${head}<script>atOptions = ${options};</script><script data-cfasync="false" src="${slot.src}"></script>${tail}`;
}

interface LoaderWindow {
  document: Document;
  __awConsent?: boolean;
  __awAdsStarted?: boolean;
  IntersectionObserver?: typeof IntersectionObserver;
}

function mount(doc: Document, box: HTMLElement): boolean {
  const data = box.dataset;
  const html = buildAdDocument({
    kind: data.kind ?? '',
    src: data.src ?? '',
    key: data.key ?? '',
    width: Number(data.w),
    height: Number(data.h),
  });
  if (!html) return false;
  const frame = doc.createElement('iframe');
  frame.title = data.label ?? 'Advertisement';
  frame.setAttribute('scrolling', 'no');
  if (data.sandbox !== 'off') frame.setAttribute('sandbox', AD_SANDBOX);
  frame.style.cssText = 'display:block;width:100%;height:100%;border:0;overflow:hidden';
  frame.srcdoc = html;
  box.replaceChildren(frame);
  watchFill(doc, box, frame);
  return true;
}

/** True when the ad document shows anything at all (the frame is same-origin: srcdoc). */
function hasDrawn(frame: HTMLIFrameElement): boolean {
  try {
    const body = frame.contentDocument?.body;
    if (!body) return true;
    return Array.from(body.querySelectorAll('iframe,img,a,canvas,video,div')).some((el) => {
      const r = el.getBoundingClientRect();
      return r.width > 1 && r.height > 1;
    });
  } catch {
    return true; // cannot look inside — assume it filled rather than hide a real ad
  }
}

/** sessionStorage key: time of the last page view on which no unit drew anything. */
const NO_FILL_KEY = 'aw-nofill';
/** After a page view with no fill at all, slots stay collapsed for this long (same tab). */
export const NO_FILL_PAUSE_MS = 10 * 60 * 1000;

/** True when ads recently did not fill for this visitor: slots are not shown, nothing is requested. */
export function noFillPaused(win: { sessionStorage?: Storage }): boolean {
  try {
    const t = Number(win.sessionStorage?.getItem(NO_FILL_KEY) || 0);
    return t > 0 && Date.now() - t < NO_FILL_PAUSE_MS;
  } catch {
    return false;
  }
}

const fillState = { mounted: 0, settled: 0, drawn: 0 };
type Track = (name: string, data?: Record<string, string>) => void;

function watchFill(doc: Document, box: HTMLElement, frame: HTMLIFrameElement): void {
  const slot = box.closest<HTMLElement>('.aw-ad');
  const win = doc.defaultView as (Window & { __awTrack?: Track }) | null;
  const show = (on: boolean) => {
    if (slot) slot.style.visibility = on ? '' : 'hidden';
  };
  const remember = (noFill: boolean) => {
    try {
      if (noFill) win?.sessionStorage?.setItem(NO_FILL_KEY, String(Date.now()));
      else win?.sessionStorage?.removeItem(NO_FILL_KEY);
    } catch {
      /* storage unavailable */
    }
  };
  fillState.mounted += 1;
  show(false);
  const started = Date.now();
  const settle = (drew: boolean) => {
    fillState.settled += 1;
    if (drew) fillState.drawn += 1;
    if (fillState.settled === fillState.mounted && fillState.drawn === 0) remember(true);
  };
  const tick = () => {
    if (hasDrawn(frame)) {
      show(true);
      settle(true);
      // Umami counter: a slot that showed a creative (slot name and size only).
      win?.__awTrack?.('ad-slot-drawn', {
        slot: slot?.getAttribute('data-aw-ad') ?? '',
        format: slot?.getAttribute('data-aw-ad-format') ?? '',
      });
      return;
    }
    if (Date.now() - started < NO_FILL_CHECK_MS) {
      setTimeout(tick, 300);
      return;
    }
    settle(false);
    // A late creative still brings the slot back.
    try {
      const body = frame.contentDocument?.body;
      const Observer = (frame.ownerDocument.defaultView as (Window & typeof globalThis) | null)
        ?.MutationObserver;
      if (!body || !Observer) return;
      const mo = new Observer(() => {
        if (!hasDrawn(frame)) return;
        mo.disconnect();
        show(true);
        remember(false);
      });
      mo.observe(body, { childList: true, subtree: true });
    } catch {
      /* leave it hidden */
    }
  };
  setTimeout(tick, 300);
}

interface HouseAd {
  title: string;
  text?: string;
  href: string;
  image?: string;
}

/**
 * Put our own banners into the slots of a visitor who refused advertising.
 * Rails and the extra sidebar tracks stay hidden (they only show with ads on),
 * so this fills the banner under the header, the in-content slots, the first
 * sidebar slot and the end-of-article slots. Nothing here contacts another host.
 */
export function showHouseAds(doc: Document): void {
  let list: HouseAd[] = [];
  try {
    list = JSON.parse(doc.getElementById('aw-house-ads')?.textContent ?? '[]');
  } catch {
    /* no list */
  }
  if (!Array.isArray(list) || list.length === 0) return;
  doc.documentElement.classList.add('aw-house-on');
  const boxes = Array.from(doc.querySelectorAll<HTMLElement>('[data-aw-ad-box]')).filter(
    (box) => !box.closest('.aw-rail, .aw-side-track') && box.childElementCount === 0,
  );
  boxes.forEach((box, i) => {
    const ad = list[i % list.length];
    const link = doc.createElement('a');
    link.className = 'aw-house';
    link.href = ad.href;
    if (/^https:/.test(ad.href)) link.rel = 'noopener';
    const height = Number(box.dataset.h) || box.offsetHeight;
    if (ad.image && height >= 250) {
      const img = doc.createElement('img');
      img.src = ad.image;
      img.alt = '';
      img.loading = 'lazy';
      link.appendChild(img);
    }
    const title = doc.createElement('b');
    title.textContent = ad.title;
    link.appendChild(title);
    if (ad.text && height >= 90) {
      const text = doc.createElement('span');
      text.textContent = ad.text;
      link.appendChild(text);
    }
    box.appendChild(link);
  });
}

/** Start watching slots. Safe to call more than once; only the first call does anything. */
export function startAds(win: LoaderWindow): void {
  if (win.__awAdsStarted) return;
  win.__awAdsStarted = true;
  const doc = win.document;
  // No fill on a recent page in this tab: keep every slot collapsed and request nothing.
  if (noFillPaused(doc.defaultView ?? {})) return;
  doc.documentElement.classList.remove('aw-house-on');
  doc.documentElement.classList.add('aw-ads-on');

  const boxes = Array.from(doc.querySelectorAll<HTMLElement>('[data-aw-ad-box]'));
  const IO = win.IntersectionObserver;
  if (boxes.length === 0 || !IO) return;

  let mounted = 0;
  const observer = new IO(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const box = entry.target as HTMLElement;
        observer.unobserve(box);
        if (mounted >= MAX_AD_FRAMES) {
          observer.disconnect();
          return;
        }
        if (mount(doc, box)) mounted += 1;
      }
    },
    { rootMargin: '200px 0px' },
  );
  for (const box of boxes) observer.observe(box);
}

/** Wire the loader to the consent gate. Called once per page by AdsterraSlot's script. */
export function initAds(win: LoaderWindow): void {
  const doc = win.document;
  if (win.__awConsent) {
    startAds(win);
    return;
  }
  doc.addEventListener('aw:consent', () => startAds(win), { once: true });
  // Advertising refused, now or on an earlier visit: our own banners instead.
  const refused = (choice: unknown) => choice === 'declined' || choice === 'stats';
  let stored: string | null = null;
  try {
    stored = doc.defaultView?.localStorage?.getItem('aw-cookie-consent') ?? null;
  } catch {
    /* storage unavailable */
  }
  if (refused(stored)) showHouseAds(doc);
  doc.addEventListener('aw:consent-change', (e) => {
    const choice = (e as CustomEvent<{ ads?: boolean }>).detail;
    if (choice && !choice.ads && !win.__awConsent) showHouseAds(doc);
  });
}
