import { cleanup, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  activeSubscription,
  renderSuccessPage,
  resetSuccessHarness,
  successMocks,
} from './success-page.test-support';

const hoisted = successMocks();

describe('MembershipSuccessPage access-active regression', () => {
  beforeEach(() => {
    resetSuccessHarness();
    hoisted.getActiveSubscriptionMock.mockResolvedValue(activeSubscription);
  });
  afterEach(cleanup);

  it('preserves the entitled view despite hostile or stale query values', async () => {
    await renderSuccessPage({
      searchParams: { activation: 'pending', planId: 'forged', priceId: 'forged' },
    });

    expect(screen.getByText('membership.success.title')).toBeInTheDocument();
    const status = screen.getByText('membership.success.status_active');
    expect(status).toBeInTheDocument();
    expect(status.closest('[data-slot="status"]')).toHaveAttribute('data-tone', 'done');
    expect(
      screen.getByTestId('success-card').querySelector('[data-slot="membership-card"]')
    ).toHaveAttribute('data-tone', 'valid');
    expect(screen.getByTestId('success-card')).toBeInTheDocument();
    expect(screen.getByTestId('membership-success-entity-disclosure')).toBeInTheDocument();
    expect(screen.getByText('membership.success.benefits_title')).toBeInTheDocument();
    expect(screen.getByText('membership.success.cta_start_claim')).toBeInTheDocument();
    expect(hoisted.funnelActivationTrackerMock).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true })
    );
  });

  it('offers only the supported install button and links to real actions', async () => {
    await renderSuccessPage({});

    expect(screen.getAllByRole('button')).toEqual([
      screen.getByRole('button', { name: 'membership.success.cta_install' }),
    ]);
    expect(
      screen.getByRole('link', { name: 'membership.success.cta_start_claim' })
    ).toHaveAttribute('href', '/en/member/claims/new');
  });

  it('offers the member’s country phone even in another language', async () => {
    hoisted.getSessionSafeMock.mockResolvedValueOnce({
      user: { id: 'member-1', name: 'Test Member', tenantId: 'tenant_mk' },
    });

    await renderSuccessPage({ locale: 'sq' });

    expect(screen.getByRole('link', { name: '+389 70 337 140' })).toHaveAttribute(
      'href',
      'tel:+38970337140'
    );
  });

  it('preserves the classification note and stored subscription legal snapshot', async () => {
    hoisted.getSessionSafeMock.mockResolvedValueOnce({
      user: {
        id: 'member-1',
        name: 'Test Member',
        tenantId: 'tenant-ks',
        tenantClassificationPending: true,
      },
    });

    await renderSuccessPage({});

    expect(screen.getByText('membership.success.classification_note')).toBeInTheDocument();
    expect(screen.queryByText('membership.success.active_note')).not.toBeInTheDocument();
    expect(screen.queryByTestId('success-hotline')).not.toBeInTheDocument();
    expect(hoisted.successEntityDisclosureMock).toHaveBeenCalledWith(
      expect.objectContaining({ activeSubscription, tenantId: 'tenant-ks', locale: 'en' })
    );
  });

  it('keeps mock activation behind both test parameters and the runtime guard', async () => {
    const searchParams = {
      test: ['true', 'false'],
      planId: ['standard', 'forged'],
      priceId: ['price-standard', 'forged'],
    };
    await renderSuccessPage({ searchParams });
    expect(hoisted.mockActivationTriggerMock).not.toHaveBeenCalled();
    cleanup();

    hoisted.isBillingTestActivationEnabledMock.mockReturnValue(true);
    await renderSuccessPage({ searchParams });
    expect(hoisted.mockActivationTriggerMock).toHaveBeenCalledWith({
      planId: 'standard',
      priceId: 'price-standard',
    });
  });
});
