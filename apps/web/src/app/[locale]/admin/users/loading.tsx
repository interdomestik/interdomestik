'use client';

import { OFFICE_FORM } from '@/components/office/office-form';
import { PageHead, StateBlock } from '@/components/office/office-parts';
import { useTranslations } from 'next-intl';

export default function Loading(): React.JSX.Element {
  const t = useTranslations();

  return (
    <div {...OFFICE_FORM} className="min-w-0">
      <PageHead title={t('nav.office.people')} />
      <StateBlock kind="waiting" title={t('common.loading')} />
    </div>
  );
}
