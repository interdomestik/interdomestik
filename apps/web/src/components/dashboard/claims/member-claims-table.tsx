'use client';

import { casePhaseFromStatus, type CasePhaseName } from '@/components/case-phase/case-phase';
import { Link } from '@/i18n/routing';
import { formatNumber } from '@/lib/utils/number';
import { StateBlock, TableBody, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { Suspense, use, useCallback, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { MEMBER_CLAIM_DETAIL_COLUMNS, MemberClaimRow } from './member-claim-row';
import { MemberClaimsEmptyCard } from './member-claims-empty-card';
import { CARD, PAGE_LINK, STATE_PANEL } from './member-claims-table-styles';
import { useMemberClaimsListState } from './member-claims-table-state';

type PhaseViews = Readonly<{ neutral: ReactNode; you: ReactNode; office: ReactNode }>;

type MemberClaimsTableProps = Readonly<{
  /** Server-resolved entry matching the intake admission; defaults to the plain intake. */
  newCaseHref?: string;
  /** Replaces the "first case" label when the entry leads to the membership instead. */
  newCaseLabel?: string;
  phases: Readonly<Partial<Record<CasePhaseName, PhaseViews>>>;
  waitingClaimIds?: Promise<readonly string[] | null>;
}>;

function SettledClaimPhase({
  claimId,
  views,
  waitingClaimIds,
}: Readonly<{
  claimId: string;
  views: PhaseViews;
  waitingClaimIds: NonNullable<MemberClaimsTableProps['waitingClaimIds']>;
}>) {
  const waiting = use(waitingClaimIds);
  if (waiting === null) return views.neutral;
  return waiting.includes(claimId) ? views.you : views.office;
}

export function MemberClaimsTable({
  newCaseHref = '/member/claims/new',
  newCaseLabel,
  phases,
  waitingClaimIds,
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
    totalPages,
    totalPagesLabel,
  } = useMemberClaimsListState(locale, t);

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

  // A retained empty-page card already carries the updating copy; show it only once.
  const showsUpdating = !keepsEmptyPage && Boolean(retainedResult?.data.claims.length);
  const showsLoading =
    !showsError && !keepsEmptyPage && (!data || (isPlaceholderData && !showsUpdating));
  const showsSettledEmpty = !showsError && !isPlaceholderData && data?.claims.length === 0;
  const hasRows = !showsError && !showsLoading && Boolean(data?.claims.length);
  // Keep the retained rows' links mounted at their original pagination endpoints.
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
    <div className="min-w-0 max-w-full space-y-4">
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

        {(showsSettledEmpty || keepsEmptyPage) && (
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
            <table
              aria-label={t('title')}
              className="block w-full min-[900px]:table min-[900px]:table-fixed"
              role="table"
            >
              <TableHeader
                className="sr-only bg-background min-[900px]:not-sr-only min-[900px]:table-header-group"
                role="rowgroup"
              >
                <TableRow
                  className="block border-[hsl(var(--border-strong))] hover:bg-transparent min-[900px]:table-row [&_th]:block [&_th]:py-3 [&_th]:font-semibold [&_th]:text-foreground min-[900px]:[&_th]:table-cell min-[900px]:[&_th:last-child]:text-right"
                  role="row"
                >
                  <TableHead
                    id={`${headerId}-title`}
                    className="min-[900px]:w-1/4"
                    role="columnheader"
                  >
                    {t('detail.continuity.caseLabel')}
                  </TableHead>
                  {MEMBER_CLAIM_DETAIL_COLUMNS.map(column => (
                    <TableHead
                      key={column}
                      id={`${headerId}-${column}`}
                      className={column === 'status' ? 'min-[900px]:w-1/5' : undefined}
                      role="columnheader"
                    >
                      {t(`table.${column}`)}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody className="block min-[900px]:table-row-group" role="rowgroup">
                {data.claims.map(claim => {
                  const phase = casePhaseFromStatus(claim.status);
                  const views = phase && phases[phase];
                  return (
                    <MemberClaimRow
                      key={claim.id}
                      claim={claim}
                      phase={
                        views && waitingClaimIds ? (
                          <Suspense fallback={views.neutral}>
                            <SettledClaimPhase
                              claimId={claim.id}
                              views={views}
                              waitingClaimIds={waitingClaimIds}
                            />
                          </Suspense>
                        ) : (
                          views && views.neutral
                        )
                      }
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
      <p aria-live="polite" className={announcementClassName}>
        {resultStatus}
      </p>
    </div>
  );
}
