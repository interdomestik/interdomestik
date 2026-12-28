import { CaseListState } from '@/components/office/case-list-state';
import { CaseTable } from '@/components/office/case-table';
import { Button } from '@interdomestik/ui';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import type { ReactNode } from 'react';

type QueueGroup = 'staff' | 'member' | 'untracked' | 'unassigned' | null;

type Props = Readonly<{
  claims: readonly StaffClaimsListItem[];
  emptyTitle?: string;
  getGroup: (claim: StaffClaimsListItem) => QueueGroup;
  hasActiveFilters: boolean;
  locale: string;
  picture?: boolean;
  renderRow: (claim: StaffClaimsListItem, heading: 'h2' | 'h3') => ReactNode;
  tClaims: (key: string) => string;
}>;

function staffQueueGroupLabel(group: string, picture?: boolean) {
  return picture && (group === 'staff' || group === 'member')
    ? `staff_queue.picture.group.${group}`
    : `staff_queue.attention.group.${group}`;
}

export function StaffClaimsQueue({
  claims,
  emptyTitle,
  getGroup,
  hasActiveFilters,
  locale,
  picture,
  renderRow,
  tClaims,
}: Props) {
  const groups = new Map<QueueGroup, StaffClaimsListItem[]>();
  // Claims arrive in display order. Insertion order keeps both groups and rows in that order.
  for (const claim of claims) {
    const group = getGroup(claim);
    const groupClaims = groups.get(group);
    if (groupClaims) {
      groupClaims.push(claim);
    } else {
      groups.set(group, [claim]);
    }
  }

  return (
    <section aria-labelledby="staff-claims-title" data-testid="staff-claims-queue">
      {claims.length === 0 ? (
        <div data-testid="staff-claims-list">
          <CaseListState
            testId="staff-claims-empty"
            kind="empty"
            title={
              emptyTitle ??
              tClaims(hasActiveFilters ? 'staff_queue.empty_filtered' : 'staff_queue.empty_default')
            }
            action={
              hasActiveFilters && (
                // A full navigation resets the search draft along with the filters.
                <Button asChild variant="outline">
                  <a href={`/${locale}/staff/claims`}>{tClaims('staff_queue.clear_filters')}</a>
                </Button>
              )
            }
          />
        </div>
      ) : (
        <CaseTable
          caption={tClaims('staff_queue.title')}
          columns={{
            title: tClaims('staff_queue.table.claim'),
            step: groups.has(null) ? undefined : tClaims('staff_queue.table.next_step'),
            turn: tClaims('staff_queue.table.turn'),
            phase: tClaims('staff_queue.table.stage'),
            member: picture ? undefined : tClaims('staff_queue.table.member'),
            action: picture ? tClaims('staff_queue.table.action') : undefined,
            updated: picture ? undefined : tClaims('staff_queue.table.updated'),
          }}
          groups={Array.from(groups, ([group, rows]) => ({
            key: group ?? 'manager',
            label: group ? tClaims(staffQueueGroupLabel(group, picture)) : undefined,
            headingId: group ? `staff-claims-group-${group}` : undefined,
            rows: rows.map(claim => renderRow(claim, group ? 'h3' : 'h2')),
          }))}
          testId="staff-claims-list"
        />
      )}
    </section>
  );
}
