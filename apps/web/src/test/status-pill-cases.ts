import type { StatusTone } from '@/components/ui/status-pill';
import { CLAIM_STATUSES, type ClaimStatus } from '@interdomestik/database/constants';
import { expect } from 'vitest';

const appearanceByTone = {
  neutral: ['bg-muted', 'text-muted-foreground', 'circle'],
  info: ['bg-info-soft', 'text-info-soft-foreground', 'info'],
  warning: ['bg-warning-soft', 'text-warning-soft-foreground', 'clock'],
  danger: ['bg-destructive-soft', 'text-destructive-soft-foreground', 'octagon-alert'],
  success: ['bg-success-soft', 'text-success-soft-foreground', 'circle-check'],
} as const satisfies Record<StatusTone, readonly [string, string, string]>;

const toneByClaimStatus = {
  draft: 'neutral',
  submitted: 'info',
  processing: 'info',
  submitted_to_airline: 'warning',
  verification: 'info',
  evaluation: 'warning',
  negotiation: 'warning',
  court: 'danger',
  resolved: 'success',
  rejected: 'danger',
} as const satisfies Record<ClaimStatus | 'processing', StatusTone>;

export const statusTones = Object.keys(appearanceByTone) as StatusTone[];
export const currentClaimStatusCases = CLAIM_STATUSES.map(
  status => [status, toneByClaimStatus[status]] as const
);
export const claimStatusCases = [
  ...currentClaimStatusCases,
  ['processing', toneByClaimStatus.processing],
] as const;

export function expectStatusPill(pill: Element | null, tone: StatusTone) {
  const [background, foreground, icon] = appearanceByTone[tone];
  expect(pill).toHaveClass(background, foreground);
  expect(pill?.querySelectorAll('svg')).toHaveLength(1);
  expect(pill?.querySelector(`svg.lucide-${icon}`)).toHaveAttribute('aria-hidden', 'true');
}
