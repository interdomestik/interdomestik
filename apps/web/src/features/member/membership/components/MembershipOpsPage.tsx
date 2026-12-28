'use client';

import { useOpsSelectionParam } from '@/components/ops/useOpsSelectionParam';
import { Link } from '@/i18n/routing';
import type {
  MemberMembershipOverview,
  SubscriptionRecord,
} from '@/app/[locale]/(app)/member/membership/_core';
import { Button, PageHead } from '@interdomestik/ui';
import { ArrowRight } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { getMembershipActions, type DbDocument } from '@/components/ops/adapters/membership';
import { MembershipSummary, type MembershipPlanDisplay } from './membership-summary';
import { renderMembershipSidebar } from './membership-ops-sidebar';
import styles from './membership-page.module.css';

type MembershipOpsPageProps = Readonly<{
  subscriptions: SubscriptionRecord[];
  documents: DbDocument[] | undefined;
  leaveReadFailed?: boolean;
  /** A leavable sponsorship when no subscription record exists yet. */
  leaveEntryId?: string | null;
  /** The shared coverage matrix, rendered by the page with the other scope facts. */
  coverage?: ReactNode;
  /** True only when the card page will render for this member (decided by the page, never here). */
  showCardLink?: boolean;
  memberName?: string | null;
  cardProof?: MemberMembershipOverview['cardSubscription'];
  publicOffer?: MembershipPlanDisplay & { subscriptionId: string };
  readFailed?: boolean;
}>;

export function MembershipOpsPage({
  subscriptions,
  documents,
  leaveReadFailed = false,
  leaveEntryId = null,
  coverage = null,
  showCardLink = false,
  memberName,
  cardProof = null,
  publicOffer,
  readFailed = false,
}: MembershipOpsPageProps): React.JSX.Element {
  const locale = useLocale();
  const tStatus = useTranslations('common.membershipStatus');
  const { selectedId, setSelectedId } = useOpsSelectionParam();
  const t = useTranslations('membership');
  const tError = useTranslations('common.portalError');
  // The read returns at most one effective record today; with no selection the newest one opens.
  // A selection that names no returned record (an old link) never falls through to another record.
  // It takes precedence over the empty state too, whose leave action may belong to another programme.
  const isStaleSelection = selectedId !== null && !subscriptions.some(s => s.id === selectedId);
  const selectedSubscription = isStaleSelection
    ? undefined
    : (subscriptions.find(s => s.id === selectedId) ?? subscriptions[0]);
  const proof = isStaleSelection ? null : cardProof;
  const empty = !isStaleSelection && !selectedSubscription && !proof;
  const offer = publicOffer?.subscriptionId === selectedSubscription?.id ? publicOffer : undefined;
  const canCancel =
    selectedSubscription &&
    getMembershipActions(selectedSubscription, t).secondary.some(
      action => action.id === 'cancel' && action.visible !== false
    );
  const showPlans =
    !readFailed && !isStaleSelection && !proof && !selectedSubscription?.grantsAccess;
  const documentsLabel = t('overview.documents');

  return (
    <section aria-labelledby="member-membership-title" className={styles.page}>
      <PageHead
        back={{ href: '/member', label: t('overview.home') }}
        linkAs={Link}
        title={t('page.title')}
        titleId="member-membership-title"
      />
      <div className={styles.layout}>
        <MembershipSummary
          membership={selectedSubscription}
          proof={proof}
          memberName={memberName}
          offer={offer}
          empty={empty}
          readFailed={readFailed}
        />
        <div className={styles.sidebar}>
          {showPlans && (
            <Button asChild size="xl" className="h-auto min-h-12 gap-2 whitespace-normal">
              <Link href="/pricing" data-testid="membership-view-plans">
                {t('ops.choose_plan')}
                <ArrowRight aria-hidden="true" className="shrink-0" />
              </Link>
            </Button>
          )}
          {renderMembershipSidebar({
            readFailed,
            showPlans,
            leaveReadFailed,
            selectedSubscription,
            offer,
            proof,
            isStaleSelection,
            coverage,
            canCancel,
            documentsLabel,
            showCardLink,
            subscriptions,
            empty,
            leaveEntryId,
            documents,
            setSelectedId,
            locale,
            t,
            tError,
            tStatus,
          })}
        </div>
      </div>
    </section>
  );
}
