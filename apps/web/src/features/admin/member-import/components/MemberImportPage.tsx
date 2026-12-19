import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { canPreviewMemberImport } from '@/features/admin/access/admin-capabilities';
import { auth } from '@/lib/auth';
import { getTranslations } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound } from 'next/navigation';

import { MemberImportPreview } from './MemberImportPreview';

/**
 * `/admin/import`: a read-only format check of a member list for admin and tenant_admin; every
 * other role gets a 404. The file is held in memory. Nothing is stored and nothing is imported.
 */
export async function MemberImportPage({
  locale,
}: Readonly<{ locale: string }>): Promise<React.JSX.Element> {
  const session = await auth.api.getSession({ headers: await headers() });
  if (!session || !canPreviewMemberImport(session.user.role)) notFound();
  const t = await getTranslations({ locale, namespace: 'sponsors.memberImportTemplate.page' });

  return (
    <div className="space-y-6" data-testid="member-import-page">
      <AdminPageHeader title={t('title')} subtitle={t('guard')} />
      <MemberImportPreview />
    </div>
  );
}
