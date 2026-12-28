import { InformationRequestReadRecovery } from '@/features/member/claims/components/information-request-read-recovery';
import { MemberPendingDocument } from '@/features/member/claims/components/member-pending-document';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';
import { Button, Card, PageHead, Status } from '@interdomestik/ui';
import { ArrowRight, CircleCheck, Clock, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { MemberUploadLink } from './member-upload-link';
import styles from './member-upload.module.css';

/** "Received": the reference, the document and the time as the server stored them. */
export function MemberUploadReceived({
  caseHref,
  caseTitle,
  claimId,
  documentName,
  locale,
  receivedAt,
  reference,
  requestId,
  requestsUnread,
  waitingRequest,
  seen,
  closedWithFile,
}: Readonly<{
  caseHref: string;
  caseTitle: string;
  claimId: string;
  documentName: string;
  locale: string;
  receivedAt: string | null;
  reference: string | null;
  requestId?: string;
  requestsUnread?: boolean;
  waitingRequest?: PublicInformationRequest;
  seen?: boolean;
  closedWithFile?: boolean;
}>) {
  const t = useTranslations('claims.memberCase');
  return (
    <div
      className={styles.page}
      data-testid="member-upload-received"
      data-wp18-theme="member"
      data-density="calm"
    >
      <PageHead
        back={{ href: caseHref, label: t('upload.back') }}
        description={caseTitle}
        linkAs={Link}
        title={t('received.title')}
      />
      <div
        className="flex min-w-0 flex-wrap items-start gap-2 [&_[data-slot=status]]:max-w-full [&_[data-slot=status]]:whitespace-normal"
        data-testid="member-upload-confirmed-facts"
      >
        <Status tone="done">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
          {t('phase.sent')}
        </Status>
        <Status tone="done">
          <CircleCheck aria-hidden="true" className="size-4 shrink-0" />
          {t('documents.received')}
        </Status>
        {requestId && (
          <Status tone="waiting">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            {t('received.pendingReview')}
          </Status>
        )}
      </div>
      <Card>
        <dl className={styles.facts}>
          {reference ? (
            <div>
              <dt>{t('received.reference')}</dt>
              <dd className="tabular-nums" data-testid="member-upload-reference">
                {reference}
              </dd>
            </div>
          ) : null}
          <div>
            <dt>{t('upload.document')}</dt>
            <dd data-testid="member-upload-document">{documentName}</dd>
          </div>
          <div>
            <dt>{t('received.at')}</dt>
            <dd data-testid="member-upload-received-at">
              {receivedAt ? (
                <time dateTime={receivedAt}>{formatPilotDateTime(receivedAt, locale, '')}</time>
              ) : (
                t('received.noTime')
              )}
            </dd>
          </div>
        </dl>
      </Card>
      {seen && <p>{t('request.seen')}</p>}
      {closedWithFile && <p>{t('request.closedWith')}</p>}
      <Button asChild size="xl">
        <Link href={caseHref}>
          {t('received.openCase')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
      <InformationRequestReadRecovery failed={Boolean(requestsUnread)}>
        {waitingRequest && (
          <MemberPendingDocument
            claimId={claimId}
            request={waitingRequest}
            testId="member-upload-still-waiting"
          />
        )}
      </InformationRequestReadRecovery>
      {requestId ? (
        <MemberUploadLink
          className="h-auto min-h-14 min-w-0 whitespace-normal px-4 py-2 text-center"
          claimId={claimId}
          requestId={requestId}
          size="xl"
          variant="secondary"
        >
          {t('request.addAnother')}
          <Upload aria-hidden="true" className="shrink-0" />
        </MemberUploadLink>
      ) : null}
      <Link className={styles.link} href="/member/documents">
        {t('upload.toDocuments')}
      </Link>
    </div>
  );
}
