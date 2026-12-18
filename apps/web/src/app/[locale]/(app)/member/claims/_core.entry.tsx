import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { ClaimsFilters } from '@/components/dashboard/claims/claims-filters';
import { MemberClaimsTable } from '@/components/dashboard/claims/member-claims-table';
import { Link, redirect } from '@/i18n/routing';
import { Button } from '@interdomestik/ui';
import { Plus } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { withMemberActorRoleOnSession } from '../actor-role-on-session';
import { resolveMemberNewCaseEntry } from './new-case-entry.server';

const STATUS_CHIP_PHONE_TARGETS =
  '[&_button]:min-h-11 [&_button]:min-w-11 [&_button]:justify-center sm:[&_button]:min-h-0 sm:[&_button]:min-w-0';

export default async function ClaimsPage({ params }: { params: Promise<{ locale: string }> }) {
  const { locale } = await params;
  setRequestLocale(locale);

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session } = admission.authorized;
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

  const [t, portal, newCase] = await Promise.all([
    getTranslations({ locale, namespace: 'claims' }),
    getTranslations({ locale, namespace: 'dashboard.portal' }),
    resolveMemberNewCaseEntry(),
  ]);
  const newCaseLabel = newCase.kind === 'membership' ? t('gate.view_plans') : t('new');

  return (
    <div className="min-w-0 space-y-4 [overflow-wrap:anywhere] sm:space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 md:px-0">
        <div className="min-w-0">
          <h2
            className="text-2xl font-bold leading-[1.35] tracking-tight sm:text-3xl"
            data-testid="page-title"
          >
            {portal('regions.case.label')}
          </h2>
          <p className="text-muted-foreground mt-1">{t('description')}</p>
        </div>
        <Button
          asChild
          className="h-auto min-h-14 w-full max-w-full scroll-my-32 whitespace-normal rounded-xl py-3 text-center text-base sm:w-auto focus-visible:ring-inset focus-visible:ring-primary-foreground focus-visible:ring-offset-0 [@media(any-pointer:coarse)]:min-h-14"
        >
          <Link href={newCase.href} data-testid="create-claim-button">
            <Plus className="mr-2 h-4 w-4 shrink-0" />
            {newCaseLabel}
          </Link>
        </Button>
      </div>

      {/* Filters, phone cards and the result count share the title's 16px phone gutter. */}
      <div className="space-y-4 px-4 sm:space-y-6 md:px-0" data-testid="member-claims-body">
        {/* Status chips get a 44px phone target; desktop keeps the compact chip. */}
        <div className={STATUS_CHIP_PHONE_TARGETS} data-testid="member-claims-filters-targets">
          <ClaimsFilters />
        </div>

        <MemberClaimsTable
          newCaseHref={newCase.href}
          newCaseLabel={newCase.kind === 'membership' ? newCaseLabel : undefined}
        />
      </div>
    </div>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
