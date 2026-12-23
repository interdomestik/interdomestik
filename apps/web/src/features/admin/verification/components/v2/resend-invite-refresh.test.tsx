import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  info: vi.fn(),
  refresh: vi.fn(),
  resend: vi.fn(),
  success: vi.fn(),
}));

vi.mock('../../actions/verification', () => ({ resendActivationInviteAction: mocks.resend }));
vi.mock('sonner', () => ({ toast: { info: mocks.info, success: mocks.success } }));
vi.mock('next/navigation', () => ({
  usePathname: () => '/admin/leads',
  useRouter: () => ({ refresh: mocks.refresh }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/components/ops', () => ({
  trackOpsEvent: vi.fn(),
  useOpsSelectionParam: () => ({ selectedId: null }),
}));
vi.mock('@/hooks/use-responsive-search', () => ({ useResponsiveSearch: () => ({}) }));
vi.mock('@/hooks/use-sibling-navigation-cancel', () => ({ useSiblingNavigationCancel: vi.fn() }));
vi.mock('../VerificationDetailsDrawer', () => ({ VerificationDetailsDrawer: () => null }));
vi.mock('./VerificationFiltersBar', () => ({ VerificationFiltersBar: () => null }));
vi.mock('./VerificationTableV2', () => ({
  VerificationTableV2: ({ onResendInvite }: { onResendInvite: (id: string) => void }) => (
    <button onClick={() => onResendInvite('attempt-1')}>resend</button>
  ),
}));

import { VerificationOpsCenterClient } from './VerificationOpsCenterClient';
import { createRequest } from './verification-search.fixture';

describe('resending an activation invite', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    render(
      <VerificationOpsCenterClient
        initialData={[createRequest({ memberActivationPending: true })]}
        initialParams={{ view: 'history', query: '' }}
      />
    );
  });

  it('reads the route again when the member is already active', async () => {
    mocks.resend.mockResolvedValue({ success: false, error: 'already_active' });
    fireEvent.click(screen.getByText('resend'));
    await waitFor(() => expect(mocks.refresh).toHaveBeenCalledOnce());
    expect(mocks.info).toHaveBeenCalledOnce();
  });

  it('does not refresh after an ordinary resend, which changes no row', async () => {
    mocks.resend.mockResolvedValue({ success: true });
    fireEvent.click(screen.getByText('resend'));
    await waitFor(() => expect(mocks.success).toHaveBeenCalledOnce());
    expect(mocks.refresh).not.toHaveBeenCalled();
  });
});
