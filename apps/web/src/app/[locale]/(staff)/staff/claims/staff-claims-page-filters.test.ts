import { describe, expect, it } from 'vitest';
import { staffQueueFacets, staffQueueView } from './staff-claims-page-filters';

describe('staff queue facets', () => {
  it.each([
    ['all', 45],
    ['office', 28],
    ['member', 17],
    ['late', 2],
  ] as const)('uses the queue-wide count for %s', (filter, expected) => {
    const counts = { all: 45, office: 28, member: 17, late: 2 };
    const view = staffQueueView(filter);
    const facets = staffQueueFacets(counts, view);
    expect(view).toBe(filter);
    expect(facets.find(option => option.value === filter)?.count).toBe(expected);
    expect(facets[0]?.value).toBe('late');
  });

  it('keeps an explicitly chosen late filter visible when empty', () => {
    const counts = { all: 1, office: 0, member: 1, late: 0 };
    expect(staffQueueFacets(counts, 'late')[0]).toEqual({ value: 'late', count: 0 });
    expect(staffQueueFacets(counts, 'all').some(option => option.value === 'late')).toBe(false);
    expect(staffQueueView('priority')).toBe('all');
  });
});
