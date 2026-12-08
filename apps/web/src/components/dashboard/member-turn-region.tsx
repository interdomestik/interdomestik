import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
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
      <div className="min-w-0 space-y-3 rounded-2xl border border-[hsl(var(--border-strong))] p-4">
        <p role="alert">{copy.error}</p>
        <a className={OUTLINED_LINK} href={`/${locale}/member`}>
          {retry}
        </a>
      </div>
    );
  }
  const { request } = result;
  if (!request) return <span hidden data-testid="member-turn-empty" />;

  const officeDeadline = formatPilotDateTime(request.dueAt, locale, '');
  const overdue = Date.parse(request.dueAt) < Date.now();
  const requestUrl = `/member/claims/${encodeURIComponent(request.claimId)}#information-request-${encodeURIComponent(request.requestId)}`;
  return (
    <section aria-label={copy.title} className={styles.card} data-testid="member-turn">
      <h2 className={styles.turn}>
        <span aria-hidden="true" className={styles.turnIcon}>
          <ArrowRight className="size-4" />
        </span>
        {copy.title}
      </h2>
      <p className={styles.request}>{request.requestedInformation}</p>
      <p className="whitespace-pre-wrap">{request.explanationForMember}</p>
      <dl className={styles.officeDeadline}>
        <dt className="font-semibold">{copy.office_deadline}</dt>
        <dd>
          <time dateTime={request.dueAt}>{officeDeadline}</time> ({copy.office_time_zone})
        </dd>
      </dl>
      {overdue && <p className="text-sm">{copy.late_upload}</p>}
      <Link className={`${PRIMARY_LINK} w-full text-center`} href={requestUrl} prefetch={false}>
        <span className="mx-auto">{copy.open_request}</span>
      </Link>
      <dl className={styles.insurerDeadline}>
        <dt className="font-semibold">{copy.insurer_deadline}</dt>
        <dd>{copy.insurer_unconfirmed}</dd>
      </dl>
    </section>
  );
}
