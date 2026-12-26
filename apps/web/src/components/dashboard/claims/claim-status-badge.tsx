import { getClaimStatusBadgeVariant } from '@/lib/claim-ui';
import { Badge, Status } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

export function ClaimStatusBadge({
  status,
  marked = false,
}: Readonly<{
  status: string | null;
  marked?: boolean;
}>) {
  const t = useTranslations('claims.status');

  if (!status) return <Badge variant="outline">{t('unknown', { defaultValue: 'Unknown' })}</Badge>;

  const variant = getClaimStatusBadgeVariant(status);

  if (marked) {
    const settled = status === 'resolved' ? 'done' : 'waiting';
    return <Status tone={variant === 'destructive' ? 'failed' : settled}>{t(status)}</Status>;
  }
  return <Badge variant={variant}>{t(status)}</Badge>;
}
