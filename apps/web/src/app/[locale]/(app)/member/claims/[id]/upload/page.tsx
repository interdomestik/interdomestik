import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { memberCaseHref } from '@/components/dashboard/member-case-href';
import { getMemberClaimDetail } from '@/features/claims/tracking/server/getMemberClaimDetail';
import {
  MemberUploadSteps,
  type MemberUploadRequestState,
} from '@/features/member/claims/upload/member-upload-steps';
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
  requests: readonly PublicInformationRequest[] | null
): MemberUploadRequestState {
  if (!requestId) return { kind: 'none' };
  if (!requests) return { kind: 'unread', requestId };
  const request = requests.find(item => item.requestId === requestId && item.status === 'open');
  if (!request) return { kind: 'closed' };
  const { requestedInformation, explanationForMember, dueAt } = request;
  return {
    kind: 'open',
    request: { requestId, requestedInformation, explanationForMember, dueAt },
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

  const { request } = await searchParams;
  const requestId = typeof request === 'string' ? request : undefined;
  const requests = await getInformationRequests(
    withMemberActorRoleOnSession(session),
    authority,
    id
  ).catch((error: unknown) => {
    Sentry.captureException(error);
    return null;
  });

  return (
    <div data-testid="member-upload-page-ready" data-wp18-theme="member" data-density="calm">
      <MemberUploadSteps
        key={`${id}:${requestId ?? ''}`}
        caseHref={caseHref}
        caseTitle={claim.title}
        claimId={claim.id}
        request={requestState(requestId, requests)}
      />
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
