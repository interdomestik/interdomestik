import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';

import { OfficeCashReceiptPanel } from './office-cash-receipt-panel';

const labels = {
  title: 'Office cash receipt',
  idle: 'Receipt pending entry',
  pending: 'Recording receipt…',
  recorded: 'Receipt recorded',
  awaitingVerification: 'Awaiting payment verification',
  fiscalReference: 'Fiscal register reference',
  internalReference: 'Internal receipt reference',
  retry: 'Retry recording',
};
const message = 'The receipt could not be confirmed.';

describe('OfficeCashReceiptPanel', () => {
  it('shows the initial state without exposing a retry or taking focus', () => {
    render(<OfficeCashReceiptPanel labels={labels} state={{ kind: 'idle' }} />);

    expect(screen.getByRole('region', { name: labels.title })).toBeVisible();
    expect(screen.getByRole('status')).toHaveTextContent(labels.idle);
    expect(screen.getByRole('heading', { name: labels.title })).not.toHaveFocus();
    expect(screen.queryByRole('button', { name: labels.retry })).not.toBeInTheDocument();
  });

  it('announces in-flight recording before any receipt or verification status exists', () => {
    const { container } = render(
      <OfficeCashReceiptPanel labels={labels} state={{ kind: 'pending' }} />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(labels.pending);
    expect(container.querySelector('[aria-busy="true"]')).toBeInTheDocument();
    expect(status.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.queryByText(labels.awaitingVerification)).not.toBeInTheDocument();
    expect(screen.queryByText(labels.fiscalReference)).not.toBeInTheDocument();
    expect(screen.queryByText(labels.internalReference)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: labels.retry })).not.toBeInTheDocument();
  });

  it('shows both recorded references under their own terms and announces awaiting verification', () => {
    const { rerender } = render(
      <OfficeCashReceiptPanel labels={labels} state={{ kind: 'pending' }} />
    );

    rerender(
      <OfficeCashReceiptPanel
        labels={labels}
        state={{
          kind: 'recorded',
          fiscalReference: 'TEST-SK/0042',
          internalReference: 'OFFICE/DEMO-42',
        }}
      />
    );

    const status = screen.getByRole('status');
    expect(status).toHaveTextContent(labels.recorded);
    expect(status).toHaveTextContent(labels.awaitingVerification);
    expect(screen.getByText(labels.fiscalReference).nextElementSibling).toHaveTextContent(
      'TEST-SK/0042'
    );
    expect(screen.getByText(labels.internalReference).nextElementSibling).toHaveTextContent(
      'OFFICE/DEMO-42'
    );
    expect(screen.queryByText(labels.pending)).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('focuses a failed recording and lets the user retry with the keyboard', async () => {
    const user = userEvent.setup();
    const onRetry = vi.fn();
    const { rerender } = render(
      <OfficeCashReceiptPanel labels={labels} state={{ kind: 'pending' }} />
    );

    rerender(
      <OfficeCashReceiptPanel labels={labels} state={{ kind: 'failed', message, onRetry }} />
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveFocus();
    expect(alert).toHaveTextContent(message);
    expect(onRetry).not.toHaveBeenCalled();

    await user.tab();
    expect(screen.getByRole('button', { name: labels.retry })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onRetry).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('heading', { name: labels.title })).toHaveFocus();

    rerender(<OfficeCashReceiptPanel labels={labels} state={{ kind: 'pending' }} />);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: labels.retry })).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(labels.pending);
  });

  it('shows a failure without offering retry when none is available', () => {
    render(<OfficeCashReceiptPanel labels={labels} state={{ kind: 'failed', message }} />);

    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByRole('button', { name: labels.retry })).not.toBeInTheDocument();
  });
});
