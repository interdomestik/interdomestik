'use client';

import { membershipStatusKey } from '@/lib/utils/membership-status';

import { HomeDisclosure } from '@/app/[locale]/components/home/home-disclosure';
import { CommercialDisclaimerNotice } from '@/components/commercial/commercial-disclaimer-notice';
import { ClaimScopeTree } from '@/components/commercial/claim-scope-tree';
import { buildClaimScopeTreeProps } from '@/components/commercial/claim-scope-tree-content';
import { useOpsSelectionParam } from '@/components/ops/useOpsSelectionParam';
import { Link } from '@/i18n/routing';
import type { MemberMembershipOverview } from '@/app/[locale]/(app)/member/membership/_core';
import { Button, PageHead } from '@interdomestik/ui';
import { FileText, Shield } from 'lucide-react';
import { formatPilotDate } from '@/lib/utils/date';
import { useLocale, useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

import { getMembershipActions, type DbDocument } from '@/components/ops/adapters/membership';
import type { SubscriptionRecord } from '@/app/[locale]/(app)/member/membership/_core';
import { LeaveCompanyProgramme } from './leave-company-programme';
import { DetailView } from './membership-detail-view';
import { OUTLINED_LINK, PRIMARY_LINK } from '@/components/dashboard/member-portal-link-styles';
import { MEMBERSHIP_REGION } from './membership-region-styles';
import { MembershipBenefits } from './membership-benefits';
import {
  MembershipRenewalLink,
  MembershipRenewalNotice,
  MembershipSummary,
  type MembershipPlanDisplay,
} from './membership-summary';
import styles from './membership-page.module.css';

type MembershipOpsPageProps = Readonly<{
  subscriptions: SubscriptionRecord[];
  documents: DbDocument[];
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
          {readFailed ? (
            <div className={MEMBERSHIP_REGION} data-testid="membership-read-failed">
              <p role="alert">{tError('description')}</p>
              <Button onClick={() => window.location.reload()}>{tError('retry')}</Button>
            </div>
          ) : (
            <>
              {selectedSubscription?.grantsAccess && offer ? <MembershipBenefits /> : null}
              {selectedSubscription || proof ? <MembershipRenewalLink /> : null}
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
              {!isStaleSelection ? (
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
                    {selectedSubscription ? (
                      <div className="grid min-w-0 grid-cols-1 gap-4 sm:gap-6">
                        {subscriptions.length > 1 ? (
                          <section
                            aria-labelledby="membership-list-title"
                            className={MEMBERSHIP_REGION}
                          >
                            <h2
                              id="membership-list-title"
                              className="text-lg font-semibold tracking-tight"
                            >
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
                                      <span
                                        className="min-w-0 font-medium"
                                        data-testid="subscription-plan-name"
                                      >
                                        {subscription.plan?.name || subscription.planId}
                                      </span>
                                      <span className="text-foreground/70">
                                        {tStatus(
                                          membershipStatusKey(
                                            subscription.coverageStatus ?? subscription.status
                                          )
                                        )}
                                        {' · '}
                                        {formatPilotDate(
                                          subscription.createdAt,
                                          locale,
                                          t('plan.na')
                                        )}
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
                    ) : null}
                    {empty ? (
                      <section
                        aria-labelledby="membership-empty-title"
                        className={MEMBERSHIP_REGION}
                        data-testid="membership-empty"
                      >
                        <h2
                          id="membership-empty-title"
                          className="text-lg font-semibold tracking-tight"
                        >
                          {t('ops.no_membership_title')}
                        </h2>
                        <p className="max-w-prose text-sm leading-6 text-foreground/70">
                          {t('ops.no_membership_body')}
                        </p>
                        <Link
                          href="/pricing"
                          className={`${PRIMARY_LINK} w-full max-sm:min-h-14 sm:w-fit`}
                        >
                          <span className="min-w-0">{t('ops.choose_plan')}</span>
                          <span aria-hidden="true" className="shrink-0 text-lg leading-none">
                            →
                          </span>
                        </Link>
                      </section>
                    ) : null}
                    {leaveEntryId ? <LeaveCompanyProgramme entryId={leaveEntryId} t={t} /> : null}
                  </div>
                </HomeDisclosure>
              ) : null}
            </>
          )}
        </div>
      </div>
    </section>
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
