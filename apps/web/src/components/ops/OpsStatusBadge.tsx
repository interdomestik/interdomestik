'use client';

import { StatusPill, type StatusTone } from '@/components/ui/status-pill';

interface OpsStatusBadgeProps {
  label: string;
  variant?: StatusTone;
  className?: string;
}

export function OpsStatusBadge({ label, variant = 'neutral', className }: OpsStatusBadgeProps) {
  return (
    <StatusPill tone={variant} className={className} data-testid="ops-status-badge">
      {label}
    </StatusPill>
  );
}

export function toOpsBadgeVariant(
  status: string | null | undefined
): OpsStatusBadgeProps['variant'] {
  if (!status) return 'neutral';
  const s = status.toLowerCase();
  if (['approved', 'succeeded', 'paid', 'active'].includes(s)) return 'success';
  if (['rejected', 'failed', 'cancelled', 'banned'].includes(s)) return 'danger';
  if (['pending', 'submitted', 'reviewing'].includes(s)) return 'warning';
  if (['needs_info', 'info'].includes(s)) return 'info';
  return 'neutral';
}
