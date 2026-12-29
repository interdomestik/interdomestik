import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { memberCaseHref } from '@/components/dashboard/member-case-href';
import { getMemberClaimDetail } from '@/features/claims/tracking/server/getMemberClaimDetail';
import { resolveMemberCaseTurn } from '@/features/member/claims/components/member-case-turn';
import {
  MemberUploadSteps,
  type MemberUploadRequestState,
} from '@/features/member/claims/upload/member-upload-steps';
import { redirect } from '@/i18n/routing';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import {
  getInformationRequests,
  type PublicInformationRequest,
} from '@interdomestik/domain-claims';
import * as Sentry from '@sentry/nextjs';
import { setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { withMemberActorRoleOnSession } from '../../../actor-role-on-session';

type Props = Readonly<{
  params: Promise<{ locale: string; id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function requestState(
  requestId: string | undefined,
  requests: readonly PublicInformationRequest[] | null,
  request: PublicInformationRequest | undefined
): MemberUploadRequestState {
  // A failed read is never "no deadline", whether or not the link names a request.
  if (!requests) return { kind: 'unread', requestId };
  const turn = resolveMemberCaseTurn(requests);
  const dueAt = turn.kind === 'member' ? turn.request.dueAt : undefined;
  if (!requestId) return { kind: 'none', dueAt };
  if (request?.status !== 'open') return { kind: 'closed', dueAt };
  const { requestedInformation, explanationForMember } = request;
  return {
    kind: 'open',
    request: { requestId, requestedInformation, explanationForMember, dueAt: request.dueAt },
  };
}

export default async function MemberUploadPage({ params, searchParams }: Props) {
  const { id, locale } = await params;
  setRequestLocale(locale);
  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session, authority } = admission.authorized;

  // The case is read under the member's own authority: a foreign case is not found.
  const claim = await getMemberClaimDetail(id);
  const caseHref = memberCaseHref(id);
  if (!claim || !caseHref) return notFound();

  const { request, step } = await searchParams;
  const requestId = typeof request === 'string' ? request : undefined;
  const requests = await getInformationRequests(
    withMemberActorRoleOnSession(session),
    authority,
    id
  ).catch((error: unknown) => {
    Sentry.captureException(error);
    return null;
  });

  const linkedRequest = requests?.find(item => item.requestId === requestId);
  if (
    step === 'next' &&
    requests !== null &&
    (linkedRequest?.status !== 'open' || linkedRequest.progress !== 'awaiting_evidence')
  ) {
    return redirect({ href: caseHref, locale });
  }

  return (
    <div data-testid="member-upload-page-ready" data-wp18-theme="member" data-density="calm">
      <MemberUploadSteps
        key={`${id}:${requestId ?? ''}`}
        caseHref={caseHref}
        caseTitle={claim.title}
        claimId={claim.id}
        request={requestState(requestId, requests, linkedRequest)}
      />
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
