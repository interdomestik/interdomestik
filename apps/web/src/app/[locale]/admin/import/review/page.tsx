import { hasMemberImportEntry } from '@/components/membership/member-import-entry.server';
import { MemberImportHead } from '@/components/membership/member-import-head';
import { MemberImportLink } from '@/components/membership/member-import-link';
import { MemberImportSession } from '@/components/membership/member-import-session';
import { MemberImportReview } from '@/features/admin/member-import/components/MemberImportReview';
import { accountTabViewer } from '@/lib/account-tab-viewer.server';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { ROLES } from '@interdomestik/shared-auth';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

/**
 * `/admin/import/review`: delegated decisions on submitted member lists for primary `tenant_admin`
 * only, in the synthetic local E2E runtime only. Every other role and runtime gets a 404. The page
 * decides no delegation: each action checks it, and lists outside it are never mentioned.
 */
export default async function AdminMemberImportReviewRoute({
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
  if (!user || !(await hasMemberImportEntry(user, ROLES.tenant_admin))) notFound();
  const expected = accountTabViewer(user);
  const t = await getTranslations({ locale, namespace: 'sponsors.memberImportReview' });

  return (
    <div
      className="mx-auto w-full max-w-[81rem]"
      data-testid="member-import-review-page"
      data-wp18-theme="review"
      data-density="work"
    >
      {/* A changed account starts with empty component memory. An unconfirmed request of the
          tab shows only to the session that sent it. */}
      <MemberImportSession>
        <MemberImportReview
          expected={expected}
          key={expected}
          head={
            <MemberImportHead
              back={{ href: '/admin/overview', label: t('backToPortal') }}
              title={t('title')}
              quiet={t('synthetic')}
            />
          }
          foot={<MemberImportLink href="/admin/import">{t('formatCheck')}</MemberImportLink>}
        />
      </MemberImportSession>
    </div>
  );
}
