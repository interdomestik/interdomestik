import { StatusPill, claimStatusTone } from '@/components/ui/status-pill';

interface StatusBadgeProps {
  label: string;
  status: string; // "submitted" | "verification" etc.
  testId?: string;
  className?: string;
}

export function StatusBadge({ label, status, testId, className }: StatusBadgeProps) {
  return (
    <StatusPill tone={claimStatusTone(status)} className={className} data-testid={testId}>
      {label}
    </StatusPill>
  );
}
