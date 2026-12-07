import { BranchHealthView } from '@/features/admin/branches/components/branch-health-view';
import { getBranchesWithKpis } from '@/features/admin/branches/server/getBranchesWithKpis';
import { auth } from '@/lib/auth';
import { ROLES } from '@interdomestik/shared-auth';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound, redirect } from 'next/navigation';
import { headers } from 'next/headers';
import { CreateBranchDialog } from '@/app/[locale]/admin/branches/components/create-branch-dialog';
import styles from './admin-branches-workspace.module.css';

export async function AdminBranchesV2Page({
  locale,
}: {
  locale: string;
}): Promise<React.JSX.Element> {
  setRequestLocale(locale);

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect(`/${locale}/login`);
  }

  // Only Admin/SuperAdmin/TenantAdmin/Staff should access this list page
  const userRole = session.user.role;
  if (
    userRole !== ROLES.super_admin &&
    userRole !== ROLES.admin &&
    userRole !== ROLES.tenant_admin &&
    userRole !== ROLES.staff
  ) {
    // Branch manager should be redirected to their specific dashboard if they try to access list
    if (userRole === ROLES.branch_manager && session.user.branchId) {
      redirect(`/${locale}/admin/branches/${session.user.branchId}`);
    }
    notFound();
  }

  const t = await getTranslations({ locale, namespace: 'admin.branches' });
  const result = await getBranchesWithKpis();

  return (
    <div className={styles.workspace} data-testid="branches-screen">
      <header className={styles.heading}>
        <div>
          <h1 className={styles.title}>{t('title')}</h1>
          <p className={styles.description}>{t('description')}</p>
        </div>
        <CreateBranchDialog />
      </header>

      {result.success ? (
        <BranchHealthView initialBranches={result.data ?? []} />
      ) : (
        <p className={styles.error} role="alert">
          {t('loadError')}
        </p>
      )}
    </div>
  );
}
