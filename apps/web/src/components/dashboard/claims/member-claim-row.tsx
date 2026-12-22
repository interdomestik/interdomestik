import { Link } from '@/i18n/routing';
import type { ClaimsListItem } from '@/lib/api/claims';
import { formatClaimAmount } from '@/lib/utils/currency';
import { formatPilotDate } from '@/lib/utils/date';
import { TableCell, TableRow } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import { ClaimStatusBadge } from './claim-status-badge';

export const MEMBER_CLAIM_DETAIL_COLUMNS = [
  'status',
  'company',
  'category',
  'amount',
  'created',
] as const;

type DetailColumn = (typeof MEMBER_CLAIM_DETAIL_COLUMNS)[number];

function ClaimDetailCell({
  children,
  column,
  headerIdPrefix,
  label,
}: Readonly<{
  children: ReactNode;
  column: DetailColumn;
  headerIdPrefix?: string;
  label: string;
}>) {
  return (
    <TableCell
      className={`flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-1 p-0 text-right md:table-cell md:p-2 ${
        column === 'created' ? 'md:text-right' : 'md:text-left'
      }`}
      headers={headerIdPrefix && `${headerIdPrefix}-${column}`}
      role="cell"
    >
      <span
        aria-hidden="true"
        className="max-w-full text-left font-medium text-muted-foreground md:hidden"
      >
        {label}
      </span>
      <div className="min-w-0 max-w-full text-left [overflow-wrap:anywhere] [&>*]:max-w-full [&>*]:whitespace-normal md:[text-align:inherit]">
        {children}
      </div>
    </TableCell>
  );
}

// Static routes next to the case detail under /member/claims (app/[locale]/(app)/member/claims).
// The row test derives this list from the app directory, so a new sibling route fails it.
export const MEMBER_CLAIMS_STATIC_ROUTES: ReadonlySet<string> = new Set(['new']);

// A case id is one encoded path segment. No link can reach a case whose id is a dot segment
// ('.' or '..', also when percent-encoded, which the browser resolves away) or the name of a
// static sibling route (which Next serves instead of the case): show its title only.
function memberCaseSegment(id: string): string | null {
  if (id === '.' || id === '..') return null;
  const segment = encodeURIComponent(id);
  return MEMBER_CLAIMS_STATIC_ROUTES.has(segment) ? null : segment;
}

/** One set of links and cells: member-home card styling on phones, table rows on desktop. */
export function MemberClaimRow({
  claim,
  locale,
  formatCategory,
  headerIdPrefix,
}: Readonly<{
  claim: ClaimsListItem;
  locale: string;
  formatCategory: (category: string | null | undefined) => string;
  headerIdPrefix?: string;
}>): React.JSX.Element {
  const t = useTranslations('claims');
  const amount = formatClaimAmount(claim.claimAmount, claim.currency, locale);
  const created = formatPilotDate(claim.createdAt, locale, '');
  const unavailable = (
    <>
      <span aria-hidden="true">-</span>
      <span className="sr-only">{t('table.unavailable')}</span>
    </>
  );
  const details: Record<DetailColumn, ReactNode> = {
    status: <ClaimStatusBadge status={claim.status} />,
    company: claim.companyName?.trim() || t('table.unavailable'),
    category: formatCategory(claim.category) || t('table.unavailable'),
    amount: amount ? <span className="font-medium">{amount}</span> : unavailable,
    created: <span suppressHydrationWarning>{created || unavailable}</span>,
  };

  const caseSegment = memberCaseSegment(claim.id);
  return (
    <TableRow
      className="grid min-w-0 grid-cols-1 gap-3 rounded-2xl border border-[hsl(var(--border-strong))] bg-[hsl(var(--surface))] p-4 [overflow-wrap:anywhere] hover:bg-[hsl(var(--surface))] md:table-row md:rounded-none md:border-0 md:border-b md:bg-transparent md:p-0 md:hover:bg-muted/50 forced-colors:border-[CanvasText]"
      role="row"
    >
      <TableCell
        className="block min-w-0 border-b px-0 pb-2 pt-0 md:table-cell md:border-0 md:p-2"
        headers={headerIdPrefix && `${headerIdPrefix}-title`}
        role="cell"
      >
        {caseSegment === null ? (
          <span className="font-semibold">{claim.title}</span>
        ) : (
          <Link
            href={`/member/claims/${caseSegment}`}
            className="inline-flex min-h-11 min-w-11 max-w-full items-center justify-between gap-2 rounded-sm font-semibold underline-offset-4 max-md:min-h-14 max-md:w-full max-md:text-base max-md:leading-[1.35] max-md:text-primary dark:max-md:text-foreground [overflow-wrap:anywhere] hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 md:min-h-6 md:min-w-6 md:underline forced-colors:underline forced-colors:focus-visible:outline"
          >
            <span className="min-w-0">{claim.title}</span>
            <span aria-hidden="true" className="hidden shrink-0 text-xl max-md:inline">
              →
            </span>
          </Link>
        )}
      </TableCell>
      {MEMBER_CLAIM_DETAIL_COLUMNS.map(column => (
        <ClaimDetailCell
          key={column}
          column={column}
          headerIdPrefix={headerIdPrefix}
          label={t(`table.${column}`)}
        >
          {details[column]}
        </ClaimDetailCell>
      ))}
    </TableRow>
  );
}
