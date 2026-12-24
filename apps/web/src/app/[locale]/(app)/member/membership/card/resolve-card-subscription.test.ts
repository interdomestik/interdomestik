import { describe, expect, it } from 'vitest';

import { resolveCardSubscription } from './membership-card-subscription';

const now = new Date('2026-06-20T12:00:00.000Z');
const future = new Date('2026-07-20T12:00:00.000Z');
const past = new Date('2026-06-10T12:00:00.000Z');

const direct = (subscription: Record<string, unknown>) =>
  ({
    source: 'subscription',
    subscription: {
      provider: 'paddle',
      planId: 'standard-year',
      currentPeriodStart: past,
      ...subscription,
    },
  }) as const;

const sponsored = {
  source: 'sponsor',
  entryId: 'entry-1',
  termId: 'term-1',
  sponsorId: 'sponsor-1',
  planId: 'family',
  planKey: 'family-year',
  legalEntityId: 'legal-company',
  windowStart: past,
  windowEnd: future,
  coverageEnd: future,
  lifecycle: { status: 'active', cancelAtPeriodEnd: false, gracePeriodEndsAt: null },
} as const;

describe('resolveCardSubscription (shared by the card page and the membership card link)', () => {
  it('projects an active direct subscription', () => {
    expect(
      resolveCardSubscription(direct({ status: 'active', currentPeriodEnd: future }), now)
    ).toMatchObject({ kind: 'membership_proof', status: 'active', planId: 'standard-year' });
  });

  it('projects a past-due subscription still inside its grace period', () => {
    expect(
      resolveCardSubscription(
        direct({ status: 'past_due', currentPeriodEnd: past, gracePeriodEndsAt: future }),
        now
      )
    ).toMatchObject({ status: 'past_due', gracePeriodEndsAt: future });
  });

  it('gives no card while trialing, because the card page would redirect back', () => {
    expect(
      resolveCardSubscription(direct({ status: 'trialing', currentPeriodEnd: future }), now)
    ).toBeNull();
  });

  it('gives no card once the grace period has expired', () => {
    expect(
      resolveCardSubscription(
        direct({ status: 'past_due', currentPeriodEnd: past, gracePeriodEndsAt: past }),
        now
      )
    ).toBeNull();
  });

  it('gives no card without a membership record', () => {
    expect(resolveCardSubscription(undefined, now)).toBeNull();
    expect(resolveCardSubscription(null, now)).toBeNull();
    expect(resolveCardSubscription({ source: 'none' }, now)).toBeNull();
  });

  it('projects sponsor coverage with its plan and window, with no subscription row', () => {
    expect(resolveCardSubscription(sponsored, now)).toEqual({
      kind: 'membership_proof',
      status: 'active',
      planId: 'family',
      currentPeriodStart: past,
      currentPeriodEnd: future,
      gracePeriodEndsAt: null,
    });
  });

  it('gives no card once the sponsor window has ended', () => {
    expect(resolveCardSubscription({ ...sponsored, windowEnd: past }, now)).toBeNull();
  });
});
