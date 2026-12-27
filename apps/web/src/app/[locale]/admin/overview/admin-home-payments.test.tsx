import { fireEvent, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';

import { hoisted, renderOverview } from './page.test-mocks';

const attempt = {
  id: 'attempt/1',
  firstName: 'Mimoza',
  lastName: 'Mula',
  status: 'pending',
  amount: 2000,
  currency: 'EUR',
};

describe('admin home verification preview', () => {
  beforeEach(() => {
    hoisted.authorizeSessionUserTenantMock.mockResolvedValue({ authority: 'session-mk' });
    hoisted.listFailedMock.mockResolvedValue({ success: true, data: { items: [], cursor: null } });
  });

  it('closes when there are no payments and keeps the empty queue reachable', async () => {
    await renderOverview();
    const panel = screen.getByTestId('admin-home-payments');

    expect(panel).not.toHaveAttribute('open');
    expect(panel.querySelector('summary')).toHaveTextContent('Уплати за проверка 0');
    expect(within(panel).queryByTestId('admin-home-payment')).toBeNull();
    fireEvent.click(panel.querySelector('summary')!);
    expect(within(panel).getByRole('link')).toHaveAttribute('href', '/admin/leads');
  });

  it('opens for one payment, keeps a long name and links to the existing check', async () => {
    const overview = await hoisted.getAdminOverviewDataMock();
    const lastName = 'VeryLongUnbrokenName'.repeat(6);
    hoisted.getAdminOverviewDataMock.mockResolvedValueOnce({
      ...overview,
      queueCounts: { ...overview.queueCounts, paymentVerification: 1 },
      verificationPreview: [{ ...attempt, lastName }],
    });
    await renderOverview('sq');
    const panel = screen.getByTestId('admin-home-payments');
    const payment = within(panel).getByTestId('admin-home-payment');

    expect(panel).toHaveAttribute('open');
    expect(panel.querySelector('summary')).toHaveTextContent('Pagesa për kontroll 1');
    expect(payment).toHaveAccessibleName(new RegExp(`^Mimoza ${lastName} Pret verifikim 20\\s€$`));
    expect(payment).toHaveTextContent('MV');
    expect(payment).toHaveAttribute('href', '/admin/leads?selected=attempt%2F1');
    expect(within(panel).queryByRole('button')).toBeNull();
  });

  it('shows the queue total and the first three payments followed by the queue link', async () => {
    const overview = await hoisted.getAdminOverviewDataMock();
    hoisted.getAdminOverviewDataMock.mockResolvedValueOnce({
      ...overview,
      queueCounts: { ...overview.queueCounts, paymentVerification: 4 },
      verificationPreview: [
        attempt,
        { ...attempt, id: '2', firstName: 'Luan', lastName: 'Limani', status: 'needs_info' },
        { ...attempt, id: '3' },
      ],
    });
    await renderOverview('sq');
    const panel = screen.getByTestId('admin-home-payments');

    expect(panel.querySelector('summary')).toHaveTextContent('Pagesa për kontroll 4');
    expect(within(panel).getAllByTestId('admin-home-payment')).toHaveLength(3);
    expect(within(panel).getByRole('link', { name: /Luan Limani Kërkohet Info/ })).toBeVisible();
    expect(within(panel).getAllByRole('link').at(-1)).toHaveAttribute('href', '/admin/leads');
  });
});
