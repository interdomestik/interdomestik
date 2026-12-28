import { CasePhase } from '@/components/case-phase/CasePhase';
import { CASE_PHASES, type CasePhaseName } from '@/components/case-phase/case-phase';
import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { MemberClaimsTable } from '@/components/dashboard/claims/member-claims-table';
import { MemberPendingDocument } from '@/features/member/claims/components/member-pending-document';
import { InformationRequestReadRecovery } from '@/features/member/claims/components/information-request-read-recovery';
import { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import * as Sentry from '@sentry/nextjs';
import { MemberPage } from '@/components/member-page/member-page';
import { Link, redirect } from '@/i18n/routing';
import { memberListViewer } from '@/server/domains/claims/member-list-viewer';
import { PageHead } from '@interdomestik/ui';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { withMemberActorRoleOnSession } from '../actor-role-on-session';
import { resolveMemberNewCaseEntry } from './new-case-entry.server';

export default async function ClaimsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session, authority } = admission.authorized;
  const memberSession = withMemberActorRoleOnSession(session);

  // The member surface maps agent/user sessions to the exercised member role.
  const isMember = memberSession.user.role === 'member';

  if (!isMember) {
    if (memberSession.user.role === 'staff') {
      redirect({ href: '/staff/claims', locale });
    } else if (memberSession.user.role === 'admin') {
      redirect({ href: '/admin', locale });
    }
    // Fallback for unknown roles
    console.warn(`[ClaimsPage] Access denied for role: ${memberSession.user.role}`);
    return null;
  }

  const [t, home, newCase, pending] = await Promise.all([
    getTranslations({ locale, namespace: 'claims' }),
    getTranslations({ locale, namespace: 'dashboard.portal.home' }),
    resolveMemberNewCaseEntry(),
    getMemberPendingInformationRequest(authority).catch((error: unknown) => {
      Sentry.captureException(error);
      return undefined;
    }),
  ]);
  const newCaseLabel =
    newCase.kind === 'membership' ? t('gate.view_plans') : t('memberList.newCase');

  return (
    <MemberPage wide className="mx-auto max-w-[800px] gap-3" data-testid="member-cases-page">
      <PageHead
        title={<span data-testid="page-title">{home('my_cases')}</span>}
        back={{ href: '/member', label: t('memberList.back') }}
        linkAs={Link}
      />
      <div className="min-w-0" data-testid="member-claims-body">
        <MemberClaimsTable
          viewer={memberListViewer(session.user)}
          phases={Object.fromEntries(
            (Object.keys(CASE_PHASES) as CasePhaseName[]).map(phase => [
              phase,
              {
                neutral: <CasePhase phase={phase} size="small" turn={null} />,
                you: <CasePhase phase={phase} size="small" turn="you" />,
                office: <CasePhase phase={phase} size="small" turn="office" />,
              },
            ])
          )}
          nextRequest={
            <InformationRequestReadRecovery failed={pending === undefined}>
              {pending && (
                <MemberPendingDocument
                  claimId={pending.claimId}
                  request={pending}
                  testId="member-cases-next-request"
                />
              )}
            </InformationRequestReadRecovery>
          }
          newCaseHref={newCase.href}
          newCaseLabel={newCase.kind === 'membership' ? newCaseLabel : undefined}
          newCaseAction={newCaseLabel}
        />
      </div>
    </MemberPage>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
