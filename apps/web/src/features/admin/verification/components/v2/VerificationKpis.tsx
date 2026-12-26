'use client';

import { KpiStrip } from '@/components/office/kpi-strip';
import { useTranslations } from 'next-intl';

interface VerificationKpisProps {
  pending: number;
  needsInfo: number;
  resubmitted: number;
  approved: number;
}

export function VerificationKpis({
  pending,
  needsInfo,
  resubmitted,
  approved,
}: Readonly<VerificationKpisProps>) {
  const t = useTranslations('admin.leads.kpis');
  return (
    <KpiStrip
      testId="verification-kpis"
      items={[
        { label: t('pending'), value: pending, lead: true },
        { label: t('needs_info'), value: needsInfo },
        { label: t('resubmitted'), value: resubmitted },
        { label: t('approved'), value: approved },
      ]}
    />
  );
}
