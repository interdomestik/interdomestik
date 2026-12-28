import { hasMemberImportEntry } from '@/components/membership/member-import-entry.server';
import { MemberImportHead } from '@/components/membership/member-import-head';
import { MemberImportSession } from '@/components/membership/member-import-session';
import { StaffMemberImport } from '@/features/staff/member-import/components/StaffMemberImport';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { ROLES } from '@interdomestik/shared-auth';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

/**
 * `/staff/import`: assigned preview, self-verification and submission for primary `staff` only, in
 * the synthetic local E2E runtime only. Every other role and every other runtime gets a 404.
 */
export default async function StaffMemberImportRoute({
  params,
}: Readonly<{ params: Promise<{ locale: string }> }>): Promise<React.JSX.Element> {
  const { locale } = await params;
  setRequestLocale(locale);
  // The session is read first, so the route is rendered per request and never prerendered as a 404.
  let authorized: Awaited<ReturnType<typeof authorizeSessionTenant>>;
  try {
    // Read from the headers: the shared per-request read turns a failed read into no session, and an
    // outage would then look like a page that does not exist.
    authorized = await authorizeSessionTenant(await headers());
  } catch (error) {
    if (error instanceof Error && error.name === 'MissingTenantError') notFound();
    throw error;
  }
  const user = authorized?.session.user;
  if (!user || !(await hasMemberImportEntry(user, ROLES.staff))) notFound();
  const expected = accountTabViewer(user);
  const t = await getTranslations({ locale, namespace: 'sponsors.memberImportStaff' });

  return (
    <div data-testid="staff-page-ready" data-wp18-theme="staff" data-density="work">
      <div className="mx-auto w-full max-w-[81rem]" data-testid="staff-member-import-page">
        <MemberImportHead
          back={{ href: '/staff/claims', label: t('backToPortal') }}
          title={t('title')}
          quiet={t('synthetic')}
        />
        {/* A changed account starts with empty component memory. An unconfirmed request of the
            tab shows only to the session that sent it. */}
        <MemberImportSession>
          <StaffMemberImport expected={expected} key={expected} />
        </MemberImportSession>
      </div>
    </div>
  );
}
