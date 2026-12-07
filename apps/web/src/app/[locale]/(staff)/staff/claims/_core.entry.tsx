import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import {
  ACTIONABLE_CLAIM_STATUSES,
  countStaffClaims,
  getAssignedStaffClaimAttention,
  getStaffClaimsList,
  parseDiasporaOriginFilter,
  type DiasporaOriginFilter,
} from '@interdomestik/domain-claims';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { StaffClaimsControls } from './staff-claims-controls';
import { StaffClaimsPagination } from './staff-claims-pagination';
import { StaffClaimsQueue } from './staff-claims-queue';
import { buildResultsSummary } from './staff-claims-results-summary';
import { StaffClaimsRow } from './staff-claims-row';
import {
  STAFF_CLAIMS_PAGE_SIZE,
  buildStaffClaimsHref,
  getSingleParam,
  parseStaffAssignmentFilter,
  parseStaffClaimsPage,
} from './_claims-href';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export type SearchParamValue = string | string[] | undefined;

export type StaffAssignmentFilter = 'all' | 'mine' | 'unassigned';

function parseStaffStatusFilter(value: SearchParamValue) {
  const filter = getSingleParam(value);
  return (ACTIONABLE_CLAIM_STATUSES as readonly string[]).includes(filter ?? '')
    ? (filter as (typeof ACTIONABLE_CLAIM_STATUSES)[number])
    : undefined;
}

function parseSearchTerm(value: SearchParamValue) {
  const normalized = getSingleParam(value)?.trim();
  return normalized || undefined;
}

function parseDiasporaFilter(value: SearchParamValue): DiasporaOriginFilter {
  return parseDiasporaOriginFilter(getSingleParam(value));
}

export default async function StaffClaimsPage({
  params,
  searchParams,
}: Props): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);
  const tClaims = await getTranslations({ locale, namespace: 'agent-claims.claims' });
  const tStatus = await getTranslations({ locale, namespace: 'claims-tracking.status' });

  const session = requireSessionOrRedirect(await getSessionSafe('StaffClaimsPage'), locale);
  // Pilot policy: branch managers can monitor queue volume, but only staff process claims.
  if (session.user.role !== 'staff' && session.user.role !== 'branch_manager') {
    return notFound();
  }

  // The readers derive actor, role and branch from this authority, so it must match this session.
  const authority = await authorizeStaffClaimPage(session.user);
  if (!authority) return notFound();

  const resolvedSearchParams = await searchParams;
  const currentStatus = parseStaffStatusFilter(resolvedSearchParams.status);
  const currentSearch = parseSearchTerm(resolvedSearchParams.search);
  const currentDiasporaOrigin = parseDiasporaFilter(resolvedSearchParams.diaspora);
  const currentAssignment = parseStaffAssignmentFilter(
    resolvedSearchParams.assigned,
    session.user.role
  );

  const queueFilters = {
    assignment: currentAssignment,
    diasporaOrigin: currentDiasporaOrigin,
    search: currentSearch,
    status: currentStatus,
    authority,
  };
  // The true total comes from the list's own scope; a page past the end falls back to the last.
  const total = await countStaffClaims(queueFilters);
  if (total === null) return notFound();
  const pageCount = Math.max(1, Math.ceil(total / STAFF_CLAIMS_PAGE_SIZE));
  const currentPage = Math.min(parseStaffClaimsPage(resolvedSearchParams.page), pageCount);

  const claims = await getStaffClaimsList({
    ...queueFilters,
    limit: STAFF_CLAIMS_PAGE_SIZE,
    offset: (currentPage - 1) * STAFF_CLAIMS_PAGE_SIZE,
  });
  if (!claims) return notFound();

  const attention =
    session.user.role === 'staff'
      ? await getAssignedStaffClaimAttention(
          session,
          authority,
          claims.filter(claim => claim.staffId === session.user.id).map(claim => claim.id)
        )
      : {};
  const queueGroup = (
    claim: (typeof claims)[number]
  ): 'staff' | 'member' | 'untracked' | 'unassigned' | null => {
    if (session.user.role !== 'staff') return null;
    if (claim.staffId !== session.user.id) return 'unassigned';
    return attention[claim.id]?.nextActor ?? 'untracked';
  };
  const groupOrder = { staff: 0, member: 1, untracked: 2, unassigned: 3 } as const;
  const displayedClaims =
    session.user.role === 'staff'
      ? [...claims].sort(
          (left, right) =>
            (groupOrder[queueGroup(left)!] ?? 3) - (groupOrder[queueGroup(right)!] ?? 3)
        )
      : claims;
  const assignmentOptions =
    session.user.role === 'staff'
      ? [
          { value: 'all' as const, label: tClaims('staff_queue.assignment_filter.all_staff') },
          { value: 'mine' as const, label: tClaims('staff_queue.assignment_filter.mine') },
          {
            value: 'unassigned' as const,
            label: tClaims('staff_queue.assignment_state.unassigned'),
          },
        ]
      : [
          { value: 'all' as const, label: tClaims('staff_queue.assignment_filter.all_branch') },
          {
            value: 'unassigned' as const,
            label: tClaims('staff_queue.assignment_state.unassigned'),
          },
        ];
  const hrefFilters = {
    assigned: currentAssignment,
    diasporaOrigin: currentDiasporaOrigin,
    search: currentSearch,
    status: currentStatus,
  };
  const hasActiveFilters =
    !!currentSearch ||
    !!currentStatus ||
    currentAssignment !== 'all' ||
    currentDiasporaOrigin !== 'all';
  const hiddenFields: Array<{ name: string; value: string }> = [];
  if (currentAssignment === 'mine' || currentAssignment === 'unassigned') {
    hiddenFields.push({ name: 'assigned', value: currentAssignment });
  }
  if (currentStatus) {
    hiddenFields.push({ name: 'status', value: currentStatus });
  }
  if (currentDiasporaOrigin === 'diaspora') {
    hiddenFields.push({ name: 'diaspora', value: currentDiasporaOrigin });
  }
  const clearSearchHref = currentSearch
    ? buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: currentDiasporaOrigin,
        status: currentStatus,
      })
    : undefined;
  const assignmentFilterOptions = assignmentOptions.map(option => ({
    ...option,
    href: buildStaffClaimsHref({
      assigned: option.value,
      diasporaOrigin: currentDiasporaOrigin,
      search: currentSearch,
      status: currentStatus,
    }),
    isActive: currentAssignment === option.value,
    testId: `staff-claims-assigned-filter-${option.value}`,
  }));
  const statusFilterOptions = [
    {
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: currentDiasporaOrigin,
        search: currentSearch,
      }),
      isActive: !currentStatus,
      label: tClaims('staff_queue.all_actionable'),
      testId: 'staff-claims-status-filter-all',
      value: 'all',
    },
    ...ACTIONABLE_CLAIM_STATUSES.map(status => ({
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: currentDiasporaOrigin,
        search: currentSearch,
        status,
      }),
      isActive: currentStatus === status,
      label: tStatus(status),
      testId: `staff-claims-status-filter-${status}`,
      value: status,
    })),
  ];
  const diasporaFilterOptions = [
    {
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: 'all',
        search: currentSearch,
        status: currentStatus,
      }),
      isActive: currentDiasporaOrigin === 'all',
      label: tClaims('staff_queue.diaspora_filter.all'),
      testId: 'staff-claims-diaspora-filter-all',
      value: 'all',
    },
    {
      href: buildStaffClaimsHref({
        assigned: currentAssignment,
        diasporaOrigin: 'diaspora',
        search: currentSearch,
        status: currentStatus,
      }),
      isActive: currentDiasporaOrigin === 'diaspora',
      label: tClaims('staff_queue.diaspora_filter.diaspora'),
      testId: 'staff-claims-diaspora-filter-diaspora',
      value: 'diaspora',
    },
  ];

  const { resultsCount, resultsFilters } = buildResultsSummary({
    count: total,
    filterOptions: [...assignmentFilterOptions, ...statusFilterOptions, ...diasporaFilterOptions],
    search: currentSearch,
    tClaims,
  });

  return (
    <div className="min-w-0 space-y-6 [overflow-wrap:anywhere]" data-testid="staff-page-ready">
      <header className="space-y-3 border-b border-[hsl(var(--border-strong))] pb-5 forced-colors:border-[CanvasText]">
        <h1
          className="text-3xl font-semibold tracking-tight sm:text-4xl"
          data-testid="page-title"
          id="staff-claims-title"
        >
          {tClaims('claims_queue')}
        </h1>
        <p className="max-w-3xl text-sm leading-relaxed text-muted-foreground">
          {tClaims('staff_queue.subtitle')}
        </p>
        <output
          className="block text-sm leading-relaxed text-muted-foreground"
          data-testid="staff-claims-results-count"
        >
          {resultsCount}
          {resultsFilters && <> {resultsFilters}</>}
        </output>
      </header>

      <div className="grid min-w-0 items-start gap-6 xl:grid-cols-[15rem_minmax(0,1fr)]">
        <StaffClaimsControls
          assignmentFilterLabel={tClaims('staff_queue.assignment_filter_label')}
          assignmentOptions={assignmentFilterOptions}
          clearSearchHref={clearSearchHref}
          clearSearchLabel={tClaims('staff_queue.clear_search')}
          currentSearch={currentSearch}
          diasporaFilterLabel={tClaims('staff_queue.diaspora_filter_label')}
          diasporaOptions={diasporaFilterOptions}
          formAction={`/${locale}/staff/claims`}
          hiddenFields={hiddenFields}
          pendingFilterLabel={tClaims('staff_queue.pending_filter')}
          pendingSearchLabel={tClaims('staff_queue.pending_search')}
          searchInputLabel={tClaims('staff_queue.search_label')}
          searchLabel={tClaims('staff_queue.search')}
          searchPlaceholder={tClaims('staff_queue.search_placeholder')}
          statusFilterLabel={tClaims('staff_queue.status_filter_label')}
          statusOptions={statusFilterOptions}
        />

        <StaffClaimsQueue
          claims={displayedClaims}
          getGroup={queueGroup}
          hasActiveFilters={hasActiveFilters}
          locale={locale}
          renderRow={(claim, heading) => (
            <StaffClaimsRow
              key={claim.id}
              claim={claim}
              currentStaffId={session.user.id}
              heading={heading}
              locale={locale}
              attention={
                session.user.role === 'staff' && claim.staffId === session.user.id
                  ? (attention[claim.id] ?? { nextActor: 'untracked', overdueFollowUpDueAt: null })
                  : null
              }
              tClaims={tClaims}
            />
          )}
          tClaims={tClaims}
        />
      </div>

      <StaffClaimsPagination
        label={tClaims('staff_queue.pagination.label')}
        next={
          currentPage < pageCount
            ? {
                href: `/${locale}${buildStaffClaimsHref({ ...hrefFilters, page: currentPage + 1 })}`,
                label: tClaims('staff_queue.pagination.next'),
              }
            : undefined
        }
        previous={
          currentPage > 1
            ? {
                href: `/${locale}${buildStaffClaimsHref({ ...hrefFilters, page: currentPage - 1 })}`,
                label: tClaims('staff_queue.pagination.previous'),
              }
            : undefined
        }
        status={tClaims('staff_queue.pagination.status', { page: currentPage, pages: pageCount })}
      />
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
