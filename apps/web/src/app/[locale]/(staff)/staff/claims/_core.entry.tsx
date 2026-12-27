import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { STAFF_OFFICE_FORM } from '@/components/office/office-form';
import officeStyles from '@/components/office/office-form.module.css';
import { PageHead } from '@interdomestik/ui';
import {
  countStaffClaims,
  getAssignedStaffClaimAttention,
  getStaffClaimsList,
} from '@interdomestik/domain-claims';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { buildStaffClaimsFilterOptions } from './staff-claims-filter-options';
import { StaffClaimsControls } from './staff-claims-controls';
import { StaffClaimsPagination } from './staff-claims-pagination';
import { StaffClaimsOverview } from './staff-claims-overview';
import { getStaffClaimsPageView } from './staff-claims-page-filters';
import { StaffClaimsQueue } from './staff-claims-queue';
import { buildResultsSummary } from './staff-claims-results-summary';
import { StaffClaimsRow } from './staff-claims-row';
import styles from './staff-queue-workspace.module.css';
import {
  STAFF_CLAIMS_PAGE_SIZE,
  buildStaffClaimsHref,
  buildStaffClaimsQuery,
  getSingleParam,
  parseStaffAssignmentFilter,
  parseStaffClaimsPage,
  parseStaffStatusFilter,
  parseSearchTerm,
  parseDiasporaFilter,
} from './_claims-href';

type Props = {
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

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
  const view =
    session.user.role === 'staff'
      ? getStaffClaimsPageView(
          displayedClaims,
          attention,
          queueGroup,
          getSingleParam(resolvedSearchParams.view)
        )
      : null;
  const hrefFilters = {
    assigned: currentAssignment,
    diasporaOrigin: currentDiasporaOrigin,
    search: currentSearch,
    status: currentStatus,
  };
  const paginationHref = (page: number) =>
    `/${locale}${buildStaffClaimsHref({ ...hrefFilters, view: view?.active, page })}`;
  const shown = view && tClaims('staff_queue.picture.results', { count: view.claims.length });
  const hasActiveFilters =
    !!currentSearch ||
    !!currentStatus ||
    currentAssignment !== 'all' ||
    currentDiasporaOrigin !== 'all';
  const clearSearchFilters = { ...hrefFilters, search: undefined };
  const hiddenFields = Array.from(buildStaffClaimsQuery(clearSearchFilters), ([name, value]) => ({
    name,
    value,
  }));
  const clearSearchHref = currentSearch ? buildStaffClaimsHref(clearSearchFilters) : undefined;
  const { assignmentFilterOptions, statusFilterOptions, diasporaFilterOptions } =
    buildStaffClaimsFilterOptions({
      currentAssignment,
      currentDiasporaOrigin,
      currentSearch,
      currentStatus,
      role: session.user.role,
      tClaims,
      tStatus,
    });

  const { resultsCount, resultsFilters } = buildResultsSummary({
    count: total,
    filterOptions: [...assignmentFilterOptions, ...statusFilterOptions, ...diasporaFilterOptions],
    search: currentSearch,
    tClaims,
  });

  return (
    <div
      {...STAFF_OFFICE_FORM}
      className={styles.workspace}
      data-picture-queue={view ? '' : undefined}
      data-testid="staff-page-ready"
    >
      <header className={officeStyles.head}>
        <PageHead
          title={
            <span data-testid="page-title">
              {tClaims(view ? 'staff_queue.picture.title' : 'staff_queue.title')}
            </span>
          }
          titleId="staff-claims-title"
          description={view ? undefined : tClaims('staff_queue.found', { count: total })}
          className="max-[899.9px]:[&>p]:hidden"
        />
      </header>

      <StaffClaimsControls
        assignmentFilterLabel={tClaims('staff_queue.assignment_filter_label')}
        assignmentOptions={assignmentFilterOptions}
        clearSearchHref={clearSearchHref}
        clearSearchLabel={tClaims('staff_queue.clear_search')}
        currentSearch={currentSearch}
        diasporaFilterLabel={tClaims('staff_queue.diaspora_filter_label')}
        diasporaOptions={diasporaFilterOptions}
        filtersLabel={tClaims('staff_queue.filters_label')}
        formAction={`/${locale}/staff/claims`}
        hiddenFields={hiddenFields}
        overview={
          view && (
            <StaffClaimsOverview
              view={view}
              filters={{ ...hrefFilters, page: currentPage }}
              locale={locale}
              paged={pageCount > 1}
              dueAt={view.oldest && attention[view.oldest.id]?.overdueFollowUpDueAt}
              tClaims={tClaims}
            />
          )
        }
        visibleResults={shown}
        pendingFilterLabel={tClaims('staff_queue.pending_filter')}
        pendingSearchLabel={tClaims('staff_queue.pending_search')}
        searchInputLabel={tClaims('staff_queue.search_label')}
        searchLabel={tClaims('staff_queue.search')}
        searchPlaceholder={tClaims('staff_queue.search_placeholder')}
        statusFilterLabel={tClaims('staff_queue.status_filter_label')}
        statusOptions={statusFilterOptions}
        showDefaultAssignment={session.user.role === 'staff'}
      >
        <output className="sr-only" data-testid="staff-claims-results-count">
          {resultsCount}
          {resultsFilters && <> {resultsFilters}</>}
          {view && (
            <>
              {' '}
              {shown} {tClaims(`staff_queue.picture.filter.${view.active}`)}
            </>
          )}
        </output>

        <StaffClaimsQueue
          claims={view?.claims ?? displayedClaims}
          getGroup={queueGroup}
          hasActiveFilters={hasActiveFilters || (view !== null && view.active !== 'all')}
          picture={view !== null}
          locale={locale}
          renderRow={(claim, heading) => (
            <StaffClaimsRow
              key={claim.id}
              claim={claim}
              currentStaffId={session.user.id}
              heading={heading}
              picture={view !== null}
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

        <StaffClaimsPagination
          label={tClaims('staff_queue.pagination.label')}
          next={
            currentPage < pageCount
              ? {
                  href: paginationHref(currentPage + 1),
                  label: tClaims('staff_queue.pagination.next'),
                }
              : undefined
          }
          previous={
            currentPage > 1
              ? {
                  href: paginationHref(currentPage - 1),
                  label: tClaims('staff_queue.pagination.previous'),
                }
              : undefined
          }
          status={tClaims('staff_queue.pagination.status', { page: currentPage, pages: pageCount })}
        />
      </StaffClaimsControls>
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
