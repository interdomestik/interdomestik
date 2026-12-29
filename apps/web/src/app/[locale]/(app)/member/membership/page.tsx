import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { CoverageMatrix } from '@/components/commercial/coverage-matrix';
import { buildCoverageMatrixProps } from '@/components/commercial/coverage-matrix-content';
import { getPublicPlanDisplay } from '@/components/pricing/pricing-table/plan-model';
import { MembershipOpsPage } from '@/features/member/membership/components/MembershipOpsPage';
import * as Sentry from '@sentry/nextjs';
import { ensureTenantId } from '@interdomestik/shared-auth';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { unstable_rethrow } from 'next/navigation';
import {
  getMemberDocumentsCore,
  getMemberLeavableSponsorEntryCore,
  getMemberMembershipOverviewCore,
} from './_core';

function reportReadFailure(error: unknown) {
  unstable_rethrow(error);
  Sentry.captureException(error);
  return undefined;
}

async function loadMembership(identity: { userId: string; tenantId: string }) {
  const overview = await getMemberMembershipOverviewCore(identity).catch(reportReadFailure);
  if (!overview) return { ok: false } as const;
  const [documents, leaveEntryId] = await Promise.all([
    getMemberDocumentsCore(identity).catch(reportReadFailure),
    overview.subscriptions.length === 0
      ? getMemberLeavableSponsorEntryCore(identity).catch(reportReadFailure)
      : null,
  ]);
  return { ok: true, ...overview, documents, leaveEntryId } as const;
}

export default async function MembershipPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);
  const coverageMatrix = await getTranslations({ locale, namespace: 'coverageMatrix' });
  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session } = admission.authorized;

  const tenantId = ensureTenantId(session);
  const result = await loadMembership({ userId: session.user.id, tenantId });
  const offer = result.ok ? result.publicOffer : undefined;
  const publicOffer = offer
    ? {
        subscriptionId: offer.subscriptionId,
        ...getPublicPlanDisplay(
          offer.planId,
          await getTranslations({ locale, namespace: 'pricing' }),
          locale
        ),
      }
    : undefined;

  return (
    <div
      data-testid="membership-page-ready"
      data-wp18-theme="member"
      data-density="calm"
      className="mx-auto w-full min-w-0 max-w-[50rem] px-[var(--gutter,1.25rem)] pb-8 pt-5 min-[900px]:px-0 min-[900px]:pt-7"
    >
      <MembershipOpsPage
        {...(result.ok
          ? {
              subscriptions: result.subscriptions,
              documents: result.documents,
              leaveReadFailed: result.leaveEntryId === undefined,
              leaveEntryId: result.leaveEntryId ?? null,
              cardProof: result.cardSubscription,
              showCardLink: result.cardSubscription !== null,
              publicOffer,
              coverage: (
                <CoverageMatrix
                  {...buildCoverageMatrixProps(coverageMatrix, 'membership-coverage-matrix', {
                    excludeInjury: true,
                  })}
                />
              ),
            }
          : { subscriptions: [], documents: [], readFailed: true })}
        memberName={session.user.name}
      />
    </div>
  );
}
