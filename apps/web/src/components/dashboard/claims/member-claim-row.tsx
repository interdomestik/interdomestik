import { Link } from '@/i18n/routing';
import type { ClaimsListItem } from '@/lib/api/claims';
import { formatClaimAmount } from '@/lib/utils/currency';
import { formatPilotDate } from '@/lib/utils/date';
import { TableCell, TableRow } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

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
      className={`${column === 'status' ? 'flex' : 'hidden'} min-w-0 flex-wrap items-baseline gap-x-2 p-0 text-[0.9375rem] text-muted-foreground min-[900px]:table-cell min-[900px]:p-2 min-[900px]:text-base min-[900px]:text-foreground ${column === 'created' ? 'min-[900px]:text-right' : 'min-[900px]:text-left'}`}
      headers={headerIdPrefix && `${headerIdPrefix}-${column}`}
      role="cell"
    >
      <span
        aria-hidden="true"
        className={`max-w-full text-left min-[900px]:hidden ${column === 'status' ? 'sr-only' : ''}`}
      >
        {label}
      </span>
      <div
        className={`min-w-0 max-w-full text-left [overflow-wrap:anywhere] [&>*]:max-w-full [&>*]:whitespace-normal min-[900px]:[text-align:inherit] ${column === 'status' ? 'w-full' : ''}`}
      >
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

/** The phone shows the title and phase; the full table starts at 900px. */
export function MemberClaimRow({
  claim,
  phase,
  locale,
  formatCategory,
  headerIdPrefix,
}: Readonly<{
  claim: ClaimsListItem;
  phase: ReactNode;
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
    status: (
      <>
        {phase}
        {claim.status === 'submitted_to_airline' && (
          <span className="hidden text-sm min-[900px]:block">
            {t('status.submitted_to_airline')}
          </span>
        )}
      </>
    ),
    company: claim.companyName?.trim() || t('table.unavailable'),
    category: formatCategory(claim.category) || t('table.unavailable'),
    amount: amount ? <span className="font-medium">{amount}</span> : unavailable,
    created: <span suppressHydrationWarning>{created || unavailable}</span>,
  };

  const caseSegment = memberCaseSegment(claim.id);
  const titleWords = claim.title.trim().split(/\s+/);
  // The longest locale uses five words for phase and turn together.
  const compactTitle = titleWords.length > 7 ? `${titleWords.slice(0, 7).join(' ')}…` : claim.title;
  const title =
    compactTitle === claim.title ? (
      claim.title
    ) : (
      <>
        <span aria-hidden="true" className="min-[900px]:hidden">
          {compactTitle}
        </span>
        <span className="sr-only min-[900px]:not-sr-only">{claim.title}</span>
      </>
    );

  return (
    <TableRow
      className="relative grid min-w-0 grid-cols-1 gap-1 border-border p-4 [overflow-wrap:anywhere] min-[900px]:static min-[900px]:table-row min-[900px]:p-0"
      role="row"
    >
      <TableCell
        className="block min-w-0 p-0 min-[900px]:table-cell min-[900px]:p-2"
        headers={headerIdPrefix && `${headerIdPrefix}-title`}
        role="cell"
      >
        {caseSegment === null ? (
          <span className="font-semibold">{title}</span>
        ) : (
          <Link
            href={`/member/claims/${caseSegment}`}
            className="inline-flex min-h-14 min-w-11 w-full max-w-full items-center justify-between gap-2 rounded-sm font-semibold text-primary underline-offset-4 [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 min-[900px]:min-h-11 min-[900px]:w-auto min-[900px]:underline min-[900px]:after:hidden dark:text-foreground forced-colors:underline forced-colors:focus-visible:outline"
          >
            <span className="min-w-0">{title}</span>
            <span aria-hidden="true" className="shrink-0 text-xl min-[900px]:hidden">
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
