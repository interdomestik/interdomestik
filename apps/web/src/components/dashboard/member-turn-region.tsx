import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { Button } from '@interdomestik/ui';
import { ArrowRight, Camera, FileText } from 'lucide-react';
import type { ReactNode } from 'react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';

import { memberCaseHref } from './member-case-href';
import { ChassisPhotoArt } from './member-home-art';
import { asksForChassisPhoto, previewWords } from './member-home-case';
import styles from './member-home.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';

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
  home: MemberPortalCopy['home'];
  locale: AppLocale;
  request: PendingRequest;
  caseHeading?: ReactNode;
}>;

/** Shows the existing earliest request, with its original link and deadline details. */
export function MemberTurn({ copy, home, locale, request, caseHeading }: Props) {
  const caseHref = memberCaseHref(request.claimId);
  const photo = asksForChassisPhoto(request);
  const Icon = photo ? Camera : FileText;
  const what = photo ? home.chassis_missing : previewWords(request.requestedInformation, 7);
  const hint = photo ? home.chassis_hint : previewWords(request.explanationForMember, 5);
  return (
    <section aria-label={copy.title} className={styles.panel} data-testid="member-turn">
      <div className={styles.hero} data-illustrated={photo || undefined}>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>
            <Icon aria-hidden="true" />
            {copy.title}
          </p>
          {caseHeading}
        </div>
        {photo && <ChassisPhotoArt />}
      </div>
      <div className={styles.body}>
        <h3 className={styles.what}>{what}</h3>
        <p className={styles.lead}>{hint}</p>
        {caseHref && (
          <Button asChild size="xl" className={styles.main}>
            <Link
              href={`${caseHref}#information-request-${encodeURIComponent(request.requestId)}`}
              prefetch={false}
            >
              {photo && <Camera aria-hidden="true" />}
              {photo ? home.add_photo : copy.open_request}
              {!photo && <ArrowRight aria-hidden="true" />}
            </Link>
          </Button>
        )}
        <details className={styles.requestDetails}>
          <summary>{home.more}</summary>
          {what !== request.requestedInformation && <p>{request.requestedInformation}</p>}
          {hint !== request.explanationForMember && <p>{request.explanationForMember}</p>}
          <RequestDeadlines copy={copy} locale={locale} dueAt={request.dueAt} />
        </details>
      </div>
    </section>
  );
}

function RequestDeadlines({
  copy,
  locale,
  dueAt,
}: Readonly<{ copy: MemberTurnCopy; locale: AppLocale; dueAt: string }>) {
  const officeDeadline = formatPilotDateTime(dueAt, locale, '');
  const overdue = Date.parse(dueAt) < Date.now();
  return (
    <dl className={styles.deadlines}>
      <dt>{copy.office_deadline}</dt>
      <dd>
        <time dateTime={dueAt}>{officeDeadline}</time> ({copy.office_time_zone})
        {overdue && <p className={styles.late}>{copy.late_upload}</p>}
      </dd>
      <dt>{copy.insurer_deadline}:</dt>
      <dd>{copy.insurer_unconfirmed}</dd>
    </dl>
  );
}
