import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { STATIC_CHILD_SEGMENTS, toLinkPathSegment } from '@/lib/link-path-segment';
import { formatPilotDateTime } from '@/lib/utils/date';

import { OUTLINED_LINK, PRIMARY_LINK } from './member-portal-link-styles';
import styles from './member-document-turn.module.css';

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
  loading: string;
  error: string;
}>;

type Props = Readonly<{
  copy: MemberTurnCopy;
  locale: AppLocale;
  promise: Promise<MemberTurnResult>;
  retry: string;
}>;

export async function MemberTurnRegion({ copy, locale, promise, retry }: Props) {
  const result = await promise;
  if (!result.ok) {
    return (
      <div className="min-w-0 space-y-3 rounded-2xl border border-[hsl(var(--border-strong))] bg-card p-4 [overflow-wrap:anywhere]">
        <p role="alert">{copy.error}</p>
        <a className={`${OUTLINED_LINK} w-full sm:w-fit`} href={`/${locale}/member`}>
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
  const caseSegment = toLinkPathSegment(request.claimId, STATIC_CHILD_SEGMENTS.memberClaims);
  return (
    <section aria-labelledby="member-turn-title" className={styles.card} data-testid="member-turn">
      <h2 id="member-turn-title" className={styles.turn}>
        <span aria-hidden="true" className={styles.dot} />
        <span className="min-w-0">{copy.title}</span>
      </h2>
      <p className={styles.request}>{request.requestedInformation}</p>
      <p className="whitespace-pre-wrap">{request.explanationForMember}</p>
      <dl className={styles.officeDeadline}>
        <dt className="font-semibold">{copy.office_deadline}</dt>
        <dd>
          <time className="text-base font-bold tabular-nums" dateTime={request.dueAt}>
            {officeDeadline}
          </time>{' '}
          ({copy.office_time_zone})
          {overdue && <p className="mt-2 font-medium">{copy.late_upload}</p>}
        </dd>
      </dl>
      {caseSegment !== null && (
        <Link
          className={`${PRIMARY_LINK} ${styles.openRequest}`}
          href={`/member/claims/${caseSegment}#information-request-${encodeURIComponent(request.requestId)}`}
          prefetch={false}
        >
          <span className="min-w-0">{copy.open_request}</span>
          <ArrowRight aria-hidden="true" className="size-5 shrink-0" />
        </Link>
      )}
      <dl className={styles.insurerDeadline}>
        <dt className="font-semibold">{copy.insurer_deadline}</dt>
        <dd>{copy.insurer_unconfirmed}</dd>
      </dl>
    </section>
  );
}
