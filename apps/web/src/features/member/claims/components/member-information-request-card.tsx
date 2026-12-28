'use client';

import { MemberUploadLink } from '@/features/member/claims/upload/member-upload-link';
import { formatPilotDateTime } from '@/lib/utils/date';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Card, Status, type StatusTone } from '@interdomestik/ui';
import { FileText, Upload } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { MemberEvidenceDownloadButton } from './member-evidence-download-button';
import styles from './member-information-request-card.module.css';

function requestStatus(
  request: PublicInformationRequest
): Readonly<{ label: 'turn.you' | 'turn.office' | 'request.closed'; tone: StatusTone }> {
  if (request.status === 'fulfilled') return { label: 'request.closed', tone: 'done' };
  return request.progress === 'awaiting_evidence'
    ? { label: 'turn.you', tone: 'turn' }
    : { label: 'turn.office', tone: 'waiting' };
}

export function MemberInformationRequestUpload({
  claimId,
  request,
}: Readonly<{ claimId: string; request: PublicInformationRequest }>) {
  const t = useTranslations('claims.memberCase');
  if (request.status !== 'open') return null;
  const waiting = request.progress === 'awaiting_evidence';
  return (
    <MemberUploadLink
      className="h-auto min-h-11 max-w-full justify-self-start gap-2 whitespace-normal py-2 text-center"
      claimId={claimId}
      requestId={request.requestId}
      variant={waiting ? 'default' : 'secondary'}
    >
      {t(waiting ? 'case.addDocument' : 'request.addAnother')}
      <Upload aria-hidden="true" className="shrink-0" />
    </MemberUploadLink>
  );
}

/** One request of the office in the member's words: what, why, until when, and what was sent. */
export function MemberInformationRequestCard({
  claimId,
  request,
  uploadInEvidence = false,
}: Readonly<{
  claimId: string;
  request: PublicInformationRequest;
  uploadInEvidence?: boolean;
}>) {
  const t = useTranslations('claims.memberCase');
  const tRequest = useTranslations('claims.informationRequests');
  const locale = useLocale();
  const status = requestStatus(request);
  return (
    <Card
      id={`information-request-${request.requestId}`}
      tabIndex={-1}
      className={styles.card}
      data-testid="claim-information-request"
    >
      <div>
        <p className="type-label">{t('request.from')}</p>
        <div className={styles.head}>
          <h3>{request.requestedInformation}</h3>
          <Status tone={status.tone} data-testid="information-request-status">
            {t(status.label)}
          </Status>
        </div>
        <p className={styles.why}>{request.explanationForMember}</p>
      </div>
      {request.status === 'open' ? (
        <p>
          <span className="type-small">{t('request.until')}: </span>
          <strong>
            <time dateTime={request.dueAt}>{formatPilotDateTime(request.dueAt, locale, '')}</time>
          </strong>{' '}
          <span className="type-small">({tRequest('memberTimeZone')})</span>
        </p>
      ) : null}
      {request.evidence.length > 0 ? (
        <ul className={styles.sent} aria-label={t('request.sent')}>
          {request.evidence.map(evidence => (
            <li key={evidence.documentId}>
              <span data-slot="tile" aria-hidden="true">
                <FileText />
              </span>
              <div className={styles.sentText}>
                <p className="font-semibold">{evidence.documentName}</p>
                <p className="type-small">
                  {t('received.at')}{' '}
                  <time dateTime={evidence.submittedAt}>
                    {formatPilotDateTime(evidence.submittedAt, locale, '')}
                  </time>
                </p>
                {evidence.acknowledgedAt ? <p className="type-small">{t('request.seen')}</p> : null}
                {request.status === 'open' && (
                  <p className="type-small">{t('received.pendingReview')}</p>
                )}
                {request.status === 'fulfilled' &&
                evidence.documentId === request.fulfilledDocumentId ? (
                  <p className="type-small">{t('request.closedWith')}</p>
                ) : null}
              </div>
              <MemberEvidenceDownloadButton
                documentId={evidence.documentId}
                documentName={evidence.documentName}
              />
            </li>
          ))}
        </ul>
      ) : null}
      {!uploadInEvidence ? (
        <MemberInformationRequestUpload claimId={claimId} request={request} />
      ) : null}
    </Card>
  );
}
