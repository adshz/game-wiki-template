import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { WebFont } from '../src/config/fonts';
import { fonts as configured } from '../src/config/fonts';
import {
  findStrayFontCode,
  fontFaceCss,
  MAX_PRELOADS,
  preloadFiles,
  validateFonts,
} from '../src/lib/fonts';

let pub = '';
beforeAll(() => {
  pub = fs.mkdtempSync(path.join(os.tmpdir(), 'fonts-'));
  fs.mkdirSync(path.join(pub, 'fonts'));
  for (const f of ['body-400.woff2', 'body-700.woff2', 'head.woff2'])
    fs.writeFileSync(path.join(pub, 'fonts', f), '');
});
afterAll(() => fs.rmSync(pub, { recursive: true, force: true }));

const body: WebFont = { family: 'Body Sans', file: '/fonts/body-400.woff2', preload: true };
const bold: WebFont = { family: 'Body Sans', file: '/fonts/body-700.woff2', weight: 700 };
const head: WebFont = {
  family: 'Head Display',
  file: '/fonts/head.woff2',
  weight: '100 900',
  preload: true,
};

describe('validateFonts', () => {
  it('accepts own files that exist, with at most 2 preloads', () => {
    expect(validateFonts([body, bold, head], pub)).toEqual([]);
  });
  it('rejects files on other hosts or outside /fonts/', () => {
    const p = validateFonts(
      [
        { family: 'X', file: 'https://fonts.gstatic.com/x.woff2' },
        { family: 'Y', file: '/x.woff2' },
      ],
      pub,
    );
    expect(p).toHaveLength(2);
    expect(p[0]).toMatch(/our own \.woff2 under \/fonts\//);
  });
  it('rejects a missing file (the copied-preload bug)', () => {
    expect(validateFonts([{ family: 'Alfa', file: '/fonts/alfa-slab-one.woff2' }], pub)[0]).toMatch(
      /missing from public\/fonts\/alfa-slab-one\.woff2/,
    );
  });
  it(`rejects more than ${MAX_PRELOADS} preloads`, () => {
    expect(validateFonts([body, { ...bold, preload: true }, head], pub).join()).toMatch(
      /3 fonts have preload/,
    );
  });
  it('rejects the same face listed twice', () => {
    expect(validateFonts([body, { ...body, preload: false }], pub).join()).toMatch(/listed twice/);
  });
  it('rejects unsafe family names', () => {
    expect(validateFonts([{ ...body, family: "Evil'};" }], pub).join()).toMatch(/font family/);
  });
});

describe('fontFaceCss', () => {
  it('always uses font-display: optional', () => {
    const css = fontFaceCss([body, bold, head]);
    expect(css.match(/@font-face/g)).toHaveLength(3);
    expect(css.match(/font-display:optional/g)).toHaveLength(3);
    expect(css).not.toMatch(/swap|fallback|block/);
  });
  it('writes weight, style, file and unicode-range', () => {
    const css = fontFaceCss([{ ...head, style: 'italic', unicodeRange: 'U+0000-00FF' }]);
    expect(css).toContain("src:url('/fonts/head.woff2') format('woff2')");
    expect(css).toContain('font-weight:100 900;');
    expect(css).toContain('font-style:italic;');
    expect(css).toContain('unicode-range:U+0000-00FF;');
  });
  it('is empty with no fonts (system stack)', () => {
    expect(fontFaceCss([])).toBe('');
  });
});

describe('preloadFiles', () => {
  it('lists only faces marked preload, in order', () => {
    expect(preloadFiles([body, bold, head])).toEqual([
      '/fonts/body-400.woff2',
      '/fonts/head.woff2',
    ]);
  });
});

describe('findStrayFontCode', () => {
  it('flags @font-face in CSS, whatever the font-display', () => {
    expect(
      findStrayFontCode(
        "@font-face { font-family: 'A'; src: url('/fonts/a.woff2'); font-display: swap; }",
      ),
    ).toHaveLength(1);
  });
  it('flags a hand-written font preload link', () => {
    expect(
      findStrayFontCode(
        '<link rel="preload" href="/fonts/a.woff2" as="font" type="font/woff2" crossorigin />',
      ),
    ).toHaveLength(1);
  });
  it('ignores other preloads and plain CSS', () => {
    expect(
      findStrayFontCode(
        '<link rel="preload" href="/hero.webp" as="image" /> body { font-family: A; }',
      ),
    ).toEqual([]);
  });
});

describe('src/config/fonts.ts as shipped', () => {
  it('is valid against public/', () => {
    expect(validateFonts(configured, path.join(process.cwd(), 'public'))).toEqual([]);
  });
});
