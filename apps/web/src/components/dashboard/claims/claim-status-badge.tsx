import { getClaimStatusBadgeVariant } from '@/lib/claim-ui';
import { Badge, Status } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

export function ClaimStatusBadge({
  status,
  standard = false,
}: {
  status: string | null;
  standard?: boolean;
}) {
  const t = useTranslations('claims.status');

  const label = status ? t(status) : t('unknown', { defaultValue: 'Unknown' });
  const variant = getClaimStatusBadgeVariant(status);
  if (standard) {
    const tone =
      status === 'resolved'
        ? 'done'
        : status === 'rejected'
          ? 'failed'
          : status === 'draft' || variant === 'outline'
            ? 'attention'
            : 'waiting';
    return <Status tone={tone}>{label}</Status>;
  }
  return <Badge variant={variant}>{label}</Badge>;
}
