import { InformationRequestReadRecovery } from '@/features/member/claims/components/information-request-read-recovery';
import { MemberPendingDocumentRow } from '@/features/member/claims/components/member-pending-document';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Link } from '@/i18n/routing';
import { formatPilotDateTime } from '@/lib/utils/date';
import { Button, Card, PageHead, Status } from '@interdomestik/ui';
import { ArrowRight, Upload } from 'lucide-react';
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
      <ol className={styles.receiptStates} data-testid="member-upload-confirmed-facts">
        <li>
          <Status tone="done">{t('phase.sent')}</Status>
        </li>
        <li>
          <Status tone="done">{t('documents.received')}</Status>
        </li>
        {requestId && !seen && (
          <li>
            <Status tone="waiting">{t('received.pendingReview')}</Status>
          </li>
        )}
        {seen && (
          <li>
            <Status tone="done">{t('request.seen')}</Status>
          </li>
        )}
        {closedWithFile && (
          <li>
            <Status tone="done">{t('request.closedWith')}</Status>
          </li>
        )}
      </ol>
      <Button asChild size="xl">
        <Link href={caseHref} className="gap-2">
          {t('received.openCase')}
          <ArrowRight aria-hidden="true" />
        </Link>
      </Button>
      <Card>
        <dl className={`${styles.facts} ${styles.receiptFacts}`}>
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
      <InformationRequestReadRecovery failed={Boolean(requestsUnread)}>
        {waitingRequest && (
          <MemberPendingDocumentRow
            claimId={claimId}
            request={waitingRequest}
            testId="member-upload-still-waiting"
            nextStep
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
