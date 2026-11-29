import { StatusPill, type StatusTone } from '@/components/ui/status-pill';
import { useTranslations } from 'next-intl';

interface StatusBadgeProps {
  status: string;
}

const LEAD_STATUS: Readonly<Record<string, { tone: StatusTone; labelKey: string }>> = {
  new: { tone: 'info', labelKey: 'leads_pro.statuses.new' },
  contacted: { tone: 'info', labelKey: 'leads_pro.statuses.contacted' },
  payment_pending: { tone: 'warning', labelKey: 'leads_pro.statuses.payment_pending' },
  paid: { tone: 'success', labelKey: 'commissions.status.paid' },
  converted: { tone: 'success', labelKey: 'leads_pro.statuses.converted' },
  lost: { tone: 'neutral', labelKey: 'leads_pro.statuses.lost' },
  disqualified: { tone: 'neutral', labelKey: 'leads_pro.statuses.lost' },
  expired: { tone: 'neutral', labelKey: 'leads_pro.statuses.expired' },
};

export function StatusBadge({ status }: StatusBadgeProps) {
  const t = useTranslations('agent');
  if (!Object.hasOwn(LEAD_STATUS, status)) {
    return <StatusPill tone="neutral">{status}</StatusPill>;
  }
  const { tone, labelKey } = LEAD_STATUS[status];
  return <StatusPill tone={tone}>{t(labelKey)}</StatusPill>;
}
