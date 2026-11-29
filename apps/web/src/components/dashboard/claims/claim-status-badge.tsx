import { StatusPill, claimStatusTone } from '@/components/ui/status-pill';
import { useTranslations } from 'next-intl';

export function ClaimStatusBadge({ status }: { status: string | null }) {
  const t = useTranslations('claims.status');
  const tStatus = useTranslations('common.membershipStatus');

  return (
    <StatusPill tone={claimStatusTone(status)}>
      {status ? t(status) : tStatus('unknown')}
    </StatusPill>
  );
}
