import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LeadCashPayment } from './LeadCashPayment';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  start: vi.fn(),
  toast: vi.fn(),
  locale: vi.fn(),
}));

vi.mock('@/actions/leads/payment', () => ({ startPaymentAction: mocks.start }));
vi.mock('@/actions/membership-billing/sale-offers', () => ({ listSaleOffers: mocks.list }));
vi.mock('next-intl', () => ({
  useTranslations: () => (key: string) => key,
  useLocale: mocks.locale,
}));
vi.mock('sonner', () => ({ toast: { success: mocks.toast } }));

const basic = {
  planId: 'basic-plan',
  tier: 'basic',
  offer: {
    planVersionId: 'basic-version',
    priceCurrency: 'EUR',
    termsVersion: 'terms-v1',
    rateId: 'rate-v1',
    amountMkdMinor: 61500n,
    listPriceMinor: 1000n,
    collectionCurrency: 'MKD',
  },
};
const standard = {
  ...basic,
  planId: 'standard-plan',
  tier: 'standard',
  offer: {
    ...basic.offer,
    planVersionId: 'standard-version',
    listPriceMinor: 2000n,
    amountMkdMinor: 123000n,
  },
};

const open = () => fireEvent.click(screen.getByTestId('pay-cash-button'));
const confirmation = () => within(screen.getByRole('dialog', { name: 'actions.pay_cash' }));
const select = async (planId: string) => {
  fireEvent.change(await confirmation().findByRole('combobox', { name: 'plan' }), {
    target: { value: planId },
  });
};
const confirm = () =>
  fireEvent.click(confirmation().getByRole('button', { name: 'actions.pay_cash' }));
const retry = () =>
  fireEvent.click(confirmation().getByRole('button', { name: 'officeList.retry' }));

beforeEach(() => {
  vi.resetAllMocks();
  mocks.locale.mockReturnValue('en');
  mocks.list.mockResolvedValue({ success: true, data: [basic, standard] });
  mocks.start.mockResolvedValue({ success: true, data: { attemptId: 'attempt-1' } });
});

describe('lead cash acceptance', () => {
  it('shows localized plan names and both amounts before submitting the selected quote', async () => {
    const updated = vi.fn();
    render(<LeadCashPayment leadId="lead-1" onUpdate={updated} />);
    open();
    expect(confirmation().queryByRole('button', { name: 'actions.pay_cash' })).toBeNull();
    await select(standard.planId);
    expect(confirmation().getByText(/standard\.name · €20\.00 \/ MKD\s*1,230\.00/u)).toBeVisible();
    expect(mocks.start).not.toHaveBeenCalled();
    confirm();
    await waitFor(() => expect(updated).toHaveBeenCalledOnce());
    expect(mocks.start).toHaveBeenCalledExactlyOnceWith({
      leadId: 'lead-1',
      planVersionId: 'standard-version',
      termsVersion: 'terms-v1',
      rateId: 'rate-v1',
      amountMkdMinor: 123000n,
      collectionCurrency: 'MKD',
      operationKey: expect.any(String),
      channel: 'cash',
    });
  });

  it('shows the collected amount in the number style of the app', async () => {
    mocks.locale.mockReturnValue('mk');
    render(<LeadCashPayment leadId="lead-1" />);
    open();
    await select(standard.planId);
    expect(confirmation().getByText(/· 20,00\s€ \/ 1\.230,00\sMKD$/u)).toBeVisible();
  });

  it('shows and submits only the euro amount in Kosovo', async () => {
    mocks.locale.mockReturnValue('sq');
    const offer = { ...standard.offer, collectionCurrency: 'EUR' };
    mocks.list.mockResolvedValue({ success: true, data: [{ ...standard, offer }] });
    render(<LeadCashPayment leadId="lead-1" />);
    open();
    await select(standard.planId);
    expect(confirmation().getByText(/· 20,00\s€$/u, { selector: 'p' })).toBeVisible();
    expect(confirmation().queryByText(/MKD/u)).toBeNull();
    confirm();
    await waitFor(() => expect(mocks.start).toHaveBeenCalledOnce());
    expect(mocks.start.mock.calls[0][0]).toMatchObject({
      collectionCurrency: 'EUR',
      amountMkdMinor: 123000n,
    });
  });

  it('offers no plan for cash whose market is not supported', async () => {
    const offer = { ...standard.offer, collectionCurrency: null };
    mocks.list.mockResolvedValueOnce({ success: true, data: [{ ...standard, offer }] });
    render(<LeadCashPayment leadId="lead-1" />);
    open();
    expect(await confirmation().findByText('no_results')).toBeVisible();
    expect(confirmation().queryByRole('combobox')).toBeNull();
  });

  it('keeps the accepted offer and key after a lost answer and while submitting', async () => {
    let rejectResponse!: (error: Error) => void;
    mocks.start.mockReturnValueOnce(
      new Promise((_resolve, reject) => {
        rejectResponse = reject;
      })
    );
    render(<LeadCashPayment leadId="lead-1" />);
    open();
    await select(basic.planId);
    confirm();
    expect(confirmation().getByRole('button', { name: 'processing' })).toBeDisabled();
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeVisible();
    rejectResponse(new Error('lost response'));
    expect(await confirmation().findByText('cash_payment.result_unconfirmed')).toHaveAttribute(
      'data-state',
      'result_unconfirmed'
    );
    retry();
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(2));
    expect(mocks.start.mock.calls[1]).toEqual(mocks.start.mock.calls[0]);
    expect(mocks.list).toHaveBeenCalledOnce();
  });

  it('requires fresh selection and confirmation after a stale rate refusal', async () => {
    mocks.start.mockResolvedValueOnce({ success: false, code: 'stale_rate' });
    render(<LeadCashPayment leadId="lead-1" />);
    open();
    await select(basic.planId);
    confirm();
    expect(await confirmation().findByText('cash_payment.offer_stale')).toHaveAttribute(
      'data-state',
      'offer_stale'
    );
    mocks.list.mockResolvedValueOnce({
      success: true,
      data: [{ ...basic, offer: { ...basic.offer, rateId: 'rate-v2', amountMkdMinor: 62200n } }],
    });
    retry();
    await select(basic.planId);
    expect(mocks.start).toHaveBeenCalledOnce();
    confirm();
    await waitFor(() => expect(mocks.start).toHaveBeenCalledTimes(2));
    expect(mocks.start.mock.calls[1][0]).toMatchObject({
      rateId: 'rate-v2',
      amountMkdMinor: 62200n,
    });
    expect(mocks.start.mock.calls[1][0].operationKey).not.toBe(
      mocks.start.mock.calls[0][0].operationKey
    );
  });

  it('allows cancel during a read failure and keeps an empty list unsellable', async () => {
    mocks.list.mockRejectedValueOnce(new Error('read failed'));
    mocks.list.mockResolvedValueOnce({ success: true, data: [] });
    render(<LeadCashPayment leadId="lead-1" />);
    open();
    expect(await confirmation().findByText('officeList.readFailed')).toBeVisible();
    retry();
    expect(await confirmation().findByText('no_results')).toBeVisible();
    expect(mocks.start).not.toHaveBeenCalled();
    fireEvent.click(confirmation().getByText('cancel', { selector: 'button' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.getByTestId('pay-cash-button')).toHaveFocus());
  });
});
