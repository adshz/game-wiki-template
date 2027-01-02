# Phones and tablets

Most readers of a game wiki are on a phone, next to the game. `src/components/layout/MobileBase.astro` holds
what every site needs there. It changes sizes and behaviour only, never colours or fonts, so it works under any
header. It is the last thing in `<head>` (see `BaseLayout.astro`).

## What it does

| Rule | Why |
| --- | --- |
| Header controls, copy buttons and fold-out headings are at least 44px. Footer, breadcrumb and contents links are at least 32px. | Small targets are missed or hit by mistake. WCAG 2.2 asks for 24px. |
| Header links never shrink (`flex-shrink: 0`). | A link that may shrink slides under the next one. |
| A nav that scrolls sideways fades at the edge that hides more, and starts at the current page. | Without a sign, readers don't know there are more links. |
| A `<details>` menu in the header closes with Escape, a tap outside, or when the screen gets wide. It scrolls inside when it is taller than the screen and is moved in when it would stick out at the side. | A menu needs more than one way out. |
| The header stops sticking when the screen is under 600px high. | A phone held sideways is about 390px high. |
| The bottom ad bar uses the 320x50 unit on a screen under 500px high. | The 728x90 bar took 30% of it. |
| Search has a Close button, and its results stay above the on-screen keyboard. | The keyboard covers anything sized with `100vh`. |

Sticky header? Pass its height so a jump to a heading doesn't end up under it: `<MobileBase anchor="6.5rem" />`.
Leave it out when the headings already have a `scroll-margin-top`.

## Check it

```bash
pnpm build
PLAYWRIGHT_FROM=/path/with/playwright-core pnpm check-mobile dist --verbose
```

It opens the home page and one page per section at 320x568, 390x844, 844x390, 768x1024 and 1180x820 in WebKit,
the engine of the iPhone. `--all` opens every page, `--engine chromium` is for Android.

| Finding | Usual fix |
| --- | --- |
| `page-sideways` | Something is wider than the screen: give the grid column `minmax(0, 1fr)`, the flex child `min-width: 0`, or the table a wrapper that scrolls |
| `header-overlap` | Put the links on a second row at that width |
| `header-off-screen` | The row is too full for a small phone: hide the tagline or shorten the site name there |
| `header-off-centre` | The name uses `align-items: baseline`: give it `min-height: 0` and `padding-block: calc((44px - 1lh) / 2)` |
| `header-tap`, `copy-tap`, `small-tap` | `min-height`; links inside a sentence don't count |
| `anchor-hidden` | `anchor` on `<MobileBase>` |
| `bars-cover`, `header-tall` | Header and bottom bars take over 28% of the height: don't let both stick |
| `end-covered` | Bottom padding on the page, as high as the fixed bar |
| `input-zoom` | Inputs need 16px text, or an iPhone zooms in and stays there |
| `menu-*`, `search-*`, `consent-*` | It doesn't open, close, or fit |

It can't replace a real phone. Before a big change goes live, open the site on one.

## Names that clash with Tailwind

Don't name your own class `fixed`, `static`, `hidden`, `block`, `table` or `container`. `<table class="fixed">`
meant "equal columns" on one wiki; Tailwind made it `position: fixed`, and the table sat over the article.
