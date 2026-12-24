import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VerificationList } from './VerificationList';
import { VerificationDetailsDrawer } from './VerificationDetailsDrawer';
import { VerificationOpsCenterClient } from './v2/VerificationOpsCenterClient';
import { createRequest } from './v2/verification-search.fixture';

const actions = vi.hoisted(() => ({
  submit: vi.fn(),
  refresh: vi.fn(),
  error: vi.fn(),
  details: vi.fn(),
  t: (key: string) => key,
}));
vi.mock('../actions/verification', () => ({
  verifyCashAttemptAction: actions.submit,
  resendActivationInviteAction: vi.fn(),
}));
vi.mock('sonner', () => ({ toast: { error: actions.error, success: vi.fn() } }));
vi.mock('next-intl', () => ({ useLocale: () => 'en', useTranslations: () => actions.t }));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: actions.refresh }),
  usePathname: () => '/admin/leads',
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('@/hooks/use-responsive-search', () => ({ useResponsiveSearch: () => ({}) }));
vi.mock('@/hooks/use-sibling-navigation-cancel', () => ({ useSiblingNavigationCancel: vi.fn() }));
vi.mock('./verification-details-fetch', () => ({ fetchVerificationDetails: actions.details }));
vi.mock('./VerificationFilters', () => ({ VerificationFilters: () => null }));
vi.mock('./VerificationStats', () => ({ VerificationStats: () => null }));
vi.mock('./v2/VerificationFiltersBar', () => ({ VerificationFiltersBar: () => null }));
vi.mock('./v2/VerificationKpis', () => ({ VerificationKpis: () => null }));
vi.mock('./VerificationDocuments', () => ({ VerificationDocuments: () => null }));
vi.mock('./VerificationSummary', () => ({ VerificationSummary: () => null }));
vi.mock('./VerificationTimeline', () => ({ VerificationTimeline: () => null }));
vi.mock('@/components/ops', () => ({
  useOpsSelectionParam: () => ({ selectedId: null }),
  trackOpsEvent: vi.fn(),
  OpsDrawer: ({ open, children }: { open: boolean; children: ReactNode }) =>
    open ? children : null,
  OpsQueryState: ({ children }: { children: ReactNode }) => children,
  OpsActionBar: ({
    children,
    secondary,
  }: {
    children: ReactNode;
    secondary: { id: string; onClick: () => void }[];
  }) => (
    <>
      <button onClick={secondary.find(action => action.id === 'needs_info')!.onClick}>ask</button>
      {children}
    </>
  ),
}));

function Table({
  data,
  onAction,
  historyMode,
}: {
  data: { id: string }[];
  onAction: (id: string, action: 'needs_info') => void;
  historyMode: boolean;
}) {
  return historyMode ? null : (
    <button onClick={() => onAction(data[0].id, 'needs_info')}>ask</button>
  );
}
vi.mock('./VerificationTable', () => ({ VerificationTable: Table }));
vi.mock('./v2/VerificationTableV2', () => ({ VerificationTableV2: Table }));

const params = { view: 'queue', query: '' } as const;
beforeEach(() => {
  vi.clearAllMocks();
  actions.submit.mockRejectedValueOnce(new Error('lost response')).mockResolvedValueOnce({
    success: true,
    data: { replay: true, status: 'pending', isResubmission: true },
  });
});
afterEach(cleanup);

it.each(['list', 'operations', 'drawer'])(
  '%s retries the exact displayed intent and reconciles a replay',
  async surface => {
    const row = createRequest();
    const page = (request: typeof row) => {
      if (surface === 'drawer')
        return (
          <VerificationDetailsDrawer
            attemptId={request.id}
            isOpen
            onActionComplete={actions.refresh}
            onClose={vi.fn()}
          />
        );
      if (surface === 'list')
        return <VerificationList initialLeads={[request]} initialParams={params} />;
      return <VerificationOpsCenterClient initialData={[request]} initialParams={params} />;
    };
    actions.details.mockResolvedValue({
      kind: 'ok',
      data: { ...row, documents: [], timeline: [] },
    });
    const view = render(page(row));
    fireEvent.click(await screen.findByText('ask'));
    fireEvent.change(await screen.findByPlaceholderText('placeholders.needs_info_note'), {
      target: { value: ' original ' },
    });
    if (surface !== 'drawer')
      view.rerender(page({ ...row, observedVersion: '2026-01-02 00:00:00.123457' }));
    fireEvent.click(screen.getByText('actions.submit'));
    await waitFor(() => expect(actions.error).toHaveBeenCalledTimes(1));
    expect(actions.refresh).not.toHaveBeenCalled();
    expect(actions.submit).toHaveBeenCalledWith({
      attemptId: row.id,
      decision: 'needs_info',
      key: expect.any(String),
      observedVersion: row.observedVersion,
      note: ' original ',
    });
    fireEvent.click(screen.getByText('actions.submit'));
    await waitFor(() => expect(actions.refresh).toHaveBeenCalledTimes(1));
    expect(actions.submit).toHaveBeenCalledTimes(2);
    expect(actions.submit.mock.calls[1]).toEqual(actions.submit.mock.calls[0]);
  }
);
