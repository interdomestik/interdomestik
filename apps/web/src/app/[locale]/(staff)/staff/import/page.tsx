import { isSyntheticImportRuntime } from '@/actions/member-import/synthetic-context.server';
import { StaffMemberImport } from '@/features/staff/member-import/components/StaffMemberImport';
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
  if (user?.role !== ROLES.staff || !isSyntheticImportRuntime()) notFound();
  const t = await getTranslations({ locale, namespace: 'sponsors.memberImportStaff' });

  return (
    <div className="space-y-6" data-testid="staff-member-import-page">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold">{t('title')}</h1>
        <p className="text-sm text-muted-foreground">{t('intro')}</p>
        <p className="text-sm font-medium">{t('synthetic')}</p>
      </header>
      {/* A changed user or role starts with empty component memory. */}
      <StaffMemberImport key={`${user.id}:${user.role}`} />
    </div>
  );
}
