import styles from '@/components/office/case-table.module.css';
import { CaseTable } from '@/components/office/case-table';
import { Button, StateBlock } from '@interdomestik/ui';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import type { ReactNode } from 'react';

type QueueGroup = 'staff' | 'member' | 'untracked' | 'unassigned' | null;

type Props = Readonly<{
  claims: readonly StaffClaimsListItem[];
  getGroup: (claim: StaffClaimsListItem) => QueueGroup;
  hasActiveFilters: boolean;
  locale: string;
  renderRow: (claim: StaffClaimsListItem, heading: 'h2' | 'h3') => ReactNode;
  tClaims: (key: string) => string;
}>;

export function StaffClaimsQueue({
  claims,
  getGroup,
  hasActiveFilters,
  locale,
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
          <div className={styles.panel} data-testid="staff-claims-empty">
            <StateBlock
              kind="empty"
              title={tClaims(
                hasActiveFilters ? 'staff_queue.empty_filtered' : 'staff_queue.empty_default'
              )}
              description={null}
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
        </div>
      ) : (
        <CaseTable
          caption={tClaims('claims_queue')}
          columns={[
            tClaims('staff_queue.table.claim'),
            ...(!groups.has(null) ? [tClaims('staff_queue.table.next_step')] : []),
            tClaims('staff_queue.table.assignment'),
            tClaims('staff_queue.table.status_stage'),
            tClaims('staff_queue.table.member'),
            tClaims('staff_queue.table.updated'),
          ]}
          groups={Array.from(groups, ([group, rows]) => ({
            key: group ?? 'manager',
            label: group ? tClaims(`staff_queue.attention.group.${group}`) : undefined,
            headingId: group ? `staff-claims-group-${group}` : undefined,
            rows: rows.map(claim => renderRow(claim, group ? 'h3' : 'h2')),
          }))}
          testId="staff-claims-list"
        />
      )}
    </section>
  );
}
