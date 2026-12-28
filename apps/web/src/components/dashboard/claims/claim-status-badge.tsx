import { getClaimStatusBadgeVariant } from '@/lib/claim-ui';
import { Badge, Status } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

function standardTone(status: string | null, variant: string) {
  if (status === 'resolved') return 'done';
  if (status === 'rejected') return 'failed';
  if (status === 'draft' || variant === 'outline') return 'attention';
  return 'waiting';
}

export function ClaimStatusBadge({
  status,
  standard = false,
  plain = false,
}: Readonly<{
  status: string | null;
  standard?: boolean;
  /** The word alone, for a list whose one pill says whose turn it is. */
  plain?: boolean;
}>) {
  const t = useTranslations('claims.status');

  const label = status ? t(status) : t('unknown', { defaultValue: 'Unknown' });
  const variant = getClaimStatusBadgeVariant(status);
  if (standard) return <Status tone={standardTone(status, variant)}>{label}</Status>;
  if (plain && status) return <span>{label}</span>;
  return <Badge variant={variant}>{label}</Badge>;
}
