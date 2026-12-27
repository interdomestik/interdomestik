import { asksForChassisPhoto, previewWords } from '@/components/dashboard/member-home-case';
import { Link } from '@/i18n/routing';
import type { ClaimsListItem } from '@/lib/api/claims';
import { formatClaimAmount } from '@/lib/utils/currency';
import { formatPilotDate } from '@/lib/utils/date';
import { ChevronRight } from 'lucide-react';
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
      className={`${column === 'status' ? 'flex' : 'sr-only'} min-w-0 flex-wrap items-baseline gap-x-2 p-0 text-[0.9375rem] text-muted-foreground`}
      headers={headerIdPrefix && `${headerIdPrefix}-${column}`}
      role="cell"
    >
      <span aria-hidden="true" className="sr-only">
        {label}
      </span>
      <div
        className={`min-w-0 max-w-full text-start [overflow-wrap:anywhere] [&>*]:max-w-full [&>*]:whitespace-normal ${column === 'status' ? 'w-full' : ''}`}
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
  waiting,
}: Readonly<{
  claim: ClaimsListItem;
  phase: ReactNode;
  waiting?: boolean;
  locale: string;
  formatCategory: (category: string | null | undefined) => string;
  headerIdPrefix?: string;
}>): React.JSX.Element {
  const t = useTranslations('claims');
  const step = useTranslations('claims-tracking.case_companion.status_sentence');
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
        {waiting && claim.requestedInformation ? (
          <p className="mt-2 text-muted-foreground" data-testid="member-case-row-note">
            {asksForChassisPhoto({ requestedInformation: claim.requestedInformation })
              ? t('memberList.chassis')
              : previewWords(claim.requestedInformation, 12)}
          </p>
        ) : null}
        {waiting === false && claim.status && step.has(claim.status) ? (
          <p className="mt-2 text-muted-foreground" data-testid="member-case-row-note">
            {step(claim.status)}
          </p>
        ) : null}
        {claim.status === 'submitted_to_airline' && (
          <span className="sr-only">{t('status.submitted_to_airline')}</span>
        )}
      </>
    ),
    company: claim.companyName?.trim() || t('table.unavailable'),
    category: formatCategory(claim.category) || t('table.unavailable'),
    amount: amount ? <span className="font-medium">{amount}</span> : unavailable,
    created: <span suppressHydrationWarning>{created || unavailable}</span>,
  };

  const caseSegment = memberCaseSegment(claim.id);
  const preview = previewWords(claim.title, 7);
  const title =
    preview === claim.title ? (
      claim.title
    ) : (
      <>
        <span aria-hidden="true">{preview}</span>
        <span className="sr-only">{claim.title}</span>
      </>
    );

  return (
    <TableRow
      data-testid="member-case-row"
      data-case-waiting={waiting || undefined}
      className={`relative grid min-w-0 grid-cols-1 gap-1 py-2 [overflow-wrap:anywhere] ${waiting ? 'mb-2 rounded-[var(--radius)] border border-primary/40 bg-primary-soft px-[min(1rem,4vw)] hover:bg-primary-soft' : 'border-border last:border-b-0 hover:bg-transparent'}`}
      role="row"
    >
      <TableCell
        className="block min-w-0 p-0"
        headers={headerIdPrefix && `${headerIdPrefix}-title`}
        role="cell"
      >
        {caseSegment === null ? (
          <span className="font-semibold">{title}</span>
        ) : (
          <Link
            href={`/member/claims/${caseSegment}`}
            className="inline-flex min-h-11 min-w-11 w-full items-center justify-between gap-2 rounded-sm font-semibold text-foreground underline-offset-4 [overflow-wrap:anywhere] after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:underline forced-colors:focus-visible:outline"
          >
            <span className="min-w-0">{title}</span>
            <ChevronRight aria-hidden="true" className="size-4 shrink-0 text-primary" />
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
