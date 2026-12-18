import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from './link-path-segment';

const resolve = (segment: string) =>
  new URL(`/member/claims/${segment}`, 'https://x.test').pathname;

/** Routable static child folders: not dynamic `[x]`, group `(x)`, private `_x` or slot `@x`. */
function staticChildren(routeDir: string): string[] {
  return readdirSync(join(process.cwd(), 'src/app/[locale]', routeDir), { withFileTypes: true })
    .filter(entry => entry.isDirectory() && !/^[[(_@]/.test(entry.name))
    .map(entry => entry.name)
    .sort((a, b) => a.localeCompare(b));
}

describe('toLinkPathSegment', () => {
  it('keeps an ordinary or reserved-character id inside one segment', () => {
    for (const id of ['claim-1', 'synthetic/a?b#c%d e&f=ë', '...', 'a..b', '.hidden', 'New']) {
      const segment = toLinkPathSegment(id, STATIC_CHILD_SEGMENTS.memberClaims);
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

  it('refuses an id equal to a static sibling route', () => {
    expect(toLinkPathSegment('new', STATIC_CHILD_SEGMENTS.memberClaims)).toBeNull();
    expect(toLinkPathSegment('new')).toBe('new');
  });

  it('lists exactly the static child routes of each linked detail route', () => {
    expect(staticChildren('(app)/member/claims')).toEqual([...STATIC_CHILD_SEGMENTS.memberClaims]);
    expect(staticChildren('admin/users')).toEqual([...STATIC_CHILD_SEGMENTS.adminUsers]);
  });
});
