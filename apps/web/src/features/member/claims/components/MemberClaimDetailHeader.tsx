'use client';

import type { OpsActionConfig } from '@/components/ops/adapters/claims';
import { Link } from '@/i18n/routing';
import { MemberUploadLink } from '@/features/member/claims/upload/member-upload-link';
import { Button, Card, Row, RowList } from '@interdomestik/ui';
import { ArrowLeft, FileText, History, MessageCircle, TrendingUp, Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';
import styles from './member-claim-detail.module.css';
import { MemberClaimSection, revealClaimSection } from './member-claim-section';
import { DETAIL_BUTTON } from './member-claim-detail-styles';

export const MEMBER_CLAIM_DETAIL_SECTION_IDS = Object.freeze({
  progress: 'member-claim-detail-progress',
  evidence: 'member-claim-detail-evidence',
  history: 'member-claim-detail-history',
  messaging: 'member-claim-detail-messaging',
} as const);

type BoundOpsActionConfig = OpsActionConfig & { onClick: () => void };

interface MemberClaimDetailHeaderProps {
  claimId: string;
  /** The case number the office uses; a case without one shows none. */
  reference: string | null;
  title: string;
  phase: ReactNode;
  /** The handoff to the airline is more specific than the generic first phase. */
  airlineStatus?: string;
  /** What happens and until when. */
  nextStep: ReactNode;
  /** The open request of the office that a document answers. */
  requestId?: string;
  uploadAction?: OpsActionConfig;
  secondaryActions: BoundOpsActionConfig[];
}

export function MemberClaimDetailHeader({
  claimId,
  reference,
  title,
  phase,
  airlineStatus,
  nextStep,
  requestId,
  uploadAction,
  secondaryActions,
}: Readonly<MemberClaimDetailHeaderProps>) {
  const t = useTranslations('claims.detail.continuity');
  const tCase = useTranslations('claims.memberCase.case');
  // Section links follow the task-first page reading order.
  const sectionLinks = [
    { id: MEMBER_CLAIM_DETAIL_SECTION_IDS.progress, label: t('progress'), icon: <TrendingUp /> },
    {
      id: MEMBER_CLAIM_DETAIL_SECTION_IDS.messaging,
      label: t('messages'),
      icon: <MessageCircle />,
    },
    { id: MEMBER_CLAIM_DETAIL_SECTION_IDS.evidence, label: t('evidence'), icon: <FileText /> },
    { id: MEMBER_CLAIM_DETAIL_SECTION_IDS.history, label: t('history'), icon: <History /> },
  ];

  return (
    <div className={styles.head} data-testid="member-claim-head">
      <header className="min-w-0">
        <p className={styles.back}>
          <Link href="/member/claims" data-slot="page-head-back">
            <ArrowLeft aria-hidden="true" data-testid="member-claim-back-icon" />
            {t('backToCases')}
          </Link>
          <Link href="/member" data-slot="page-head-back">
            {t('backToWorkspace')}
          </Link>
        </p>
        <h1>{title}</h1>
        {reference && (
          <dl className={styles.facts}>
            <div>
              <dt>{t('referenceLabel')}</dt>
              <dd className="tabular-nums" data-testid="member-claim-reference">
                {reference}
              </dd>
            </div>
          </dl>
        )}
      </header>

      {phase}
      {airlineStatus && <p className="text-sm">{airlineStatus}</p>}
      {nextStep}

      <div className={styles.actions}>
        {uploadAction && uploadAction.visible !== false ? (
          <MemberUploadLink
            className={DETAIL_BUTTON}
            claimId={claimId}
            requestId={requestId}
            size="xl"
            testId="member-claim-upload"
            variant={requestId ? 'default' : 'secondary'}
          >
            {tCase('addDocument')}
            <Upload aria-hidden="true" data-testid="member-claim-upload-icon" />
          </MemberUploadLink>
        ) : null}
        {secondaryActions
          .filter(action => action.visible !== false)
          .map(action => (
            <Button
              key={action.id}
              className={DETAIL_BUTTON}
              data-testid={action.testId}
              disabled={action.disabled}
              onClick={action.onClick}
              size="xl"
              title={action.disabledReason}
              variant={action.variant ?? 'outline'}
            >
              {action.icon}
              {action.label}
            </Button>
          ))}
      </div>

      <MemberClaimSection label={t('sectionNavigation')}>
        <nav aria-label={t('sectionNavigation')}>
          <Card>
            <RowList>
              {sectionLinks.map(section => (
                <Row
                  key={section.id}
                  href={`#${section.id}`}
                  linkAs={SectionJumpLink}
                  icon={section.icon}
                  title={section.label}
                />
              ))}
            </RowList>
          </Card>
        </nav>
      </MemberClaimSection>
    </div>
  );
}

function SectionJumpLink({ href, children, ...props }: React.ComponentPropsWithoutRef<'a'>) {
  return (
    <a
      {...props}
      href={href}
      onClick={event => {
        const page = event.currentTarget.closest('[data-testid="member-claim-detail-page"]');
        const target = href && page?.querySelector<HTMLElement>(href);
        if (target) revealClaimSection(target);
      }}
    >
      {children}
    </a>
  );
}
