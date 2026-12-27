import { CasePhase } from '@/components/case-phase/CasePhase';
import { casePhaseFromStatus } from '@/components/case-phase/case-phase';
import * as Sentry from '@sentry/nextjs';
import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { notFound } from 'next/navigation';
import { getMemberClaimDetail } from '@/features/claims/tracking/server/getMemberClaimDetail';
import { serializeMemberVaultConsentDisplay } from '@/features/claims/tracking/server/member-vault-consent-serialization';
import { MemberClaimDetailOpsPage } from '@/features/member/claims/components/MemberClaimDetailOpsPage';
import { setRequestLocale } from 'next-intl/server';
import { withMemberActorRoleOnSession } from '../../actor-role-on-session';
import { getInformationRequests } from '@interdomestik/domain-claims';
import { ClaimInformationRequests } from '@/features/member/claims/components/ClaimInformationRequests';

interface PageProps {
  params: Promise<{
    locale: string;
    id: string;
  }>;
}

export default async function ClaimDetailsPage({ params }: PageProps) {
  const { id, locale } = await params;
  setRequestLocale(locale);

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session, authority } = admission.authorized;
  const memberSession = withMemberActorRoleOnSession(session);

  const claim = await getMemberClaimDetail(id);

  if (!claim) {
    return notFound();
  }
  const informationRequests = await getInformationRequests(memberSession, authority, id).catch(
    (error: unknown) => {
      Sentry.captureException(error);
      return null;
    }
  );

  // Serialize dates for Client Component
  const serializedClaim = {
    ...claim,
    createdAt: claim.createdAt.toISOString(),
    updatedAt: claim.updatedAt?.toISOString() ?? null,
    matterAllowance: claim.matterAllowance
      ? {
          ...claim.matterAllowance,
          windowStart: claim.matterAllowance.windowStart,
          windowEnd: claim.matterAllowance.windowEnd,
        }
      : null,
    recoveryDecision: claim.recoveryDecision ?? null,
    documents: claim.documents.map(
      ({ storedAt: _storedAt, sentByViewer: _sentByViewer, ...d }) => ({
        ...d,
        createdAt: d.createdAt.toISOString(),
      })
    ),
    timeline: claim.timeline.map(e => ({
      ...e,
      date: e.date.toISOString(),
    })),
    progressSummary: {
      ...claim.progressSummary,
      latestUpdateAt: claim.progressSummary.latestUpdateAt.toISOString(),
    },
    vaultConsentDisplay: serializeMemberVaultConsentDisplay(claim.vaultConsentDisplay),
  };

  return (
    <MemberClaimDetailOpsPage
      informationRequests={
        <ClaimInformationRequests audience="member" claimId={id} requests={informationRequests} />
      }
      phase={<CasePhase phase={casePhaseFromStatus(claim.status)} turn={null} size="small" />}
      requests={informationRequests}
      claim={serializedClaim}
      currentUser={{
        id: memberSession.user.id,
        name: memberSession.user.name ?? 'Member',
        image: memberSession.user.image ?? null,
        role: memberSession.user.role || 'member',
      }}
    />
  );
}
