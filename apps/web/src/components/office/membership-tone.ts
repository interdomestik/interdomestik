import type { StatusTone } from '@interdomestik/ui';

const TONES: Record<string, StatusTone> = {
  active: 'done',
  active_in_grace: 'attention',
  scheduled_cancel: 'attention',
  past_due: 'attention',
  grace_expired: 'failed',
  canceled: 'failed',
};

export function membershipTone(status: string): StatusTone {
  return TONES[status] ?? 'waiting';
}
