import { MemberImportHead } from '@/components/membership/member-import-head';
import { canPreviewMemberImport } from '@/features/admin/access/admin-capabilities';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import { getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { MemberImportPreview } from './MemberImportPreview';

/**
 * `/admin/import`: a read-only format check of a member list for admin and tenant_admin; every
 * other role gets a 404. The file is held in memory. Nothing is stored and nothing is imported.
 */
export async function MemberImportPage({
  locale,
}: Readonly<{ locale: string }>): Promise<React.JSX.Element> {
  // The same tenant authority the action requires: no session or no tenant is a 404.
  let authorized: Awaited<ReturnType<typeof authorizeSessionTenant>>;
  try {
    authorized = await authorizeSessionTenant();
  } catch (error) {
    if (error instanceof Error && error.name === 'MissingTenantError') notFound();
    throw error;
  }
  if (!authorized || !canPreviewMemberImport(authorized.session.user.role)) notFound();
  const t = await getTranslations({ locale, namespace: 'sponsors.memberImportTemplate.page' });

  const review = await getTranslations({ locale, namespace: 'sponsors.memberImportReview' });

  return (
    <div
      className="mx-auto w-full max-w-[81rem]"
      data-testid="member-import-page"
      data-wp18-theme="admin"
      data-density="work"
    >
      <MemberImportHead
        back={{ href: '/admin/overview', label: review('backToPortal') }}
        title={t('title')}
        description={t('guard')}
      />
      <MemberImportPreview />
    </div>
  );
}
