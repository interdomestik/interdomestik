import { getSessionSafe, requireSessionOrRedirect } from '@/components/shell/session';
import { authorizeStaffClaimPage } from '@/features/staff/claims/server/authorize-staff-claim-page';
import { STAFF_OFFICE_FORM } from '@/components/office/office-form';
import officeStyles from '@/components/office/office-form.module.css';
import { PageHead } from '@interdomestik/ui';
import {
  countStaffClaims,
  getStaffClaimsList,
  type StaffClaimsListItem,
} from '@interdomestik/domain-claims';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { buildStaffClaimsFilterOptions } from './staff-claims-filter-options';
import { StaffClaimsControls } from './staff-claims-controls';
import { StaffClaimsPagination } from './staff-claims-pagination';
import { StaffClaimsOverview } from './staff-claims-overview';
import { staffQueueView } from './staff-claims-page-filters';
import { staffTaskLabels } from './staff-case-next-step';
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
  const requestedPage = parseStaffClaimsPage(resolvedSearchParams.page);
  const view =
    session.user.role === 'staff'
      ? staffQueueView(getSingleParam(resolvedSearchParams.view))
      : undefined;
  const queue = view
    ? await getStaffClaimsList({
        ...queueFilters,
        limit: STAFF_CLAIMS_PAGE_SIZE,
        queue: { session, page: requestedPage, view, taskLabels: staffTaskLabels(tClaims) },
      })
    : null;
  const total = view ? queue?.counts[view] : await countStaffClaims(queueFilters);
  if (total == null) return notFound();
  const pageCount = Math.max(1, Math.ceil(total / STAFF_CLAIMS_PAGE_SIZE));
  const currentPage = queue ? queue.page : Math.min(requestedPage, pageCount);
  const claims =
    queue?.claims ??
    (await getStaffClaimsList({
      ...queueFilters,
      limit: STAFF_CLAIMS_PAGE_SIZE,
      offset: (currentPage - 1) * STAFF_CLAIMS_PAGE_SIZE,
    }));
  if (!claims) return notFound();
  const attention = queue?.attention ?? {};
  const queueGroup = (claim: StaffClaimsListItem) => {
    if (!view) return null;
    return attention[claim.id]?.nextActor === 'member' ? 'member' : 'staff';
  };
  const displayedClaims = view
    ? [
        ...claims.filter(claim => queueGroup(claim) === 'staff'),
        ...claims.filter(claim => queueGroup(claim) === 'member'),
      ]
    : claims;
  const hrefFilters = {
    assigned: currentAssignment,
    diasporaOrigin: currentDiasporaOrigin,
    search: currentSearch,
    status: currentStatus,
    view,
  };
  const paginationHref = (page: number) =>
    `/${locale}${buildStaffClaimsHref({ ...hrefFilters, page })}`;
  const queueDisplayResults = () => {
    const lateCheckIncomplete = view === 'late' && queue?.assignedCap != null;
    const shown =
      view &&
      !lateCheckIncomplete &&
      tClaims(
        queue?.capped && view !== 'late'
          ? 'staff_queue.picture.capped_results'
          : 'staff_queue.picture.results',
        {
          count: total,
        }
      );
    const capNotice = queue?.capped ? tClaims('staff_queue.picture.cap_notice') : undefined;
    const incompleteEmpty = lateCheckIncomplete && claims.length === 0;
    const hasActiveFilters =
      !!currentSearch ||
      !!currentStatus ||
      currentAssignment !== 'all' ||
      currentDiasporaOrigin !== 'all';
    return { lateCheckIncomplete, shown, capNotice, incompleteEmpty, hasActiveFilters };
  };
  const { lateCheckIncomplete, shown, capNotice, incompleteEmpty, hasActiveFilters } =
    queueDisplayResults();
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
      view,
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

  const renderQueuePage = () => {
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
            queue &&
            view && (
              <StaffClaimsOverview
                view={view}
                queue={queue}
                filters={hrefFilters}
                locale={locale}
                tClaims={tClaims}
              />
            )
          }
          visibleResults={shown}
          pendingFilterLabel={tClaims('staff_queue.pending_filter')}
          pendingSearchLabel={tClaims('staff_queue.pending_search')}
          searchInputLabel={tClaims(
            view ? 'staff_queue.picture.search_label' : 'staff_queue.search_label'
          )}
          searchLabel={tClaims('staff_queue.search')}
          searchPlaceholder={tClaims(
            view ? 'staff_queue.picture.search_placeholder' : 'staff_queue.search_placeholder'
          )}
          statusFilterLabel={tClaims('staff_queue.status_filter_label')}
          statusOptions={statusFilterOptions}
          showDefaultAssignment={session.user.role === 'staff'}
        >
          {capNotice && !incompleteEmpty && <p>{capNotice}</p>}
          <output className="sr-only" data-testid="staff-claims-results-count">
            {!queue?.capped && resultsCount}
            {resultsFilters && <> {resultsFilters}</>}
            {lateCheckIncomplete && tClaims('staff_queue.picture.late_incomplete')}
            {view && shown && (
              <>
                {' '}
                {shown} {tClaims(`staff_queue.picture.filter.${view}`)}
              </>
            )}
          </output>

          <StaffClaimsQueue
            claims={displayedClaims}
            emptyTitle={incompleteEmpty ? capNotice : undefined}
            getGroup={queueGroup}
            hasActiveFilters={hasActiveFilters || (view !== undefined && view !== 'all')}
            picture={!!view}
            locale={locale}
            renderRow={(claim, heading) => (
              <StaffClaimsRow
                key={claim.id}
                claim={claim}
                currentStaffId={session.user.id}
                heading={heading}
                picture={!!view}
                locale={locale}
                attention={attention[claim.id] ?? null}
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
            status={tClaims('staff_queue.pagination.status', {
              page: currentPage,
              pages: pageCount,
            })}
          />
        </StaffClaimsControls>
      </div>
    );
  };
  return renderQueuePage();
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
