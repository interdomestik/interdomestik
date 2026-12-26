'use client';

import { STAFF_OFFICE_FORM } from '@/components/office/office-form';
import { PageHead, StateBlock } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

export default function StaffClaimsLoading(): React.JSX.Element {
  const t = useTranslations();
  return (
    <div {...STAFF_OFFICE_FORM} data-testid="staff-claims-loading">
      <PageHead title={t('agent-claims.claims.claims_queue')} />
      <StateBlock kind="waiting" title={t('common.loading')} />
    </div>
  );
}
