import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';
import { describe, expect, it } from 'vitest';
import { getStaffClaimsPageView } from './staff-claims-page-filters';

const ids = ['newer', 'member', 'office', 'oldest', 'unassigned', 'closed'];
const claims: StaffClaimsListItem[] = ids.map(id => ({
  id,
  claimNumber: null,
  companyName: null,
  title: id,
  status: id === 'closed' ? 'resolved' : 'verification',
  staffId: id === 'unassigned' ? null : 'staff-1',
  stageLabel: '',
  updatedAt: null,
  isDiasporaOrigin: false,
  diasporaCountry: null,
}));

const registerDeadline = (overdueFollowUpDueAt: string): AssignedClaimAttention => ({
  nextActor: 'untracked',
  overdueFollowUpDueAt,
  overdueFollowUpSource: 'case_register',
});

const attention: Record<string, AssignedClaimAttention> = {
  newer: registerDeadline('2026-09-28T09:00:00.000Z'),
  oldest: registerDeadline('2026-09-25T09:00:00.000Z'),
  closed: registerDeadline('2026-09-24T09:00:00.000Z'),
  office: { nextActor: 'staff', overdueFollowUpDueAt: null },
  member: { nextActor: 'member', overdueFollowUpDueAt: null },
};
const group = (claim: StaffClaimsListItem) =>
  claim.staffId ? (attention[claim.id]?.nextActor ?? 'untracked') : 'unassigned';

describe('counts and membership of the current staff queue page', () => {
  it.each([
    ['all', ids],
    ['office', ['newer', 'office', 'oldest']],
    ['member', ['member']],
    ['late', ['oldest', 'newer']],
  ])('lists the cases counted under %s', (filter, expected) => {
    const view = getStaffClaimsPageView(claims, attention, group, filter);
    expect(view.claims.map(claim => claim.id)).toEqual(expected);
    expect(view.counts.find(option => option.value === filter)?.count).toBe(expected.length);
    expect(view.counts[0]?.value).toBe('late');
    expect(view.oldest?.id).toBe('oldest');
  });

  it('keeps an explicitly chosen late filter empty on a page without overdue office work', () => {
    const view = getStaffClaimsPageView([claims[1]], attention, group, 'late');
    expect(view.active).toBe('late');
    expect(view.counts[0]).toEqual({ value: 'late', count: 0 });
    expect(view.claims).toEqual([]);
    expect(view.oldest).toBeUndefined();
  });
});
