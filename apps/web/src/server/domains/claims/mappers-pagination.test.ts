import { describe, expect, it } from 'vitest';
import { mapClaimsToDto } from './mappers';

const FACETS = { active: 18, draft: 2, closed: 1, total: 21 };

// Pagination metadata only: the mapper derives counts from facets and never pages rows itself.
// Row offsets and ordering across pages are not exercised here.
describe('claims list pagination metadata', () => {
  it.each([
    [undefined, 21, 3],
    ['active', 18, 2],
    ['draft', 2, 1],
    ['closed', 1, 1],
  ] as const)('pages the %s population (%i claims, %i pages)', (statusFilter, count, pages) => {
    const dto = mapClaimsToDto([], FACETS, { page: 1, perPage: 10, role: 'member', statusFilter });
    expect(dto.pagination).toEqual({ page: 1, perPage: 10, totalCount: count, totalPages: pages });
    expect(dto.totals).toEqual({ active: 18, draft: 2, closed: 1 });
  });
});

it.each([
  ['all', 24, 3],
  ['your-turn', 12, 2],
  ['office', 8, 1],
  ['closed', 3, 1],
] as const)(
  'paginates the %s bucket using its full scoped count',
  (bucket, totalCount, totalPages) => {
    const counts = { all: 24, 'your-turn': 12, office: 8, closed: 3 };
    const result = mapClaimsToDto(
      [],
      { active: 20, draft: 1, closed: 3, total: 24 },
      {
        page: 2,
        perPage: 10,
        role: 'member',
        memberCounts: counts,
        memberBucket: bucket === 'all' ? undefined : bucket,
      }
    );
    expect(result.memberCounts).toEqual(counts);
    expect(result.pagination).toEqual({ page: 2, perPage: 10, totalCount, totalPages });
  }
);
