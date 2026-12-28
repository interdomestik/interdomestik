import type { StaffQueueView } from '@interdomestik/domain-claims';

const FILTERS = ['late', 'all', 'office', 'member'] as const;

export function staffQueueView(requested?: string): StaffQueueView {
  return FILTERS.find(value => value === requested) ?? 'all';
}

export function staffQueueFacets(counts: Record<StaffQueueView, number>, active: StaffQueueView) {
  return FILTERS.filter(value => value !== 'late' || counts.late > 0 || active === 'late').map(
    value => ({ value, count: counts[value] })
  );
}
