import { OUTLINED_LINK } from '@/components/dashboard/member-portal-link-styles';
import type { StaffClaimsListItem } from '@interdomestik/domain-claims';
import { Fragment, type ReactNode } from 'react';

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
    <section
      aria-labelledby="staff-claims-title"
      className="min-w-0"
      data-testid="staff-claims-queue"
    >
      <div className="space-y-6" data-testid="staff-claims-list">
        {Array.from(groups, ([group, groupClaims]) => {
          const heading = group ? 'h3' : 'h2';
          // WebKit drops the list role of a list with list-style none, so keep a native marker
          // and make it transparent.
          const list = (
            <ul className="list-disc overflow-hidden rounded-2xl border border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] pl-0 marker:text-transparent [&>li+li]:border-t [&>li+li]:border-[hsl(var(--border-strong))] forced-colors:border-[CanvasText]">
              {groupClaims.map(claim => renderRow(claim, heading))}
            </ul>
          );

          if (group === null) return <Fragment key="manager">{list}</Fragment>;

          const headingId = `staff-claims-group-${group}`;
          return (
            <section aria-labelledby={headingId} className="space-y-3" key={group}>
              <h2
                className="text-sm font-semibold tracking-tight text-muted-foreground"
                id={headingId}
                data-testid={headingId}
              >
                {tClaims(`staff_queue.attention.group.${group}`)}
              </h2>
              {list}
            </section>
          );
        })}
        {claims.length === 0 && (
          <div
            className="min-w-0 space-y-3 rounded-2xl border border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] p-5 [overflow-wrap:anywhere] sm:p-6 forced-colors:border-[CanvasText]"
            data-testid="staff-claims-empty"
          >
            <p className="text-sm text-muted-foreground">
              {hasActiveFilters
                ? tClaims('staff_queue.empty_filtered')
                : tClaims('staff_queue.empty_default')}
            </p>
            {hasActiveFilters && (
              // A full page load (as the slice 1 region actions do) also resets the search draft.
              <a className={`${OUTLINED_LINK} scroll-my-24`} href={`/${locale}/staff/claims`}>
                {tClaims('staff_queue.clear_filters')}
              </a>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
