'use client';

import { StatusPill, claimStatusTone } from '@/components/ui/status-pill';
import type { ClaimStatus } from '@interdomestik/database/constants';
import { useTranslations } from 'next-intl';

interface ClaimStatusBadgeProps {
  status: ClaimStatus;
  className?: string;
}

export function ClaimStatusBadge({ status, className }: ClaimStatusBadgeProps) {
  const t = useTranslations('claims-tracking.status');

  return (
    <StatusPill
      tone={claimStatusTone(status)}
      className={className}
      data-testid="claim-status-badge"
    >
      {t(`${status}`)}
    </StatusPill>
  );
}
