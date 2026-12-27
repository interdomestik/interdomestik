import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { VerificationList } from './VerificationList';
import { VerificationActionDialog } from './VerificationActionDialog';
import { VerificationDetailsDrawer } from './VerificationDetailsDrawer';
import { VerificationOpsCenterClient } from './v2/VerificationOpsCenterClient';
import { createRequest } from './v2/verification-search.fixture';
import { resetCashDecisionsForTest } from './use-cash-decision';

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
vi.mock('next-intl', () => ({ useTranslations: () => actions.t, useLocale: () => 'en' }));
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
  OpsDrawer: ({
    open,
    onOpenChange,
    children,
  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    children: ReactNode;
  }) =>
    open ? (
      <>
        <button onClick={() => onOpenChange(false)}>dismiss drawer</button>
        {children}
      </>
    ) : null,
  OpsQueryState: ({ children }: { children: ReactNode }) => children,
  OpsActionBar: ({
    children,
    primary,
    secondary,
  }: {
    children: ReactNode;
    primary?: { onClick: () => void };
    secondary: { id: string; onClick: () => void }[];
  }) => (
    <>
      <button onClick={primary?.onClick}>approve drawer</button>
      <button onClick={secondary.find(action => action.id === 'reject')!.onClick}>
        reject drawer
      </button>
      <button onClick={secondary.find(action => action.id === 'needs_info')!.onClick}>ask</button>
      {children}
    </>
  ),
}));

function Table({
  data,
  onAction,
  onVerify,
  historyMode,
}: {
  data: { id: string }[];
  onAction: (id: string, action: 'needs_info') => void;
  onVerify: (id: string) => void;
  historyMode: boolean;
}) {
  return historyMode ? null : (
    <>
      <button onClick={() => onAction(data[0].id, 'needs_info')}>ask</button>
      <button onClick={() => onVerify(data[0].id)}>approve row</button>
    </>
  );
}
vi.mock('./VerificationTable', () => ({ VerificationTable: Table }));
vi.mock('./v2/VerificationTableV2', () => ({ VerificationTableV2: Table }));

const params = { view: 'queue', query: '' } as const;
beforeEach(() => {
  vi.clearAllMocks();
  resetCashDecisionsForTest();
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
    const note = await screen.findByPlaceholderText('placeholders.needs_info_note');
    expect(note).toBeRequired();
    expect(note).toHaveAccessibleDescription('dialogs.needs_info_description');
    fireEvent.change(note, {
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

it('confirms only the version reviewed in the approval dialog after the queue refreshes', async () => {
  actions.submit.mockReset().mockResolvedValue({ success: false, code: 'CONFLICT' });
  const row = createRequest();
  const page = (request: typeof row) => (
    <VerificationOpsCenterClient initialData={[request]} initialParams={params} />
  );
  const view = render(page(row));
  fireEvent.click(screen.getByRole('button', { name: 'approve row' }));
  expect(screen.getByRole('dialog')).toHaveAccessibleDescription('dialogs.approve_consequence');
  expect(actions.submit).not.toHaveBeenCalled();

  view.rerender(page({ ...row, observedVersion: '2026-01-02 00:00:00.123457' }));
  fireEvent.click(screen.getByTestId('verification-action-submit'));

  await waitFor(() => expect(actions.refresh).toHaveBeenCalledOnce());
  expect(actions.submit).toHaveBeenCalledExactlyOnceWith({
    attemptId: row.id,
    decision: 'approve',
    observedVersion: row.observedVersion,
    note: undefined,
  });
});

it('confirms the drawer payment and version without a cancelled rejection note', async () => {
  actions.submit.mockReset().mockResolvedValue({ success: false, code: 'FORBIDDEN' });
  const row = createRequest();
  actions.details.mockResolvedValue({ kind: 'ok', data: { ...row, documents: [], timeline: [] } });
  render(
    <VerificationDetailsDrawer
      attemptId={row.id}
      isOpen
      onActionComplete={actions.refresh}
      onClose={vi.fn()}
    />
  );

  fireEvent.click(await screen.findByRole('button', { name: 'reject drawer' }));
  const note = screen.getByRole('textbox', { name: 'labels.note' });
  expect(note).toBeRequired();
  expect(note).toHaveAccessibleDescription('dialogs.reject_description');
  expect(screen.getByRole('button', { name: 'actions.reject' })).toBeEnabled();
  fireEvent.change(note, { target: { value: 'Cancelled rejection' } });
  fireEvent.click(screen.getByRole('button', { name: 'actions.cancel' }));
  fireEvent.click(screen.getByRole('button', { name: 'approve drawer' }));

  const dialog = screen.getByRole('dialog');
  expect(within(dialog).getByText('Ana Doe')).toBeVisible();
  expect(within(dialog).getByText('€25.00')).toBeVisible();
  expect(actions.submit).not.toHaveBeenCalled();
  fireEvent.click(within(dialog).getByTestId('verification-drawer-confirm-approve'));

  await waitFor(() => expect(actions.error).toHaveBeenCalledWith('toasts.error'));
  expect(actions.submit).toHaveBeenCalledExactlyOnceWith({
    attemptId: row.id,
    decision: 'approve',
    observedVersion: row.observedVersion,
    note: undefined,
  });
  expect(actions.refresh).not.toHaveBeenCalled();
});

it('reports a denied approval without promising a save or clearing the branch queue', async () => {
  actions.submit.mockReset().mockResolvedValue({ success: false, code: 'FORBIDDEN' });
  render(
    <VerificationOpsCenterClient
      initialData={[createRequest()]}
      initialParams={params}
      viewerRole="branch_manager"
    />
  );

  fireEvent.click(screen.getByRole('button', { name: 'approve row' }));
  fireEvent.click(screen.getByTestId('verification-action-submit'));

  await waitFor(() => expect(actions.error).toHaveBeenCalledWith('toasts.error'));
  expect(actions.refresh).not.toHaveBeenCalled();
  expect(screen.getByRole('dialog')).toBeInTheDocument();
});

it('labels the queue refusal explicitly and describes its required reason', () => {
  const submit = vi.fn();
  render(
    <VerificationActionDialog
      open
      pendingDecision="reject"
      onOpenChange={vi.fn()}
      note="The receipt is incomplete."
      onNoteChange={vi.fn()}
      onSubmit={submit}
    />
  );

  const dialog = within(screen.getByRole('dialog'));
  const note = dialog.getByRole('textbox', { name: 'labels.note' });
  expect(note).toBeRequired();
  expect(note).toHaveAccessibleDescription('dialogs.reject_description');
  fireEvent.click(dialog.getByRole('button', { name: 'actions.reject' }));
  expect(submit).toHaveBeenCalledOnce();
});

it('keeps the drawer open while a decision is on its way and closes only its own payment', async () => {
  let finish!: (answer: unknown) => void;
  actions.submit.mockReset().mockReturnValueOnce(new Promise(resolve => (finish = resolve)));
  actions.details.mockImplementation((id: string) =>
    Promise.resolve({
      kind: 'ok',
      data: { ...createRequest(), id, documents: [], timeline: [] },
    })
  );
  const close = vi.fn();
  const drawer = (attemptId: string) => (
    <VerificationDetailsDrawer
      attemptId={attemptId}
      isOpen
      onActionComplete={actions.refresh}
      onClose={close}
    />
  );
  const view = render(drawer('payment-a'));
  fireEvent.click(await screen.findByRole('button', { name: 'reject drawer' }));
  fireEvent.change(screen.getByRole('textbox', { name: 'labels.note' }), {
    target: { value: 'No receipt' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'actions.reject' }));
  await waitFor(() => expect(actions.submit).toHaveBeenCalledOnce());
  fireEvent.click(screen.getByRole('button', { name: 'dismiss drawer' }));
  expect(close).not.toHaveBeenCalled();

  // The address can still lead to another payment, for example with the back button.
  view.rerender(drawer('payment-b'));
  fireEvent.click(await screen.findByRole('button', { name: 'reject drawer' }));
  expect(screen.getByRole('textbox', { name: 'labels.note' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'dismiss drawer' }));
  expect(close).toHaveBeenCalledOnce();
  finish({ success: true, data: {} });
  await waitFor(() => expect(actions.refresh).toHaveBeenCalledOnce());
  expect(close).toHaveBeenCalledOnce();
});
