import type { AssignedClaimAttention, StaffClaimsListItem } from '@interdomestik/domain-claims';

const PAGE_FILTERS = ['late', 'all', 'office', 'member'] as const;
type PageFilter = (typeof PAGE_FILTERS)[number];
type QueueGroup = 'staff' | 'member' | 'untracked' | 'unassigned';

export function getStaffClaimsPageView(
  claims: readonly StaffClaimsListItem[],
  attention: Readonly<Record<string, AssignedClaimAttention>>,
  groupOf: (claim: StaffClaimsListItem) => QueueGroup | null,
  requested: string | undefined
) {
  const lists: Record<PageFilter, StaffClaimsListItem[]> = {
    all: [...claims],
    late: [],
    office: [],
    member: [],
  };
  for (const claim of claims) {
    if (claim.status === 'resolved' || claim.status === 'rejected') continue;
    const group = groupOf(claim);
    if (group === 'staff') lists.office.push(claim);
    if (group === 'member') lists.member.push(claim);
    if (
      group !== 'unassigned' &&
      attention[claim.id]?.overdueFollowUpSource === 'case_register' &&
      attention[claim.id].overdueFollowUpDueAt
    ) {
      lists.late.push(claim);
      if (group !== 'staff') lists.office.push(claim);
    }
  }
  lists.late.sort(
    (left, right) =>
      Date.parse(attention[left.id].overdueFollowUpDueAt ?? '') -
      Date.parse(attention[right.id].overdueFollowUpDueAt ?? '')
  );
  const options = PAGE_FILTERS.filter(
    value => value !== 'late' || lists.late.length > 0 || requested === 'late'
  );
  const active = options.find(value => value === requested) ?? 'all';
  return {
    active,
    claims: lists[active],
    counts: options.map(value => ({ value, count: lists[value].length })),
    oldest: lists.late[0],
  };
}
