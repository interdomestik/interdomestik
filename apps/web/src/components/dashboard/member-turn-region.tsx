import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';

import { memberCaseHref } from './member-case-entry-link';
import { headlineClass } from './member-headline';
import rows from './member-rows.module.css';
import styles from './member-task.module.css';

type PendingRequest = Awaited<ReturnType<typeof getMemberPendingInformationRequest>>;

export type MemberTurnResult = Readonly<{ ok: true; request: PendingRequest } | { ok: false }>;

export type MemberTurnCopy = Readonly<{
  title: string;
  office_deadline: string;
  office_time_zone: string;
  late_upload: string;
  insurer_deadline: string;
  insurer_unconfirmed: string;
  open_request: string;
  earliest: string;
  loading: string;
  error: string;
}>;

type Props = Readonly<{
  copy: MemberTurnCopy;
  locale: AppLocale;
  promise: Promise<MemberTurnResult>;
  retry: string;
}>;

/** Large outline of the task. Only the first of two at a time shows; its text is announced. */
export function MemberFocusLoading({ label }: Readonly<{ label?: string }>) {
  return (
    <div data-focus="loading">
      {label && <output className={styles.lead}>{label}</output>}
      <div aria-hidden="true" className={styles.bars} data-size="large">
        <div />
        <div />
      </div>
    </div>
  );
}

export async function MemberTurnRegion({ copy, locale, promise, retry }: Props) {
  const result = await promise;
  if (!result.ok) {
    return (
      <div data-focus="turn-error">
        <p className={styles.focusAlert} role="alert">
          {copy.error}
        </p>
        <a className={styles.retry} href={`/${locale}/member`}>
          {retry}
        </a>
      </div>
    );
  }
  const { request } = result;
  if (!request) return <span hidden data-testid="member-turn-empty" />;

  const officeDeadline = formatPilotDateTime(request.dueAt, locale, '');
  const overdue = Date.parse(request.dueAt) < Date.now();
  // A claim id without an addressable detail URL keeps the request content but gets no link.
  const caseHref = memberCaseHref(request.claimId);
  return (
    <section aria-labelledby="member-turn-title" data-focus="turn" data-testid="member-turn">
      <h2 id="member-turn-title" className={styles.eyebrow}>
        {copy.title}
      </h2>
      <p className={headlineClass(request.requestedInformation)}>{request.requestedInformation}</p>
      <p className={styles.lead}>{request.explanationForMember}</p>
      <dl className={styles.deadline}>
        <dt>{copy.office_deadline}</dt>
        <dd>
          <time dateTime={request.dueAt}>{officeDeadline}</time>{' '}
          <span>({copy.office_time_zone})</span>
          {overdue && <p className={`${rows.warning} ${styles.late}`}>{copy.late_upload}</p>}
        </dd>
      </dl>
      {caseHref !== null && (
        <Link
          className={rows.button}
          href={`${caseHref}#information-request-${encodeURIComponent(request.requestId)}`}
          prefetch={false}
        >
          {copy.open_request}
          <ArrowRight aria-hidden="true" />
        </Link>
      )}
      <dl className={styles.insurer}>
        <dt>{copy.insurer_deadline}</dt>
        <dd>{copy.insurer_unconfirmed}</dd>
      </dl>
      <p className={styles.earliest}>{copy.earliest}</p>
    </section>
  );
}
