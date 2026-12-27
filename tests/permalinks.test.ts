import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { _resetPermalinks, entryForPermalink, listPathTaken, loadPermalinks, permalinkFor } from '../src/lib/permalinks';
import { detailPath } from '../src/lib/url';

let dir = '';
const write = (rel: string, fm: string) => {
  const f = path.join(dir, rel);
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, `---\n${fm}\n---\n\nBody\n`);
};

beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'permalinks-'));
  write('en/codes/all-codes.mdx', "title: 'Codes'\npermalink: '/codes'");
  write('en/guides/beginner-guide.mdx', 'title: Beginner\npermalink: /beginner-guide # keep live URL');
  write('en/items/dragon-fruit.mdx', "title: Dragon\npermalink: \"/fruits/dragon\"");
  write('en/bosses/emberfang.mdx', "title: 'Emberfang'");
  write('ja/codes/all-codes.mdx', "title: 'コード'");
  _resetPermalinks(loadPermalinks(dir));
});
afterAll(() => {
  _resetPermalinks();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe('permalinks', () => {
  it('reads quoted, unquoted and commented values', () => {
    expect(permalinkFor('codes', 'all-codes')).toBe('/codes');
    expect(permalinkFor('guides', 'beginner-guide')).toBe('/beginner-guide');
    expect(permalinkFor('items', 'dragon-fruit')).toBe('/fruits/dragon');
    expect(permalinkFor('bosses', 'emberfang')).toBeUndefined();
  });
  it('detailPath uses the permalink and keeps the default shape otherwise', () => {
    expect(detailPath('codes', 'all-codes', 'en')).toBe('/codes');
    expect(detailPath('bosses', 'emberfang', 'en')).toBe('/bosses/emberfang');
  });
  it('a locale without its own permalink falls back to the English one, with its prefix', () => {
    expect(permalinkFor('codes', 'all-codes', 'ja')).toBe('/codes');
    expect(detailPath('codes', 'all-codes', 'ja')).toBe('/ja/codes');
  });
  it('maps paths back to their article', () => {
    expect(entryForPermalink('codes')).toEqual({ category: 'codes', slug: 'all-codes' });
    expect(entryForPermalink('/fruits/dragon/')).toEqual({ category: 'items', slug: 'dragon-fruit' });
    expect(entryForPermalink('/bosses/emberfang')).toBeUndefined();
  });
  it('a permalink on /<category> takes over that list page', () => {
    expect(listPathTaken('codes')).toBe(true);
    expect(listPathTaken('bosses')).toBe(false);
  });
});
