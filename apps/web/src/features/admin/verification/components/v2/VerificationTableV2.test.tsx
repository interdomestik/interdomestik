import { render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { VerificationTableV2 } from './VerificationTableV2';
import { createRequest } from './verification-search.fixture';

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
