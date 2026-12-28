'use client';

import { casePhaseFromStatus, type CasePhaseName } from '@/components/case-phase/case-phase';
import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { StateBlock, TableBody, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useCallback, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { ClaimsFilters } from './claims-filters';
import { MEMBER_CLAIM_DETAIL_COLUMNS, MemberClaimRow } from './member-claim-row';
import { MemberClaimsEmptyCard } from './member-claims-empty-card';
import { CARD, PAGE_LINK, STATE_PANEL } from './member-claims-table-styles';
import { useMemberClaimsListState } from './member-claims-table-state';

type PhaseViews = Readonly<{ neutral: ReactNode; you: ReactNode; office: ReactNode }>;

type MemberClaimsTableProps = Readonly<{
  viewer: string;
  /** Server-resolved entry matching the intake admission; defaults to the plain intake. */
  newCaseHref?: string;
  /** Replaces the "first case" label when the entry leads to the membership instead. */
  newCaseLabel?: string;
  phases: Readonly<Partial<Record<CasePhaseName, PhaseViews>>>;
  newCaseAction?: string;
  nextRequest?: ReactNode;
  previewClaimId?: string;
  nextRequestFailure?: ReactNode;
  refreshRequestPreview?: boolean;
}>;

export function MemberClaimsTable(props: MemberClaimsTableProps) {
  return <MemberClaimsViewerTable key={props.viewer} {...props} />;
}

function MemberClaimsViewerTable({
  viewer,
  newCaseHref = '/member/claims/new',
  newCaseLabel,
  phases,
  newCaseAction,
  nextRequest,
  previewClaimId,
  nextRequestFailure,
  refreshRequestPreview,
}: MemberClaimsTableProps) {
  const locale = useLocale();
  const t = useTranslations('claims');
  const tCategory = useTranslations('claims.category');
  const tCommon = useTranslations('common');
  const headerId = useId();
  const {
    data,
    effectivePage,
    getPageLinkProps,
    hasFilters,
    isPagePending,
    isPending,
    isPlaceholderData,
    isRetrying,
    keepsEmptyPage,
    pageEmptyMessage,
    pageLabel,
    retainedResult,
    resultStatus,
    retry,
    showsError,
    showsNextRequest,
    totalPages,
    totalPagesLabel,
    viewerRejected,
  } = useMemberClaimsListState(viewer, locale, t, refreshRequestPreview);

  const regionRef = useRef<HTMLElement>(null);
  const removedFocusedControl = useRef<HTMLElement>(null);
  const watchControl = useCallback((control: HTMLElement | null) => {
    if (!control) return;
    return () => {
      if (control === document.activeElement) removedFocusedControl.current = control;
    };
  }, []);
  useLayoutEffect(() => {
    if (!removedFocusedControl.current) {
      return;
    }
    if (!removedFocusedControl.current.isConnected && document.activeElement === document.body) {
      regionRef.current?.focus();
    }
    removedFocusedControl.current = null;
  });

  if (viewerRejected) return null;
  const showsUpdating = !keepsEmptyPage && Boolean(retainedResult?.data.claims.length);
  const showsLoading =
    !showsError && !keepsEmptyPage && (!data || (isPlaceholderData && !showsUpdating));
  const showsSettledEmpty = !showsError && !isPlaceholderData && data?.claims.length === 0;
  const footerAction = newCaseAction ?? newCaseLabel;
  const showsCapped = !showsError && !isPlaceholderData && data?.memberCounts?.capped;
  const matchesPreviewCase = data?.claims.some(
    claim => claim.id === previewClaimId && claim.waitingForMember
  );
  const renderNextRequest = () =>
    showsNextRequest && (nextRequestFailure || (matchesPreviewCase && nextRequest));
  const hasRows = !showsError && !showsLoading && Boolean(data?.claims.length);
  const controlPage = data?.page ?? effectivePage;
  // The indicator describes the rows on screen, which stay the previous page while updating.
  const controlPageLabel = isPlaceholderData
    ? (formatNumber(controlPage, locale) ?? '')
    : pageLabel;
  let announcementClassName = 'text-sm text-foreground/70';
  if (keepsEmptyPage) {
    // Keep the completion announcement mounted without showing the old empty-page copy.
    announcementClassName = 'sr-only';
  }

  function pageControl(direction: 'previous' | 'next', target: number, isEnd: boolean) {
    const testId = `member-claims-page-${direction}`;
    if (isEnd) {
      return (
        <span aria-disabled="true" className={PAGE_LINK} data-testid={testId}>
          {tCommon(direction)}
        </span>
      );
    }
    return (
      <Link
        {...getPageLinkProps(target)}
        className={PAGE_LINK}
        data-testid={testId}
        ref={watchControl}
      >
        {tCommon(direction)}
      </Link>
    );
  }

  const formatCategory = (category: string | null | undefined) =>
    category && tCategory.has(category) ? tCategory(category) : '';

  return (
    <div className="min-w-0 max-w-full space-y-2">
      {newCaseAction && (
        <div
          data-testid="member-claims-filters-targets"
          className="[&_button]:min-h-11 [&_button]:min-w-11"
        >
          <ClaimsFilters
            compact
            locale={locale}
            showSearch={(data?.memberCounts?.all ?? 0) > 10}
            counts={showsError || isPlaceholderData ? undefined : data?.memberCounts}
          />
        </div>
      )}
      {renderNextRequest()}
      <section
        aria-busy={Boolean(isPending || showsLoading)}
        aria-label={t('title')}
        className="min-w-0 space-y-4 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
        data-testid={hasRows && !isPlaceholderData ? 'member-claims-table-region' : undefined}
        ref={regionRef}
        tabIndex={-1}
      >
        {showsLoading && (
          <div className={STATE_PANEL}>
            <StateBlock kind="waiting" title={tCommon('loading')} />
          </div>
        )}
        {showsError && (
          <div className={STATE_PANEL}>
            <StateBlock
              kind="error"
              title={tCommon('errors.generic')}
              description={null}
              action={
                <button
                  aria-busy={isRetrying || undefined}
                  aria-disabled={isRetrying || undefined}
                  className={`${PAGE_LINK} aria-disabled:cursor-wait`}
                  onClick={retry}
                  ref={watchControl}
                  type="button"
                >
                  {isRetrying ? tCommon('processing') : tCommon('tryAgain')}
                </button>
              }
            />
          </div>
        )}
        {showsCapped && (
          <output className="block text-sm text-foreground/70">
            {t('showing')} {formatNumber(data.totalCount, locale)}+
          </output>
        )}

        {((showsSettledEmpty && (!showsCapped || effectivePage > 1)) || keepsEmptyPage) && (
          <MemberClaimsEmptyCard
            effectivePage={effectivePage}
            getPageLinkProps={getPageLinkProps}
            guidanceId={`${headerId}-page-one`}
            hasFilters={hasFilters}
            keepsEmptyPage={keepsEmptyPage}
            newCaseHref={newCaseHref}
            newCaseLabel={newCaseLabel}
            pageEmptyMessage={pageEmptyMessage}
            showsSettledEmpty={showsSettledEmpty}
            watchControl={watchControl}
          />
        )}

        {showsUpdating && (
          <output className="block text-sm text-foreground/70">{t('memberList.updating')}</output>
        )}

        {hasRows && data && (
          <div className={CARD}>
            <table aria-label={t('title')} className="block w-full" role="table">
              <TableHeader className="sr-only" role="rowgroup">
                <TableRow
                  className="block border-[hsl(var(--border-strong))] hover:bg-transparent [&_th]:block"
                  role="row"
                >
                  <TableHead id={`${headerId}-title`} role="columnheader">
                    {t('detail.continuity.caseLabel')}
                  </TableHead>
                  {MEMBER_CLAIM_DETAIL_COLUMNS.map(column => (
                    <TableHead key={column} id={`${headerId}-${column}`} role="columnheader">
                      {t(`table.${column}`)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody className="block px-[min(1.125rem,5vw)] py-3" role="rowgroup">
                {data.claims.map(claim => {
                  const phase = casePhaseFromStatus(claim.status);
                  const views = phase && phases[phase];
                  const waiting = claim.waitingForMember === true;
                  const office = data.memberCounts && phase !== 'draft' && phase !== null;
                  const rowPhase = () => {
                    if (!views) return views;
                    if (waiting) return views.you;
                    return office ? views.office : views.neutral;
                  };
                  return (
                    <MemberClaimRow
                      key={claim.id}
                      claim={claim}
                      waiting={waiting}
                      phase={rowPhase()}
                      locale={locale}
                      formatCategory={formatCategory}
                      headerIdPrefix={headerId}
                    />
                  );
                })}
              </TableBody>
            </table>
          </div>
        )}

        {hasRows && totalPages > 1 && (
          <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere]">
            {pageControl('previous', controlPage - 1, controlPage <= 1)}
            <span className="min-w-0 text-sm text-foreground/70">
              {tCommon('pagination.pageOf', { page: controlPageLabel, total: totalPagesLabel })}
            </span>
            {pageControl('next', controlPage + 1, controlPage >= totalPages)}
          </div>
        )}

        {isPagePending && (
          <output
            data-testid="member-claims-pagination-pending"
            className="block text-sm text-foreground/70"
          >
            {tCommon('processing')}
          </output>
        )}
      </section>
      {footerAction && (
        <Link href={newCaseHref} data-testid="create-claim-button" className={PAGE_LINK}>
          {footerAction}
        </Link>
      )}
      <p aria-live="polite" className={announcementClassName}>
        {resultStatus}
      </p>
    </div>
  );
}
