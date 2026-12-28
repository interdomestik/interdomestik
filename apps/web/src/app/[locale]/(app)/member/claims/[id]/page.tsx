import { CasePhase } from '@/components/case-phase/CasePhase';
import {
  casePhaseFromStatus,
  occurredCasePhases,
  type CasePhaseTurn,
} from '@/components/case-phase/case-phase';
import {
  memberCaseTurnStatus,
  resolveMemberCaseTurn,
} from '@/features/member/claims/components/member-case-turn';
import * as Sentry from '@sentry/nextjs';
import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { notFound } from 'next/navigation';
import { getMemberClaimDetail } from '@/features/claims/tracking/server/getMemberClaimDetail';
import { serializeMemberVaultConsentDisplay } from '@/features/claims/tracking/server/member-vault-consent-serialization';
import { MemberClaimDetailOpsPage } from '@/features/member/claims/components/MemberClaimDetailOpsPage';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { withMemberActorRoleOnSession } from '../../actor-role-on-session';
import { getInformationRequests } from '@interdomestik/domain-claims';
import { ClaimInformationRequests } from '@/features/member/claims/components/ClaimInformationRequests';
import { memberCaseHeroState } from '@/features/member/claims/components/member-case-hero-state';
import { getClaimActions } from '@/components/ops/adapters/claims';
import { MemberInformationRequestUpload } from '@/features/member/claims/components/member-information-request-card';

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
    createdAt: claim.createdAt?.toISOString() ?? null,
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

  const turn = resolveMemberCaseTurn(informationRequests);
  const officeRequests =
    turn.kind === 'office'
      ? informationRequests?.filter(request => request.status === 'open')
      : undefined;
  const turnStatus = memberCaseTurnStatus(turn, claim.caseCompanionNextStep);
  const t = await getTranslations('claims');
  const canUpload = getClaimActions(serializedClaim, t).secondary.some(
    action => action.id === 'upload' && action.visible !== false
  );
  const heroState = memberCaseHeroState(serializedClaim, turn);
  const heroRequestId =
    canUpload && turn.kind === 'member' && (heroState === 'you' || heroState === 'returned')
      ? turn.request.requestId
      : undefined;
  const phase = casePhaseFromStatus(claim.status);
  let phaseTurn: CasePhaseTurn = null;
  if (turnStatus.label === 'you') phaseTurn = 'you';
  else if (turnStatus.label === 'office' && claim.caseCompanionNextStep.renderMode !== 'erased')
    phaseTurn = 'office';

  return (
    <MemberClaimDetailOpsPage
      phase={
        <CasePhase
          phase={phase}
          size="memberDetail"
          turn={phaseTurn}
          occurred={occurredCasePhases(claim.timeline)}
        />
      }
      hasPhaseLabel={phase !== null}
      informationRequests={
        <ClaimInformationRequests
          audience="member"
          claimId={id}
          requests={informationRequests}
          uploadInEvidence={turn.kind === 'office'}
          heroRequestId={heroRequestId}
        />
      }
      informationRequestUploads={officeRequests?.map(request => (
        <div key={request.requestId}>
          <p>{request.requestedInformation}</p>
          <MemberInformationRequestUpload claimId={id} request={request} />
        </div>
      ))}
      canUpload={canUpload}
      seenRequestDocumentName={
        informationRequests
          ?.flatMap(request => request.evidence)
          .find(evidence => evidence.acknowledgedAt)?.documentName
      }
      turn={turn}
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
