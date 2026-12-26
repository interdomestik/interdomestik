import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { Button } from '@interdomestik/ui';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';

import { memberCaseHref } from './member-case-href';
import { headlineClass } from './member-headline';
import styles from './member-home.module.css';

export type PendingRequest = NonNullable<
  Awaited<ReturnType<typeof getMemberPendingInformationRequest>>
>;

export type MemberTurnResult = { ok: true; request: PendingRequest | null } | { ok: false };

export type MemberTurnCopy = Readonly<{
  title: string;
  office_deadline: string;
  office_time_zone: string;
  late_upload: string;
  insurer_deadline: string;
  insurer_unconfirmed: string;
  open_request: string;
  loading: string;
  error: string;
}>;

type Props = Readonly<{
  copy: MemberTurnCopy;
  locale: AppLocale;
  request: PendingRequest;
  phase?: React.ReactNode;
}>;

/** The open document request with the earliest deadline: what, why, until when, and one action. */
export function MemberTurn({ copy, locale, request, phase }: Props) {
  const officeDeadline = formatPilotDateTime(request.dueAt, locale, '');
  const overdue = Date.parse(request.dueAt) < Date.now();
  // A claim id without an addressable detail URL keeps the request content but gets no link.
  const caseHref = memberCaseHref(request.claimId);
  // The page of the request shows both texts in full; here the action stays in the first screen.
  const short = caseHref ? styles.short : '';
  return (
    <section aria-label={copy.title} data-testid="member-turn">
      {phase ?? <p className={styles.eyebrow}>{copy.title}</p>}
      <h2 className={`${headlineClass(request.requestedInformation)} ${short}`}>
        {request.requestedInformation}
      </h2>
      <p className={`type-lead ${styles.lead} ${short}`}>{request.explanationForMember}</p>
      <dl className={styles.due}>
        <dt className="type-small">{copy.office_deadline}</dt>
        <dd>
          <time dateTime={request.dueAt}>{officeDeadline}</time>{' '}
          <span className="type-small">({copy.office_time_zone})</span>
          {overdue && (
            <p
              className={`rounded-lg bg-[hsl(var(--warning-soft))] px-4 py-3 font-semibold text-[hsl(var(--warning-soft-foreground))] ${styles.late}`}
            >
              {copy.late_upload}
            </p>
          )}
        </dd>
      </dl>
      {caseHref && (
        <Button asChild size="xl" className={styles.main}>
          <Link
            href={`${caseHref}#information-request-${encodeURIComponent(request.requestId)}`}
            prefetch={false}
          >
            {copy.open_request}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      )}
      <dl className={`type-small ${styles.insurer}`}>
        <dt>{copy.insurer_deadline}:</dt>
        <dd>{copy.insurer_unconfirmed}</dd>
      </dl>
    </section>
  );
}
