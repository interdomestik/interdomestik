import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { ArrowRight } from 'lucide-react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';

import { OUTLINED_LINK, PRIMARY_LINK } from './member-portal-link-styles';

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
    <section
      aria-labelledby="member-turn-title"
      className="grid min-w-0 gap-3 rounded-2xl border-2 border-[hsl(var(--warning-soft-foreground))] bg-[hsl(var(--warning-soft))] p-4 text-[hsl(var(--warning-soft-foreground))] [overflow-wrap:anywhere] sm:p-5 forced-colors:border-[CanvasText]"
      data-testid="member-turn"
    >
      <h2 id="member-turn-title" className="flex items-center gap-2 font-semibold">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full border border-current"
        >
          <ArrowRight className="size-4" />
        </span>
        {copy.title}
      </h2>
      <p className="whitespace-pre-wrap text-xl font-semibold leading-tight">
        {request.requestedInformation}
      </p>
      <p className="whitespace-pre-wrap">{request.explanationForMember}</p>
      <dl className="grid gap-1">
        <dt className="font-semibold">{copy.office_deadline}</dt>
        <dd>
          <time dateTime={request.dueAt}>{officeDeadline}</time> ({copy.office_time_zone})
        </dd>
      </dl>
      {overdue && <p className="text-sm">{copy.late_upload}</p>}
      <Link
        className={`${PRIMARY_LINK} w-full text-center sm:w-fit`}
        href={requestUrl}
        prefetch={false}
      >
        <span className="mx-auto">{copy.open_request}</span>
      </Link>
      <dl className="grid gap-1 border-t border-current pt-3 text-sm">
        <dt className="font-semibold">{copy.insurer_deadline}</dt>
        <dd>{copy.insurer_unconfirmed}</dd>
      </dl>
    </section>
  );
}
