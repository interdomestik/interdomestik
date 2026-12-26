import { getClaimStatusBadgeVariant } from '@/lib/claim-ui';
import { Badge } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

export function ClaimStatusBadge({
  status,
  plain = false,
}: Readonly<{
  status: string | null;
  /** The word alone, for a list whose one pill says whose turn it is. */
  plain?: boolean;
}>) {
  const t = useTranslations('claims.status');

  if (!status) return <Badge variant="outline">{t('unknown', { defaultValue: 'Unknown' })}</Badge>;
  if (plain) return <span>{t(status)}</span>;

  return <Badge variant={getClaimStatusBadgeVariant(status)}>{t(status)}</Badge>;
}
