import { describe, expect, it } from 'vitest';

import { toLinkPathSegment } from './link-path-segment';

const resolve = (segment: string) =>
  new URL(`/member/claims/${segment}`, 'https://x.test').pathname;

describe('toLinkPathSegment', () => {
  it('keeps an ordinary or reserved-character id inside one segment', () => {
    for (const id of ['claim-1', 'synthetic/a?b#c%d e&f=ë', '...', 'a..b', '.hidden']) {
      const segment = toLinkPathSegment(id);
      expect(segment).not.toBeNull();
      expect(resolve(segment!)).toBe(`/member/claims/${segment}`);
      expect(decodeURIComponent(segment!)).toBe(id);
    }
  });

  it('refuses ids that URL resolution would collapse away', () => {
    for (const id of ['.', '..', '']) {
      expect(toLinkPathSegment(id)).toBeNull();
    }
    // Why: even percent-encoded, a dot segment leaves the detail route.
    expect(resolve('%2E%2E')).toBe('/member/');
  });
});
