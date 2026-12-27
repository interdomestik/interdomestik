import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { VerificationTableV2 } from './VerificationTableV2';
import { createRequest } from './verification-search.fixture';

vi.mock('@interdomestik/ui/hooks/use-mobile', () => ({ useIsMobile: () => true }));

const request = createRequest({
  documentId: 'synthetic-proof',
  documentPath: 'synthetic/test-proof',
});
const table = (
  viewerRole: 'admin' | 'branch_manager',
  { historyMode = false, readFailed = false, empty = false } = {}
) => (
  <VerificationTableV2
    data={empty ? [] : [request]}
    historyMode={historyMode}
    readFailed={readFailed}
    viewerRole={viewerRole}
    onViewDetails={vi.fn()}
    onAction={vi.fn()}
    onVerify={vi.fn()}
    onResendInvite={() => Promise.resolve()}
  />
);

it.each([true, false])(
  'distinguishes a failed read from an empty one (history: %s)',
  historyMode => {
    const { rerender } = render(
      table('branch_manager', { historyMode, readFailed: true, empty: true })
    );
    expect(screen.getByRole('alert')).toHaveTextContent('readFailed');
    expect(screen.queryByText('empty_state')).not.toBeInTheDocument();

    rerender(table('branch_manager', { historyMode, empty: true }));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(screen.getByText('empty_state')).toBeInTheDocument();
  }
);

it('lists the person, amount, state and decisions on the phone', () => {
  render(table('admin'));
  const row = screen.getByTestId('cash-verification-row');
  const facts = within(row);
  expect(Array.from(row.children, cell => cell.getAttribute('data-office-cell'))).toEqual([
    'status',
    'lead',
    'amount',
    'actions',
  ]);
  expect(facts.getByText('Ana Doe')).toBeInTheDocument();
  expect(row.querySelector('[data-office-cell="amount"]')).toHaveTextContent(/25/);
  expect(facts.getByTestId('verification-status')).toHaveAttribute('data-status', 'pending');
  for (const id of [
    'cash-approve',
    'cash-needs-info',
    'cash-reject',
    'verification-details-button',
  ]) {
    expect(facts.getByTestId(id)).toBeInTheDocument();
  }
  expect(facts.queryByText('B-01')).not.toBeInTheDocument();
  expect(facts.queryByText('view_proof')).not.toBeInTheDocument();
});
