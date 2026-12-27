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
 * Hard cap: MAX_AD_UNITS_PER_PAGE iframes per page view, whatever the markup
 * contains.
 *
 * No fill: if a unit has drawn nothing NO_FILL_CHECK_MS after its frame
 * loaded (script blocked, host unreachable, nothing returned), the slot —
 * label included — turns invisible but keeps its space, so there is no
 * empty labelled box and still no layout shift. The sticky bar is removed
 * instead (it is fixed, so removing it moves nothing). It comes back if the
 * unit draws later.
 */
import { MAX_AD_UNITS_PER_PAGE } from './ads';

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
  frame.addEventListener('load', () => watchFill(doc, box, frame), { once: true });
  box.appendChild(frame);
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

function watchFill(doc: Document, box: HTMLElement, frame: HTMLIFrameElement): void {
  const slot = box.closest<HTMLElement>('.aw-ad');
  const sticky = box.closest<HTMLElement>('[data-aw-sticky]');
  const show = (on: boolean) => {
    if (sticky) {
      sticky.hidden = !on;
      doc.documentElement.classList.toggle('aw-sticky-on', on);
    } else if (slot) {
      slot.style.visibility = on ? '' : 'hidden';
    }
  };
  setTimeout(() => {
    if (hasDrawn(frame)) return;
    show(false);
    // A late creative brings the slot back.
    try {
      const body = frame.contentDocument?.body;
      const Observer = (frame.ownerDocument.defaultView as (Window & typeof globalThis) | null)
        ?.MutationObserver;
      if (!body || !Observer) return;
      const mo = new Observer(() => {
        if (!hasDrawn(frame)) return;
        mo.disconnect();
        show(true);
      });
      mo.observe(body, { childList: true, subtree: true });
    } catch {
      /* leave it hidden */
    }
  }, NO_FILL_CHECK_MS);
}

/** Start watching slots. Safe to call more than once; only the first call does anything. */
export function startAds(win: LoaderWindow): void {
  if (win.__awAdsStarted) return;
  win.__awAdsStarted = true;
  const doc = win.document;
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
        if (mounted >= MAX_AD_UNITS_PER_PAGE) {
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
  if (win.__awConsent) {
    startAds(win);
    return;
  }
  win.document.addEventListener('aw:consent', () => startAds(win), { once: true });
}
