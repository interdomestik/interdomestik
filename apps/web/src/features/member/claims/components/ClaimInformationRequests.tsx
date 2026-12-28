'use client';

import {
  EvidenceAcknowledgementButton,
  RequestFulfilmentButton,
} from '@/features/member/claims/components/information-request-staff-actions';
import { MemberInformationRequestCard } from '@/features/member/claims/components/member-information-request-card';
import { InformationRequestReadRecovery } from '@/features/member/claims/components/information-request-read-recovery';
import type { PublicInformationRequest } from '@interdomestik/domain-claims';
import { Button, Card, CardContent, CardHeader, CardTitle } from '@interdomestik/ui';
import { useLocale, useTranslations } from 'next-intl';
import Link from 'next/link';
import { useEffect, useRef, useState } from 'react';
import { formatPilotDateTime, resolveDateLocale } from '@/lib/utils/date';
import { getRequestNextAction } from './information-request-next-action';
import { useInformationRequestArrival } from './information-request-arrival';
import { MemberClaimSection } from './member-claim-section';
import { CircleCheck } from 'lucide-react';
import { InformationRequestEvidenceReceipt } from './information-request-evidence-receipt';
import styles from './information-request-documents.module.css';

function markRequestFulfilled(
  requests: PublicInformationRequest[] | null,
  requestId: string,
  documentId: string,
  fulfilledAt: string
): PublicInformationRequest[] | null {
  return (
    requests?.map(request =>
      request.requestId === requestId
        ? { ...request, status: 'fulfilled', fulfilledAt, fulfilledDocumentId: documentId }
        : request
    ) ?? null
  );
}

export function ClaimInformationRequests({
  audience,
  canAcknowledge = false,
  claimId,
  requests,
  showConfirmation = false,
}: {
  readonly audience: 'member' | 'staff';
  readonly canAcknowledge?: boolean;
  readonly claimId: string;
  readonly requests: PublicInformationRequest[] | null;
  readonly showConfirmation?: boolean;
}) {
  const t = useTranslations('claims.informationRequests');
  const tCase = useTranslations('claims.memberCase.case');
  const locale = useLocale();
  const [displayRequests, setDisplayRequests] = useState(requests);
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [recentFulfilledId, setRecentFulfilledId] = useState<string | null>(null);
  const fulfilledStatusRef = useRef<HTMLElement | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const memberList = audience === 'member' && Boolean(displayRequests?.length);
  useInformationRequestArrival(listRef, memberList);
  useEffect(() => setDisplayRequests(requests), [requests]);
  useEffect(() => {
    if (recentFulfilledId) fulfilledStatusRef.current?.focus();
  }, [recentFulfilledId]);
  // The staff view keeps its existing UTC display.
  const deadlineFormatter = new Intl.DateTimeFormat(resolveDateLocale(locale), {
    timeZone: 'UTC',
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  // One persistent region across failure, retry and success keeps keyboard focus recoverable.
  if (displayRequests === null) return <InformationRequestReadRecovery failed />;
  if (!displayRequests.length) {
    if (showConfirmation) {
      return (
        <InformationRequestReadRecovery failed={false} quiet>
          <p data-testid="information-request-empty">{t('empty')}</p>
        </InformationRequestReadRecovery>
      );
    }
    return (
      <InformationRequestReadRecovery failed={false}>
        <Card>
          <CardContent className="pt-6">
            <p className="text-sm text-muted-foreground" data-testid="information-request-empty">
              {t('empty')}
            </p>
          </CardContent>
        </Card>
      </InformationRequestReadRecovery>
    );
  }
  const list = (
    <div ref={listRef} data-testid="claim-information-requests" className="space-y-4">
      {announcement ? (
        <output className="block text-sm" aria-live="polite" aria-atomic="true">
          {announcement}
        </output>
      ) : null}
      {displayRequests.map(request => {
        if (audience === 'member') {
          return (
            <MemberInformationRequestCard
              key={request.requestId}
              claimId={claimId}
              request={request}
            />
          );
        }
        const next = getRequestNextAction(request);
        const dueAtLabel = `${deadlineFormatter.format(new Date(request.dueAt))} UTC`;
        return (
          <Card
            key={request.requestId}
            className={styles.card}
            data-testid="claim-information-request"
          >
            <CardHeader>
              <CardTitle>{t('title')}</CardTitle>
            </CardHeader>
            <CardContent className="min-w-0 space-y-3 break-words [overflow-wrap:anywhere]">
              <p className={styles.request}>{request.requestedInformation}</p>
              <p className="whitespace-pre-wrap">{request.explanationForMember}</p>
              <dl className={styles.facts}>
                <div>
                  <dt className="text-muted-foreground">{t('reference')}</dt>
                  <dd>{request.requestId}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('dueAt')}</dt>
                  <dd>
                    <time dateTime={request.dueAt}>{dueAtLabel}</time>
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('owner')}</dt>
                  <dd>{t('ownerLabel')}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('statusLabel')}</dt>
                  <dd
                    data-testid="information-request-status"
                    tabIndex={request.requestId === recentFulfilledId ? -1 : undefined}
                    ref={request.requestId === recentFulfilledId ? fulfilledStatusRef : undefined}
                  >
                    {t(`status.${request.status}`)}
                  </dd>
                </div>
                {request.fulfilledAt && request.fulfilledDocumentId ? (
                  <div>
                    <dt className="text-muted-foreground">{t('fulfilledUsing')}</dt>
                    <dd>
                      {request.evidence.find(
                        item => item.documentId === request.fulfilledDocumentId
                      )?.documentName ?? request.fulfilledDocumentId}
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt className="text-muted-foreground">{t('nextActorLabel')}</dt>
                  <dd data-testid="information-request-next-actor">
                    {t(`nextActor.${next.actor}`)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">{t('nextActionLabel')}</dt>
                  <dd data-testid="information-request-next-action">
                    {t(`nextAction.${next.action}`)}
                  </dd>
                </div>
              </dl>
              <p className="text-sm text-muted-foreground">{t('incomplete')}</p>
              {request.status === 'open' ? (
                <p className={styles.progress} data-testid="information-request-progress">
                  {t(`progress.${request.progress}`)}
                </p>
              ) : null}
              {request.evidence.length ? (
                <ul className={styles.receipts} aria-label={t('evidenceList')}>
                  {request.evidence.map(evidence => (
                    <li key={evidence.documentId} className={styles.receipt}>
                      <InformationRequestEvidenceReceipt
                        evidence={evidence}
                        submittedAtLabel={formatPilotDateTime(evidence.submittedAt, locale, '')}
                      />
                      <div className="flex max-w-full flex-wrap items-center gap-2">
                        <Button asChild size="sm" variant="outline">
                          <Link href={`/api/documents/${evidence.documentId}/download`}>
                            {t('download')}
                          </Link>
                        </Button>
                        {canAcknowledge && request.status === 'open' && !evidence.acknowledgedAt ? (
                          <EvidenceAcknowledgementButton
                            claimId={claimId}
                            documentId={evidence.documentId}
                            requestId={request.requestId}
                          />
                        ) : null}
                        {canAcknowledge && request.status === 'open' && evidence.acknowledgedAt ? (
                          <RequestFulfilmentButton
                            claimId={claimId}
                            documentId={evidence.documentId}
                            documentName={evidence.documentName}
                            requestId={request.requestId}
                            onFulfilled={fulfilledAt => {
                              setDisplayRequests(current =>
                                markRequestFulfilled(
                                  current,
                                  request.requestId,
                                  evidence.documentId,
                                  fulfilledAt
                                )
                              );
                              setRecentFulfilledId(request.requestId);
                              setAnnouncement(t('fulfilmentSuccess'));
                            }}
                          />
                        ) : null}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
  return (
    <InformationRequestReadRecovery failed={false}>
      {memberList && showConfirmation ? (
        <MemberClaimSection label={tCase('whatConfirmed')} icon={CircleCheck}>
          {list}
        </MemberClaimSection>
      ) : (
        list
      )}
    </InformationRequestReadRecovery>
  );
}
