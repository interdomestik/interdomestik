import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus, type CasePhaseTurn } from '@/components/case-phase/case-phase';
import { ReadFailedRetry } from '@/components/shared/read-failed-retry';
import { MemberPendingDocumentRow } from '@/features/member/claims/components/member-pending-document';
import { Link } from '@/i18n/routing';
import { memberClaimsListHref } from '@/lib/api/claims-list-address';
import { formatNumber } from '@/lib/utils/number';
import type { ClaimsListV2Dto } from '@/server/domains/claims/types';
import { TableBody, TableHead, TableHeader, TableRow } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import { useId } from 'react';
import { ClaimsFilters } from './claims-filters';
import { MEMBER_CLAIM_DETAIL_COLUMNS, MemberClaimRow } from './member-claim-row';
import { MemberClaimsEmptyCard } from './member-claims-empty-card';
import { MemberClaimsPageLink } from './member-claims-page-link';
import { CARD, PAGE_LINK } from './member-claims-table-styles';

type MemberClaimsTableProps = Readonly<{
  answer: ClaimsListV2Dto | null;
  status: string;
  search?: string;
  newCaseHref: string;
  newCaseLabel?: string;
  newCaseAction: string;
}>;

function MemberClaimRows({ rows }: Readonly<{ rows: ClaimsListV2Dto['rows'] }>) {
  const locale = useLocale();
  const t = useTranslations('claims');
  const tCategory = useTranslations('claims.category');
  const headerId = useId();
  // Explicit semantics preserve the accessible table with the block/grid layout.
  return (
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
          {rows.map(claim => {
            const phase = casePhaseFromStatus(claim.status);
            const waiting = typeof claim.requestedInformation === 'string';
            const turn: CasePhaseTurn = phase && phase !== 'draft' ? 'office' : null;
            return (
              <MemberClaimRow
                key={claim.id}
                claim={{
                  id: claim.id,
                  title: claim.title,
                  status: claim.status,
                  category: claim.category,
                  claimAmount: claim.amount,
                  currency: claim.currency,
                  createdAt: claim.createdAt?.toISOString() ?? null,
                  updatedAt: claim.updatedAt?.toISOString() ?? null,
                }}
                waiting={waiting}
                phase={<CasePhase phase={phase} size="small" turn={waiting ? 'you' : turn} />}
                locale={locale}
                formatCategory={category =>
                  category && tCategory.has(category) ? tCategory(category) : ''
                }
                headerIdPrefix={headerId}
              />
            );
          })}
        </TableBody>
      </table>
    </div>
  );
}

function MemberClaimsPagination({
  page,
  totalPages,
  status,
  search,
}: Readonly<{ page: number; totalPages: number; status: string; search?: string }>) {
  const locale = useLocale();
  const t = useTranslations('common');

  function control(direction: 'previous' | 'next', target: number) {
    const testId = `member-claims-page-${direction}`;
    return target < 1 || target > totalPages ? (
      <span aria-disabled="true" className={PAGE_LINK} data-testid={testId}>
        {t(direction)}
      </span>
    ) : (
      <MemberClaimsPageLink href={memberClaimsListHref(status, search, target)} testId={testId}>
        {t(direction)}
      </MemberClaimsPageLink>
    );
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2 [overflow-wrap:anywhere]">
      {control('previous', page - 1)}
      <span className="min-w-0 text-sm text-foreground/70">
        {t('pagination.pageOf', {
          page: formatNumber(page, locale) ?? '',
          total: formatNumber(totalPages, locale) ?? '',
        })}
      </span>
      {control('next', page + 1)}
    </div>
  );
}

function MemberClaimsResults({
  answer,
  status,
  search,
  newCaseHref,
  newCaseLabel,
}: Omit<MemberClaimsTableProps, 'newCaseAction' | 'answer'> &
  Readonly<{ answer: ClaimsListV2Dto }>) {
  const locale = useLocale();
  const t = useTranslations('claims');
  const { rows, memberCounts, pagination } = answer;
  const { page, totalCount } = pagination;
  const totalPages = Math.max(1, pagination.totalPages);
  const emptyLaterPage = !rows.length && page > 1;

  return (
    <>
      {memberCounts?.capped && (
        <output className="block text-sm text-foreground/70">
          {t('showing')} {formatNumber(totalCount, locale)}+
        </output>
      )}
      {!rows.length && (!memberCounts?.capped || emptyLaterPage) && (
        <MemberClaimsEmptyCard
          pageOneHref={emptyLaterPage ? memberClaimsListHref(status, search) : undefined}
          hasFilters={Boolean(search || status !== 'all')}
          newCaseHref={newCaseHref}
          newCaseLabel={newCaseLabel}
        />
      )}
      {rows.length > 0 && <MemberClaimRows rows={rows} />}
      {rows.length > 0 && totalPages > 1 && (
        <MemberClaimsPagination
          page={page}
          totalPages={totalPages}
          status={status}
          search={search}
        />
      )}
    </>
  );
}

export function MemberClaimsTable({
  answer,
  status,
  search,
  newCaseHref,
  newCaseLabel,
  newCaseAction,
}: MemberClaimsTableProps) {
  const locale = useLocale();
  const t = useTranslations('claims');
  const tCommon = useTranslations('common');
  const nextRequest =
    !search && (status === 'all' || status === 'your-turn') && answer?.nextRequest;
  const resultStatus = () => {
    if (!answer) return '';
    const { page, totalPages } = answer.pagination;
    if (!answer.rows.length && page > 1) return t('memberList.pageEmpty');
    return t('memberList.resultStatus', {
      page: formatNumber(page, locale) ?? '',
      pages: formatNumber(Math.max(1, totalPages), locale) ?? '',
      count: answer.rows.length,
    });
  };

  return (
    <div className="min-w-0 max-w-full space-y-2">
      <div data-testid="member-claims-filters-targets">
        <ClaimsFilters status={status} search={search} counts={answer?.memberCounts} />
      </div>
      {nextRequest && (
        <MemberPendingDocumentRow
          claimId={nextRequest.claimId}
          request={{ ...nextRequest, dueAt: nextRequest.dueAt.toISOString() }}
          nextStep
        />
      )}
      <section
        aria-label={t('title')}
        className="min-w-0 space-y-4 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:focus-visible:outline"
        data-testid="member-claims-table-region"
        tabIndex={-1}
      >
        {answer ? (
          <MemberClaimsResults
            answer={answer}
            status={status}
            search={search}
            newCaseHref={newCaseHref}
            newCaseLabel={newCaseLabel}
          />
        ) : (
          <ReadFailedRetry
            message={tCommon('errors.generic')}
            retryLabel={tCommon('tryAgain')}
            testId="member-claims-read-failed"
          />
        )}
      </section>
      <Link href={newCaseHref} data-testid="create-claim-button" className={PAGE_LINK}>
        {newCaseAction}
      </Link>
      <p aria-live="polite" className="text-sm text-foreground/70">
        {resultStatus()}
      </p>
    </div>
  );
}
