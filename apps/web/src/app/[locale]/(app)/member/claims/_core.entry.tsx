import { CasePhase } from '@/components/case-phase/CasePhase';
import { CASE_PHASES, type CasePhaseName } from '@/components/case-phase/case-phase';
import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { ClaimsFilters } from '@/components/dashboard/claims/claims-filters';
import { MemberClaimsTable } from '@/components/dashboard/claims/member-claims-table';
import { MemberPage } from '@/components/member-page/member-page';
import { Link, redirect } from '@/i18n/routing';
import { getMemberPendingInformationRequest } from '@interdomestik/domain-claims';
import { Button, PageHead } from '@interdomestik/ui';
import * as Sentry from '@sentry/nextjs';
import { Plus } from 'lucide-react';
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

  const waitingClaimIds = getMemberPendingInformationRequest(authority).then(
    request => request?.waitingClaimIds ?? [],
    error => {
      Sentry.captureException(error);
      return null;
    }
  );
  const [t, portal, newCase] = await Promise.all([
    getTranslations({ locale, namespace: 'claims' }),
    getTranslations({ locale, namespace: 'dashboard.portal' }),
    resolveMemberNewCaseEntry(),
  ]);
  const newCaseLabel = newCase.kind === 'membership' ? t('gate.view_plans') : t('new');

  return (
    <MemberPage wide>
      <PageHead
        title={<span data-testid="page-title">{portal('regions.case.label')}</span>}
        description={t('description')}
        action={
          <Button
            asChild
            size="lg"
            className="h-auto min-h-14 max-w-full whitespace-normal px-4 py-3"
          >
            <Link href={newCase.href} data-testid="create-claim-button">
              <Plus aria-hidden="true" className="size-5 shrink-0" />
              {newCaseLabel}
            </Link>
          </Button>
        }
      />

      <div className="min-w-0 space-y-4" data-testid="member-claims-body">
        <div
          className="[&_button]:min-h-11 [&_button]:min-w-11"
          data-testid="member-claims-filters-targets"
        >
          <ClaimsFilters />
        </div>
        <MemberClaimsTable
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
          waitingClaimIds={waitingClaimIds}
          newCaseHref={newCase.href}
          newCaseLabel={newCase.kind === 'membership' ? newCaseLabel : undefined}
        />
      </div>
    </MemberPage>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
