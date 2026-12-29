import type { ProvenNotAccepted } from '@interdomestik/database/constants';
import { sql } from 'drizzle-orm';

export const deliveryRanks = {
  claim: 1,
  outcome: 2,
  sponsor: 3,
  individual: 4,
  company: 5,
} as const;
type Rank = (typeof deliveryRanks)[keyof typeof deliveryRanks];

export type DeliveryView = 'failed' | 'unconfirmed';
export type DeliveryCursor = { createdAt: string; rank: Rank; id: string; status: DeliveryView };
export type DeliveryPage = { status: DeliveryView; limit: number; cursor?: DeliveryCursor };

export const accessTenant = sql<string>`(select current_setting('app.current_access_tenant_id', true))::text`;

export function safeFailureCause(code: ProvenNotAccepted) {
  switch (code) {
    case 'smtp_pre_acceptance':
    case 'resend_rejected':
    case 'push_rejected':
    case 'subscription_gone':
      return 'provider_refused';
    case 'recipient_missing':
    case 'recipient_changed':
    case 'recipient_unverified':
    case 'email_suppressed':
      return 'recipient_ineligible';
    case 'recipient_locale_unavailable':
      return 'locale_unavailable';
    case 'missing_vapid':
    case 'email_unconfigured':
    case 'transport_unavailable':
    case 'smtp_unreachable':
    case 'resend_pre_acceptance':
      return 'transport_unavailable';
    case 'render_failed':
    case 'facts_unavailable':
      return 'preparation_failed';
    case 'lease_expired':
    case 'transport_deadline_elapsed':
      return 'schedule_expired';
  }
  const unhandled: never = code;
  return unhandled;
}
