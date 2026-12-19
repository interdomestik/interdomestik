import { describe, expect, it } from 'vitest';

import {
  findOpenedFromListQuery,
  routeOf,
  sanitizeListQuery,
  type HistoryLike,
  type ListReturnPolicy,
} from './list-return-context';

const policy: ListReturnPolicy = {
  enums: { assigned: ['unassigned'], status: ['verification', 'court'], diaspora: ['diaspora'] },
  pageParam: 'page',
};
const ORIGIN = 'https://ks.example.test';
const target = {
  listPath: '/staff/claims',
  detailPath: '/staff/claims/claim-1',
  policy,
  origin: ORIGIN,
};

function history(paths: Array<string | null>, current = paths.length - 1): HistoryLike {
  const entries = paths.map(path => ({ url: path === null ? null : `${ORIGIN}${path}` }));
  return {
    currentEntry: { index: current, url: entries[current]?.url ?? null },
    entries: () => entries,
  };
}

describe('sanitizeListQuery', () => {
  it('keeps allow-listed enum filters and the page in canonical order', () => {
    expect(
      sanitizeListQuery('page=3&next=%2F%2Fevil.com&status=court&assigned=unassigned&x=1', policy)
    ).toBe('assigned=unassigned&status=court&page=3');
  });

  it('never carries free text, even a search the queue accepted', () => {
    expect(sanitizeListQuery('search=Ana+Krasniqi&status=court', policy)).toBe('status=court');
  });

  it.each([
    ['assigned=mine', ''],
    ['status=javascript:alert(1)', ''],
    ['status=https://evil.com', ''],
    ['diaspora=all', ''],
    ['page=1', ''],
    ['page=0', ''],
    ['page=-2', ''],
    ['page=1e3', ''],
    ['page=12345', ''],
    ['page=0007', 'page=7'],
    [`status=court&pad=${'x'.repeat(2100)}`, ''],
  ])('drops hostile or default value %s', (raw, expected) => {
    expect(sanitizeListQuery(raw, policy)).toBe(expected);
  });
});

describe('zero-based pages for one view', () => {
  const opsPolicy: ListReturnPolicy = {
    enums: { view: ['ops'] },
    pageParam: 'page',
    zeroBasedPagesWhen: { param: 'view', value: 'ops' },
  };

  it.each([
    ['view=ops&page=1', 'view=ops&page=1'],
    ['view=ops&page=0', 'view=ops'],
    ['view=ops&page=2', 'view=ops&page=2'],
    ['view=grid&page=1', ''],
    ['page=1', ''],
    ['page=2', 'page=2'],
  ])('%s -> %s', (raw, expected) => {
    expect(sanitizeListQuery(raw, opsPolicy)).toBe(expected);
  });

  it('keeps the staff queue one-based', () => {
    expect(sanitizeListQuery('status=court&page=1', policy)).toBe('status=court');
  });
});

describe('routeOf', () => {
  it.each([
    ['', '/'],
    ['/', '/'],
    ['//', ''],
    ['/sq', '/'],
    ['/sq/', '/'],
    ['/sq//', ''],
    ['/staff/claims/', '/staff/claims'],
    ['/de/staff/claims///', '/staff/claims'],
    ['/sqx/a', '/sqx/a'],
  ])('%j -> %j', (pathname, route) => {
    expect(routeOf(pathname)).toBe(route);
  });

  it('does not take a slash-only entry for a root list', () => {
    const root = { ...target, listPath: '/' };
    expect(
      findOpenedFromListQuery(history(['//?status=court', '/sq/staff/claims/claim-1']), root)
    ).toBeNull();
    expect(
      findOpenedFromListQuery(history(['/sq?status=court', '/sq/staff/claims/claim-1']), root)
    ).toBe('status=court');
  });
});

describe('findOpenedFromListQuery', () => {
  it('returns the queue view the claim was opened from', () => {
    expect(
      findOpenedFromListQuery(
        history(['/sq/staff/claims?status=court&page=2', '/sq/staff/claims/claim-1']),
        target
      )
    ).toBe('status=court&page=2');
  });

  it("skips this claim's own entries (paging inside the claim)", () => {
    expect(
      findOpenedFromListQuery(
        history([
          '/sq/staff/claims?assigned=unassigned',
          '/sq/staff/claims/claim-1',
          '/sq/staff/claims/claim-1?correspondencePage=2',
          '/sq/staff/claims/claim-1/',
        ]),
        target
      )
    ).toBe('assigned=unassigned');
  });

  it.each([
    ['a deep link or new tab (no earlier entry)', ['/sq/staff/claims/claim-1']],
    ['the plain queue', ['/sq/staff/claims', '/sq/staff/claims/claim-1']],
    [
      'another page in between',
      ['/sq/staff/claims?status=court', '/sq/staff', '/sq/staff/claims/claim-1'],
    ],
    [
      'another claim',
      ['/sq/staff/claims?status=court', '/sq/staff/claims/claim-2', '/sq/staff/claims/claim-1'],
    ],
    ['a lookalike route', ['/sq/staff/claims-archive?status=court', '/sq/staff/claims/claim-1']],
    ['an entry without a URL', [null, '/sq/staff/claims/claim-1']],
  ])('returns null for %s', (_label, paths) => {
    expect(findOpenedFromListQuery(history(paths), target)).toBeNull();
  });

  it('returns null for another origin and for a missing current entry', () => {
    const foreign: HistoryLike = {
      currentEntry: { index: 1, url: `${ORIGIN}/sq/staff/claims/claim-1` },
      entries: () => [{ url: 'https://evil.test/sq/staff/claims?status=court' }, { url: null }],
    };
    expect(findOpenedFromListQuery(foreign, target)).toBeNull();
    expect(findOpenedFromListQuery({ currentEntry: null, entries: () => [] }, target)).toBeNull();
  });

  it('reads the entry before the current one, not the newest (after going back)', () => {
    expect(
      findOpenedFromListQuery(
        history(
          [
            '/sq/staff/claims?status=court',
            '/sq/staff/claims/claim-1',
            '/sq/staff/claims?status=verification',
          ],
          1
        ),
        target
      )
    ).toBe('status=court');
  });

  it('is by design where browser Back goes: a pasted claim URL after a filtered queue', () => {
    // Accepted: the tab's previous entry is that queue, exactly as the browser's own Back.
    const tab = history(['/sq/staff/claims?status=court&page=2', '/sq/staff/claims/claim-1']);
    const previous = new URL(tab.entries()[0]!.url!);
    expect(findOpenedFromListQuery(tab, target)).toBe(previous.search.slice(1));
  });

  it('strips the locale and trailing slashes only as whole segments', () => {
    expect(
      findOpenedFromListQuery(
        history(['/staff/claims///?status=court', '/de/staff/claims/claim-1//']),
        target
      )
    ).toBe('status=court');
    expect(
      findOpenedFromListQuery(
        history(['/sqx/staff/claims?status=court', '/sq/staff/claims/claim-1']),
        target
      )
    ).toBeNull();
  });

  it('stays linear on a long adversarial path it must read (no backtracking)', () => {
    // The entry right before the claim: a long slash run that ends in a non-slash. A backtracking
    // trailing-slash pattern takes seconds here (quadratic); the linear check takes milliseconds.
    const tab = history([
      `/sq/staff/claims${'/'.repeat(100_000)}x?status=court`,
      '/sq/staff/claims/claim-1',
    ]);
    const started = performance.now();
    expect(findOpenedFromListQuery(tab, target)).toBeNull();
    expect(performance.now() - started).toBeLessThan(250);
  });

  it('sanitizes a hostile queue entry', () => {
    expect(
      findOpenedFromListQuery(
        history([
          '/sq/staff/claims?status=court&search=secret&redirect=https%3A%2F%2Fevil.com&page=abc',
          '/sq/staff/claims/claim-1',
        ]),
        target
      )
    ).toBe('status=court');
  });

  describe('an id that needs encoding in the address (1a w67)', () => {
    const colon = { ...target, detailPath: '/staff/claims/case:42' };

    it('treats the encoded detail segment and its decoded id as the same claim', () => {
      expect(
        findOpenedFromListQuery(
          history([
            '/sq/staff/claims?status=court&page=2',
            '/sq/staff/claims/case%3A42',
            '/sq/staff/claims/case%3A42?correspondencePage=2',
          ]),
          colon
        )
      ).toBe('status=court&page=2');
    });

    it('does not throw on a malformed sequence and does not match it as this claim', () => {
      expect(
        findOpenedFromListQuery(
          history([
            '/sq/staff/claims?status=court',
            '/sq/staff/claims/case%3',
            '/sq/staff/claims/case%3A42',
          ]),
          colon
        )
      ).toBeNull();
    });
  });
});
