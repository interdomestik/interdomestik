import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { getPaymentUpdateUrl } from '@/actions/subscription.core';
import { UpdatePaymentButton } from './update-payment-button';

const toastError = vi.hoisted(() => vi.fn());

vi.mock('@/actions/subscription.core', () => ({ getPaymentUpdateUrl: vi.fn() }));
vi.mock('@interdomestik/domain-membership-billing/paddle-closed', () => ({ PADDLE_CLOSED: false }));
vi.mock('sonner', () => ({ toast: { error: toastError } }));

describe('UpdatePaymentButton failure copy', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the catalogue message, not raw English, when the request throws', async () => {
    vi.mocked(getPaymentUpdateUrl).mockRejectedValue(new Error('network'));
    render(<UpdatePaymentButton subscriptionId="sub-fixture" label="Update payment" />);

    fireEvent.click(screen.getByRole('button', { name: 'Update payment' }));

    await waitFor(() => expect(toastError).toHaveBeenCalledWith('errors.payment_update_failed'));
  });
});
