import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  caseMembership,
  coverageCases,
} from '../../../../../../../../../packages/domain-membership-billing/src/sponsor-coverage/coverage-cases.test-support';
import { renderSuccessPage, resetSuccessHarness, successMocks } from './success-page.test-support';

const h = vi.hoisted(() => ({ resolve: vi.fn(), findFirst: vi.fn() }));
vi.mock('@interdomestik/domain-membership-billing/sponsor-coverage/resolve', () => ({
  resolveEffectiveMembership: h.resolve,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, action: (tx: unknown) => unknown) =>
    Promise.resolve(action({ query: { subscriptions: { findFirst: h.findFirst } } })),
}));

const page = successMocks();

beforeEach(async () => {
  resetSuccessHarness();
  const { getActiveSubscription } = await vi.importActual<
    typeof import('@interdomestik/domain-membership-billing/subscription')
  >('@interdomestik/domain-membership-billing/subscription');
  page.getActiveSubscriptionMock.mockImplementation(getActiveSubscription);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('coverage case table: membership success page', () => {
  it.each(coverageCases)('$name', async testCase => {
    vi.useFakeTimers({ now: testCase.now, toFake: ['Date'] });
    const stored = testCase.inputs.subscription;
    h.resolve.mockResolvedValue(new Map([['member-1', caseMembership(testCase)]]));
    h.findFirst.mockResolvedValue(stored ?? undefined);
    await renderSuccessPage({});

    // Condition of slice P6b: a member with a period sees the neutral registered state here, not
    // an active membership. A company seat without a subscription row has the same gap today.
    const active = testCase.access && testCase.source !== 'period' && stored !== null;
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      active ? 'membership.success.title' : 'membership.success.registered_title'
    );
  });
});
