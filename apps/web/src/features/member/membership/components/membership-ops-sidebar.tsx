import type { ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ReadFailedRetry } from '@/components/shared/read-failed-retry';
import { FileText, Shield } from 'lucide-react';
import { HomeDisclosure } from '@/app/[locale]/components/home/home-disclosure';
import { CommercialDisclaimerNotice } from '@/components/commercial/commercial-disclaimer-notice';
import { ClaimScopeTree } from '@/components/commercial/claim-scope-tree';
import { buildClaimScopeTreeProps } from '@/components/commercial/claim-scope-tree-content';
import type {
  MemberMembershipOverview,
  SubscriptionRecord,
} from '@/app/[locale]/(app)/member/membership/_core';
import type { DbDocument } from '@/components/ops/adapters/membership';
import { OUTLINED_LINK } from '@/components/dashboard/member-portal-link-styles';
import { Link } from '@/i18n/routing';
import { formatPilotDate } from '@/lib/utils/date';
import { membershipStatusKey } from '@/lib/utils/membership-status';
import { LeaveCompanyProgramme } from './leave-company-programme';
import { DetailView } from './membership-detail-view';
import { MEMBERSHIP_REGION } from './membership-region-styles';
import { MembershipBenefits } from './membership-benefits';
import {
  MembershipRenewalLink,
  MembershipRenewalNotice,
  type MembershipPlanDisplay,
} from './membership-summary';

export function renderMembershipSidebar({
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
}: Readonly<{
  readFailed: boolean;
  showPlans: boolean;
  leaveReadFailed: boolean;
  selectedSubscription: SubscriptionRecord | undefined;
  offer: MembershipPlanDisplay | undefined;
  proof: MemberMembershipOverview['cardSubscription'];
  isStaleSelection: boolean;
  coverage: ReactNode;
  canCancel: boolean | undefined;
  documentsLabel: string;
  showCardLink: boolean;
  subscriptions: SubscriptionRecord[];
  empty: boolean;
  leaveEntryId: string | null;
  documents: DbDocument[] | undefined;
  setSelectedId: (id: string | null) => void;
  locale: string;
  t: ReturnType<typeof useTranslations<'membership'>>;
  tError: ReturnType<typeof useTranslations<'common.portalError'>>;
  tStatus: ReturnType<typeof useTranslations<'common.membershipStatus'>>;
}>) {
  function renderSubscription(selectedSubscription: SubscriptionRecord) {
    return (
      <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-6">
        {subscriptions.length > 1 ? (
          <section aria-labelledby="membership-list-title" className={MEMBERSHIP_REGION}>
            <h2 id="membership-list-title" className="text-lg font-semibold tracking-tight">
              {t('ops.title')}
            </h2>
            <ul className="grid gap-2" data-testid="membership-subscription-list">
              {subscriptions.map(subscription => {
                const isSelected = subscription.id === selectedSubscription.id;
                return (
                  <li key={subscription.id} className="min-w-0">
                    <button
                      type="button"
                      aria-pressed={isSelected}
                      data-testid="subscription-item"
                      onClick={() => setSelectedId(subscription.id)}
                      className={`flex min-h-11 w-full min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl border px-4 py-2.5 text-start text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 forced-colors:border-[CanvasText] forced-colors:focus-visible:outline ${
                        isSelected
                          ? 'border-primary bg-[hsl(var(--primary-soft))] font-semibold'
                          : 'border-foreground/60 hover:bg-[hsl(var(--surface-strong))]'
                      }`}
                    >
                      <span className="min-w-0 font-medium" data-testid="subscription-plan-name">
                        {subscription.plan?.name || subscription.planId}
                      </span>
                      <span className="text-foreground/70">
                        {tStatus(
                          membershipStatusKey(subscription.coverageStatus ?? subscription.status)
                        )}
                        {' · '}
                        {formatPilotDate(subscription.createdAt, locale, t('plan.na'))}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
        <DetailView
          key={selectedSubscription.id}
          subscription={selectedSubscription}
          documents={documents}
          t={t}
        />
      </div>
    );
  }

  function renderDocuments() {
    return (
      <HomeDisclosure
        label={canCancel ? `${documentsLabel} · ${t('actions.cancel')}` : documentsLabel}
        icon={FileText}
        summaryTestId="membership-documents-toggle"
      >
        <div className="grid min-w-0 grid-cols-1 gap-4 [&_a]:min-h-11 [&_a]:min-w-11 [&_a]:whitespace-normal">
          <MembershipRenewalNotice membership={selectedSubscription} />
          {showCardLink ? (
            <Link
              href="/member/membership/card"
              data-testid="membership-card-link"
              className={OUTLINED_LINK}
            >
              {t('ops.open_card')}
            </Link>
          ) : null}
          {selectedSubscription ? renderSubscription(selectedSubscription) : null}
          {!selectedSubscription && documents === undefined && (
            <ReadFailedRetry
              message={tError('description')}
              retryLabel={tError('retry')}
              testId="membership-documents-read-failed"
            />
          )}
          {empty ? (
            <section
              aria-labelledby="membership-empty-title"
              className={MEMBERSHIP_REGION}
              data-testid="membership-empty"
            >
              <h2 id="membership-empty-title" className="text-lg font-semibold tracking-tight">
                {t('ops.no_membership_title')}
              </h2>
              <p className="max-w-prose text-sm leading-6 text-foreground/70">
                {t('ops.no_membership_body')}
              </p>
            </section>
          ) : null}
          {showPlans && selectedSubscription ? <MembershipRenewalLink /> : null}
          {leaveReadFailed && (
            <ReadFailedRetry
              message={tError('description')}
              retryLabel={tError('retry')}
              testId="membership-sponsor-read-failed"
            />
          )}
          {leaveEntryId ? <LeaveCompanyProgramme entryId={leaveEntryId} t={t} /> : null}
        </div>
      </HomeDisclosure>
    );
  }

  return readFailed ? (
    <ReadFailedRetry
      message={tError('description')}
      retryLabel={tError('retry')}
      testId="membership-read-failed"
    />
  ) : (
    <>
      {!showPlans && (selectedSubscription || proof) ? <MembershipRenewalLink /> : null}
      {selectedSubscription?.grantsAccess && offer ? <MembershipBenefits /> : null}
      {isStaleSelection ? (
        <section
          aria-labelledby="membership-stale-title"
          className={MEMBERSHIP_REGION}
          data-testid="membership-selection-unavailable"
        >
          <h2 id="membership-stale-title" className="text-lg font-semibold tracking-tight">
            {t('ops.title')}
          </h2>
          <p className="max-w-prose text-sm leading-6 text-foreground/70" role="alert">
            {t('ops.selection_unavailable')}
          </p>
          <button
            type="button"
            onClick={() => setSelectedId(null)}
            className={`${OUTLINED_LINK} w-full sm:w-fit`}
          >
            {t('ops.open_current')}
          </button>
        </section>
      ) : null}
      <HomeDisclosure
        label={t('overview.scope')}
        icon={Shield}
        summaryTestId="membership-scope-toggle"
      >
        <MembershipScope coverage={coverage} />
      </HomeDisclosure>
      {!isStaleSelection ? renderDocuments() : null}
    </>
  );
}

function MembershipScope({ coverage }: Readonly<{ coverage: ReactNode }>) {
  const t = useTranslations('membership');
  return (
    <section
      aria-labelledby="membership-about-title"
      className="min-w-0 space-y-6 [&_:is(h2,h3,h4,p,span)]:normal-case"
    >
      <h2 id="membership-about-title" className="text-lg font-semibold tracking-tight">
        {t('ops.about_title')}
      </h2>
      <CommercialDisclaimerNotice
        sectionTestId="membership-commercial-disclaimers"
        eyebrow={t('disclaimers.eyebrow')}
        items={[
          {
            title: t('disclaimers.freeStart.title'),
            body: t('disclaimers.freeStart.body'),
          },
          {
            title: t('disclaimers.hotline.title'),
            body: t('disclaimers.hotline.body'),
          },
        ]}
      />
      <ClaimScopeTree
        {...buildClaimScopeTreeProps(t, 'membership-scope-tree', { excludeInjury: true })}
      />
      {coverage}
    </section>
  );
}
