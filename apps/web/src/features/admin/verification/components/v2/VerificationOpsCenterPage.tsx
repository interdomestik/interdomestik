import { AdminPageHeader } from '@/components/admin/admin-page-header';
import { getTranslations } from 'next-intl/server';
import { loadVerificationPageData } from '../../server/verification-page-data';
import styles from '../verification-standard.module.css';
import { VerificationOpsCenterClient } from './VerificationOpsCenterClient';

type Props = {
  locale: string;
  searchParams: Promise<{ view?: string; query?: string }>;
};

export default async function VerificationOpsCenterPage({
  searchParams,
  locale,
}: Readonly<Props>): Promise<React.JSX.Element> {
  const t = await getTranslations({ locale, namespace: 'admin.leads' });
  const { view, query, leads, viewerRole, readFailed } =
    await loadVerificationPageData(searchParams);

  return (
    <div className={styles.page} data-testid="verification-ops-page">
      <AdminPageHeader
        appearance="office"
        title={t('title')}
        subtitle={t('subtitle')}
        className="max-[899.9px]:[&>p]:hidden"
      />

      <VerificationOpsCenterClient
        initialData={leads}
        initialParams={{ view, query }}
        viewerRole={viewerRole}
        readFailed={readFailed}
      />
    </div>
  );
}
