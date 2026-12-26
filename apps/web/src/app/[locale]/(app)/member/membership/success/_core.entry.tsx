import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { FunnelActivationTracker } from '@/components/analytics/funnel-trackers';
import { MemberPage } from '@/components/member-page/member-page';
import { MockActivationTrigger } from '@/components/billing/mock-activation-trigger';
import { isUiV2Enabled } from '@/lib/flags';
import { isBillingTestActivationEnabled } from '@/lib/runtime-environment';
import { getSupportContacts } from '@/lib/support-contacts';
import { getActiveSubscription } from '@interdomestik/domain-membership-billing/subscription';
import { PageHead, Status } from '@interdomestik/ui';
import { getTranslations } from 'next-intl/server';

import { SuccessAccountPanel } from './success-account-panel';
import { SuccessEntityDisclosure } from './success-entity-disclosure';
import { SuccessSecondaryContent } from './success-secondary-content';
import { SuccessStatusActions } from './success-status-actions';

interface SuccessPageProps {
  params: Promise<{ locale: string }>;
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

function firstQueryValue(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function MembershipSuccessPage({ params, searchParams }: SuccessPageProps) {
  const { locale } = await params;
  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session } = admission.authorized;

  const query = searchParams ? await searchParams : {};
  const testParam = firstQueryValue(query.test);
  const planId = firstQueryValue(query.planId);
  const priceId = firstQueryValue(query.priceId);
  const checkParam = firstQueryValue(query.check);
  const tenantId = session.user.tenantId ?? null;
  const classificationPending =
    (session.user as { tenantClassificationPending?: boolean | null })
      .tenantClassificationPending === true;
  const authority = tenantId ? admission.authorized.authority : null;
  const activeSubscription = authority
    ? await getActiveSubscription(session.user.id, authority)
    : null;
  const membershipActive = Boolean(activeSubscription);
  const cardNeedsAttention = activeSubscription?.status === 'past_due';
  const t = await getTranslations({ locale, namespace: 'membership.success' });
  const support = getSupportContacts({
    tenantId: classificationPending ? null : tenantId,
    locale,
  });
  const canMockActivate = testParam === 'true' && isBillingTestActivationEnabled();
  const activeTopNote = classificationPending ? t('classification_note') : t('active_note');

  return (
    <MemberPage data-testid="success-page-ready">
      {canMockActivate && planId && priceId ? (
        <MockActivationTrigger planId={planId} priceId={priceId} />
      ) : null}
      <FunnelActivationTracker
        enabled={membershipActive}
        tenantId={tenantId}
        locale={locale}
        uiV2Enabled={isUiV2Enabled()}
        planId={planId ?? null}
      />

      <PageHead
        title={membershipActive ? t('title') : t('registered_title')}
        status={
          membershipActive ? (
            <Status tone={cardNeedsAttention ? 'attention' : 'done'}>{t('status_active')}</Status>
          ) : undefined
        }
        description={membershipActive ? t('subtitle') : undefined}
      />

      {membershipActive ? (
        <div>
          <p>{activeTopNote}</p>
          <p className="type-small">{t('onboarding_note')}</p>
        </div>
      ) : null}

      {membershipActive ? (
        <SuccessEntityDisclosure
          activeSubscription={activeSubscription}
          tenantId={tenantId}
          locale={locale}
        />
      ) : null}

      <SuccessAccountPanel
        membershipActive={membershipActive}
        cardNeedsAttention={cardNeedsAttention}
        memberName={session.user.name}
        memberId={session.user.id}
        memberNumber={(session.user as { memberNumber?: string | null }).memberNumber}
        copy={{
          registeredStatus: t('registered_status'),
          registeredBody: t('registered_body'),
          cardLabel: t('card_label'),
          cardIdPrefix: t('card_id_prefix'),
          wallet: t('cta_wallet'),
          install: t('cta_install'),
        }}
      />

      <SuccessStatusActions
        locale={locale}
        membershipActive={membershipActive}
        checkRequested={checkParam === '1'}
        copy={{
          activeAccount: t('cta_open_dashboard'),
          activeClaim: t('cta_start_claim'),
          activeHelper: t('cta_helper'),
          recheck: t('registered_primary_cta'),
          account: t('registered_secondary_cta'),
          helper: t('registered_helper'),
          pending: t('registered_recheck_pending'),
          active: t('registered_recheck_active'),
        }}
      />

      <SuccessSecondaryContent
        membershipActive={membershipActive}
        support={support}
        copy={{
          hotlineLabel: t('hotline_label'),
          hotlineHint: t('hotline_hint'),
          disclaimerTitle: t('hotline_disclaimer.title'),
          disclaimerBody: t('hotline_disclaimer.body'),
          benefitsTitle: t('benefits_title'),
          benefits: membershipActive ? [1, 2, 3, 4].map(i => t(`benefits_${i}` as never)) : [],
        }}
      />
    </MemberPage>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
