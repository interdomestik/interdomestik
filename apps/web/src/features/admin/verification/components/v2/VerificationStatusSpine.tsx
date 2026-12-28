import { Status, type StatusTone } from '@interdomestik/ui';
import { useTranslations } from 'next-intl';

const STATUS = {
  resubmitted: 'turn',
  needs_info: 'attention',
  pending: 'waiting',
  succeeded: 'done',
  rejected: 'failed',
} as const satisfies Record<string, StatusTone>;

function statusLabel(status: string, isResubmission?: boolean): keyof typeof STATUS {
  if (status === 'pending' && isResubmission) return 'resubmitted';
  if (status === 'succeeded' || status === 'rejected' || status === 'needs_info') return status;
  return 'pending';
}

export function VerificationStatusSpine({
  status,
  isResubmission,
  testId = 'verification-status',
}: Readonly<{ status: string; isResubmission?: boolean; testId?: string | null }>) {
  const t = useTranslations('admin.leads.status');
  const label = statusLabel(status, isResubmission);

  return (
    <Status tone={STATUS[label]} data-testid={testId ?? undefined} data-status={label}>
      {t(label)}
    </Status>
  );
}
