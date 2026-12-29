import { MemberAcceptanceStep } from '@/components/privacy/member-acceptance-step';
import { requireMemberAcceptancePage } from '@/lib/privacy/require-member-acceptance';
import { MemberClaimsTable } from '@/components/dashboard/claims/member-claims-table';
import { MemberPage } from '@/components/member-page/member-page';
import { Link, redirect } from '@/i18n/routing';
import { parseClaimsListAddress } from '@/lib/api/claims-list-address';
import { getClaimsListV2 } from '@/server/domains/claims';
import { MemberCaseSnapshotChanged } from '@/server/domains/claims/member-list-query';
import * as Sentry from '@sentry/nextjs';
import { PageHead } from '@interdomestik/ui';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { resolveMemberActorRoleOnSession } from '../actor-role-on-session';
import { resolveMemberNewCaseEntry } from './new-case-entry.server';

type ClaimsPageProps = Readonly<{
  params: Promise<{ locale: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}>;

function showsMemberList(role: string | null | undefined, locale: string) {
  // The claims reader refuses agent authority, even on a member surface.
  if (role === 'agent') return false;
  const portalRole = resolveMemberActorRoleOnSession(role);
  if (portalRole === 'member') return true;
  if (portalRole === 'staff') redirect({ href: '/staff/claims', locale });
  if (portalRole === 'admin') redirect({ href: '/admin', locale });
  console.warn(`[ClaimsPage] Access denied for role: ${portalRole}`);
  return false;
}

export default async function ClaimsPage({ params, searchParams }: ClaimsPageProps) {
  const { locale } = await params;
  setRequestLocale(locale);

  const admission = await requireMemberAcceptancePage();
  if (!admission.ok) return <MemberAcceptanceStep locale={locale} refusal={admission} />;
  const { session, authority } = admission.authorized;
  if (!showsMemberList(session.user.role, locale)) return null;

  const query = await searchParams;
  const address = parseClaimsListAddress({
    get(key) {
      const value = query[key];
      return (Array.isArray(value) ? value[0] : value) ?? null;
    },
  });
  const { page, search, statusFilter, memberBucket, memberExactStatus } = address;
  let answer: Awaited<ReturnType<typeof getClaimsListV2>> | null = null;
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      answer = await getClaimsListV2(
        { session, authority },
        {
          page,
          perPage: 10,
          search,
          statusFilter,
          memberView: true,
          memberBucket,
          ...(memberExactStatus && { memberExactStatus }),
        }
      );
      break;
    } catch (error) {
      if (error instanceof MemberCaseSnapshotChanged && attempt < 2) continue;
      Sentry.captureException(error);
      break;
    }
  }

  const [t, home, newCase] = await Promise.all([
    getTranslations({ locale, namespace: 'claims' }),
    getTranslations({ locale, namespace: 'dashboard.portal.home' }),
    resolveMemberNewCaseEntry(),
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
          answer={answer}
          search={address.search}
          status={address.status}
          newCaseHref={newCase.href}
          newCaseLabel={newCase.kind === 'membership' ? newCaseLabel : undefined}
          newCaseAction={newCaseLabel}
        />
      </div>
    </MemberPage>
  );
}

export { generateMetadata, generateViewport } from '@/app/_segment-exports';
