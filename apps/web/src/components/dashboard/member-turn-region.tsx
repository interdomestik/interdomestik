import type { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { Button } from '@interdomestik/ui';
import { ArrowRight, Camera, ChevronRight, FileText } from 'lucide-react';
import type { ReactNode } from 'react';

import type { AppLocale } from '@/i18n/locales';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';

import { memberCaseHref } from './member-case-href';
import { ChassisPhotoArt, DocumentRequestArt } from './member-home-art';
import { asksForChassisPhoto, officeDeadlinePassed, previewWords } from './member-home-case';
import hero from './member-home-hero.module.css';
import styles from './member-home.module.css';
import type { MemberPortalCopy } from './member-portal-runtime';
import requestStyles from './member-turn-region.module.css';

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
  overdue?: boolean;
  caseHeading?: ReactNode;
}>;

/** Shows the existing earliest request, with its original link and deadline details. */
export function MemberTurn({
  copy,
  home,
  locale,
  request,
  overdue = officeDeadlinePassed(request.dueAt),
  caseHeading,
}: Props) {
  const caseHref = memberCaseHref(request.claimId);
  const photo = asksForChassisPhoto(request);
  const Icon = photo ? Camera : FileText;
  const previewLimit = () => {
    if (overdue) {
      return 3;
    }
    return 7;
  };
  const what = photo
    ? home.chassis_missing
    : previewWords(request.requestedInformation, previewLimit());
  const hint = photo ? home.chassis_hint : previewWords(request.explanationForMember, 5);
  const officeTime = (
    <>
      <time dateTime={request.dueAt}>{formatPilotDateTime(request.dueAt, locale, '')}</time> (
      {copy.office_time_zone})
    </>
  );
  return (
    <section aria-label={copy.title} className={styles.panel} data-testid="member-turn">
      <div className={hero.hero} data-illustrated>
        <div className={hero.heroText}>
          <p className={hero.eyebrow}>
            <Icon aria-hidden="true" />
            {copy.title}
          </p>
          {caseHeading}
        </div>
        {photo ? <ChassisPhotoArt /> : <DocumentRequestArt />}
      </div>
      <div className={styles.body}>
        <h3 className={styles.what}>{what}</h3>
        {!overdue && <p className={styles.lead}>{hint}</p>}
        {overdue && (
          <dl className={requestStyles.late}>
            <dt className="sr-only">{copy.office_deadline}</dt>
            <dd>{officeTime}</dd>
            <dd>{copy.late_upload}</dd>
          </dl>
        )}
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
        <details className={requestStyles.more}>
          <summary>
            <span>{home.more}</span>
            <ChevronRight aria-hidden="true" />
          </summary>
          {overdue && photo && <p>{home.chassis_hint}</p>}
          {what !== request.requestedInformation && <p>{request.requestedInformation}</p>}
          {(overdue || hint !== request.explanationForMember) && (
            <p>{request.explanationForMember}</p>
          )}
          <dl className={requestStyles.deadlines}>
            {!overdue && (
              <>
                <dt>{copy.office_deadline}</dt>
                <dd>{officeTime}</dd>
              </>
            )}
            <dt>{copy.insurer_deadline}:</dt>
            <dd>{copy.insurer_unconfirmed}</dd>
          </dl>
        </details>
      </div>
    </section>
  );
}
