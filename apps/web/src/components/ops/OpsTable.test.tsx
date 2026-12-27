import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OfficeDecisionDialog } from './OfficeDecisionDialog';
import { OpsTable } from './OpsTable';

vi.mock('@interdomestik/ui/hooks/use-mobile', () => ({ useIsMobile: () => true }));

const columns = [{ key: 'name', header: 'Name' }];

describe('OpsTable scroll region', () => {
  it('makes a labelled scroll region keyboard focusable even when it has no rows', async () => {
    render(<OpsTable columns={columns} rows={[]} emptyLabel="Nothing yet" scrollLabel="Claims" />);
    const region = screen.getByRole('region', { name: 'Claims' });
    expect(region).toHaveAttribute('tabindex', '0');
    await userEvent.setup().tab();
    expect(region).toHaveFocus();
  });

  it('keeps the unlabelled table wrapper unfocusable and out of the landmark tree', () => {
    render(<OpsTable columns={columns} rows={[]} emptyLabel="Nothing yet" />);
    expect(screen.queryByRole('region')).toBeNull();
    expect(screen.getByRole('table').parentElement?.parentElement).not.toHaveAttribute('tabindex');
  });
});

describe('OpsTable cards on a phone', () => {
  it('shows an empty list in full instead of inside the wide table', () => {
    render(<OpsTable columns={columns} rows={[]} emptyLabel="Nothing yet" mobileCards />);
    expect(screen.getByText('Nothing yet')).toBeInTheDocument();
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('keeps links out of the opening button when a card is opened by its action', () => {
    const open = vi.fn();
    const cell = <a href="https://proof.example.test">Proof</a>;
    const row = { id: 'a', testId: 'row', cells: [cell], onClick: open };
    const action = <button type="button">Details</button>;
    render(
      <OpsTable
        columns={columns}
        rows={[{ ...row, actions: action }]}
        emptyLabel="Nothing yet"
        mobileCards="actions"
      />
    );
    const card = screen.getByTestId('row');
    expect(screen.getByRole('link', { name: 'Proof' }).closest('button')).toBeNull();
    expect(card).toContainElement(screen.getByRole('button', { name: 'Details' }));
    expect(card).toHaveTextContent('Name');
  });
});

it('keeps amount and action cells in one phone row and lets its buttons own activation', async () => {
  const open = vi.fn();
  const decide = vi.fn();
  render(
    <OpsTable
      columns={[
        { key: 'status', header: 'Status' },
        { key: 'lead', header: 'Lead' },
        { key: 'amount', header: 'Amount' },
      ]}
      rows={[
        {
          id: 'payment',
          testId: 'payment-row',
          cells: ['Pending', 'Ana', '€25.00'],
          actions: (
            <button type="button" onClick={decide}>
              Decide
            </button>
          ),
          onClick: open,
        },
      ]}
      emptyLabel="Nothing yet"
      actionsHeader="Actions"
      rowLayout="amount-actions"
    />
  );
  const row = screen.getByTestId('payment-row');
  expect(row).not.toHaveAttribute('tabindex');
  expect(screen.queryByRole('table')).not.toBeInTheDocument();
  expect(screen.getByText('€25.00')).toHaveAttribute('data-office-cell', 'amount');
  const decision = screen.getByRole('button', { name: 'Decide' });
  expect(row).toContainElement(decision);
  decision.focus();
  await userEvent.setup().keyboard('{Enter}');
  expect(decide).toHaveBeenCalledOnce();
  expect(open).not.toHaveBeenCalled();
});

describe('OpsTable desktop row keyboard activation', () => {
  it.each(['{Enter}', ' '])('gives the action button ownership of %j', async key => {
    const open = vi.fn();
    const decide = vi.fn();
    render(
      <OpsTable
        columns={columns}
        rows={[
          {
            id: 'payment',
            cells: ['Pending'],
            onClick: open,
            actions: (
              <button type="button" onClick={decide}>
                Decide
              </button>
            ),
          },
        ]}
        actionsHeader="Actions"
        emptyLabel="Nothing yet"
      />
    );

    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('row', { name: 'Pending Decide' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Decide' })).toHaveFocus();
    await user.keyboard(key);
    expect(decide).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it('opens details on a detail-zero click inside a plain cell', () => {
    const open = vi.fn();
    render(
      <OpsTable
        columns={columns}
        rows={[
          {
            id: 'payment',
            cells: [
              <span key="value" tabIndex={-1}>
                Pending
              </span>,
            ],
            onClick: open,
          },
        ]}
        emptyLabel="Nothing yet"
      />
    );

    fireEvent.click(screen.getByText('Pending'), { detail: 0 });
    expect(open).toHaveBeenCalledOnce();
  });

  it('gives a detail-zero click on a nested control to that control', () => {
    const open = vi.fn();
    const press = vi.fn();
    render(
      <OpsTable
        columns={columns}
        rows={[
          {
            id: 'payment',
            cells: [
              <button key="control" type="button" onClick={press}>
                <span>Proof</span>
              </button>,
            ],
            onClick: open,
          },
        ]}
        emptyLabel="Nothing yet"
      />
    );

    fireEvent.click(screen.getByText('Proof'), { detail: 0 });
    expect(press).toHaveBeenCalledOnce();
    expect(open).not.toHaveBeenCalled();
  });

  it('opens details on Enter when the row has focus', async () => {
    const open = vi.fn();
    render(
      <OpsTable
        columns={columns}
        rows={[{ id: 'payment', cells: ['Pending'], onClick: open }]}
        emptyLabel="Nothing yet"
      />
    );

    const user = userEvent.setup();
    await user.tab();
    expect(screen.getByRole('row', { name: 'Pending' })).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(open).toHaveBeenCalledOnce();
  });

  it('follows the focused link destination on Enter', async () => {
    const open = vi.fn();
    render(
      <OpsTable
        columns={columns}
        rows={[
          {
            id: 'payment',
            cells: [
              <a key="proof" href="#payment-proof">
                Proof
              </a>,
            ],
            onClick: open,
          },
        ]}
        emptyLabel="Nothing yet"
      />
    );

    const user = userEvent.setup();
    const originalUrl = window.location.href;
    try {
      screen.getByRole('link', { name: 'Proof' }).focus();
      await user.keyboard('{Enter}');
      await waitFor(() => expect(window.location.hash).toBe('#payment-proof'));
      expect(open).not.toHaveBeenCalled();
      await user.click(screen.getByRole('link', { name: 'Proof' }));
      expect(open).toHaveBeenCalledOnce();
    } finally {
      window.history.replaceState(null, '', originalUrl);
    }
  });

  it('opens confirmation by keyboard without making a decision', async () => {
    const open = vi.fn();
    const decide = vi.fn();
    function PaymentRow() {
      const [confirming, setConfirming] = useState(false);

      return (
        <>
          <OpsTable
            columns={columns}
            rows={[
              {
                id: 'payment',
                cells: ['Pending'],
                onClick: open,
                actions: (
                  <button type="button" onClick={() => setConfirming(true)}>
                    Decide
                  </button>
                ),
              },
            ]}
            actionsHeader="Actions"
            emptyLabel="Nothing yet"
          />
          <OfficeDecisionDialog
            open={confirming}
            onClose={() => setConfirming(false)}
            onConfirm={decide}
            title="Confirm decision"
            description="Choose whether to proceed."
            cancelLabel="Cancel"
            confirmLabel="Confirm"
            confirmTestId="confirm-payment"
          />
        </>
      );
    }

    render(<PaymentRow />);
    screen.getByRole('button', { name: 'Decide' }).focus();
    await userEvent.setup().keyboard('{Enter}');
    expect(screen.getByRole('dialog', { name: 'Confirm decision' })).toBeVisible();
    expect(decide).not.toHaveBeenCalled();
    expect(open).not.toHaveBeenCalled();
  });
});
