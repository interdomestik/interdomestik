import { BranchDashboardV2 } from '@/features/admin/branches/dashboard-v2/components/BranchDashboardV2';
import { BranchHome } from '@/features/admin/branches/dashboard-v2/components/BranchHome';
import { getBranchDashboardV2Data } from '@/features/admin/branches/dashboard-v2/server/getBranchDashboardV2Data';
import { Link } from '@/i18n/routing';
import { auth } from '@/lib/auth';
import { ROLES } from '@interdomestik/shared-auth';
import { Button } from '@interdomestik/ui/components/button';
import { ArrowLeft } from 'lucide-react';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { headers } from 'next/headers';
import { notFound, redirect } from 'next/navigation';

export async function BranchDashboardV2Page({
  branchId,
  locale,
}: {
  branchId: string;
  locale: string;
}): Promise<React.JSX.Element> {
  setRequestLocale(locale);

  const session = await auth.api.getSession({
    headers: await headers(),
  });

  if (!session?.user) {
    redirect(`/${locale}/login`);
  }

  const userRole = session.user.role;

  // RBAC Pre-checks
  if (userRole === 'user' || userRole === ROLES.agent) {
    notFound();
  }

  if (userRole === ROLES.branch_manager) {
    const assignedBranchId = session.user.branchId?.trim();
    if (!assignedBranchId) {
      notFound();
    }
    if (assignedBranchId !== branchId) {
      redirect(`/${locale}/admin/branches/${encodeURIComponent(assignedBranchId)}`);
    }
  }

  // Fetch V2 Data
  const data = await getBranchDashboardV2Data(branchId);

  if (!data) {
    notFound();
  }

  const t = await getTranslations({ locale, namespace: 'admin.branches' });

  const back = (
    <div className="flex items-center gap-4" data-testid="branches-back-link">
      <Button asChild variant="ghost" size="sm">
        <Link href="/admin/branches" locale={locale}>
          <ArrowLeft className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
          {t('back_to_branches')}
        </Link>
      </Button>
    </div>
  );

  if (userRole === ROLES.branch_manager) return <BranchHome data={data} back={back} />;

  return (
    <div className="space-y-6">
      {back}
      <BranchDashboardV2 data={data} />
    </div>
  );
}
