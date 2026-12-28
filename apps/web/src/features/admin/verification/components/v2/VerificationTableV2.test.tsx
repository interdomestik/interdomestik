import { render, screen, within } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { VerificationTableV2 } from './VerificationTableV2';
import { createRequest } from './verification-search.fixture';

const viewport = vi.hoisted(() => ({ mobile: true }));
vi.mock('@interdomestik/ui/hooks/use-mobile', () => ({ useIsMobile: () => viewport.mobile }));

const request = createRequest({
  verifierName: 'Verifier Demo',
  verificationNote: 'Proof checked',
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
  expect(facts.getByTestId('verification-details-button')).toHaveTextContent('details');
  expect(facts.queryByText('B-01')).not.toBeInTheDocument();
  expect(facts.queryByText('view_proof')).not.toBeInTheDocument();
  expect(facts.queryByRole('link', { name: 'actions.view_proof' })).not.toBeInTheDocument();
});

it('keeps payment email, agent, branch, proof and verifier facts in the desktop table', () => {
  viewport.mobile = false;
  try {
    render(table('admin', { historyMode: true }));
    const facts = within(screen.getByTestId('cash-verification-row'));
    expect(facts.getByText('ana.doe@example.com').parentElement).toHaveClass(
      'hidden',
      'min-[900px]:block'
    );
    expect(facts.getByText('Agent One')).toBeInTheDocument();
    expect(facts.getByText('B-01')).toBeInTheDocument();
    expect(facts.getByText('Tirana')).toBeInTheDocument();
    expect(facts.getByRole('link', { name: 'actions.view_proof' })).toHaveAttribute(
      'href',
      '/api/documents/synthetic-proof/download'
    );
    expect(facts.getByText('Verifier Demo')).toBeInTheDocument();
    expect(facts.getByText('Proof checked')).toBeInTheDocument();
  } finally {
    viewport.mobile = true;
  }
});
