import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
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
