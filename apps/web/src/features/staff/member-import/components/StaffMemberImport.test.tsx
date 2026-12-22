import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  list: vi.fn(),
  preview: vi.fn(),
  submit: vi.fn(),
  outcome: vi.fn(),
}));
vi.mock('@/actions/member-import/staff', () => ({
  listStaffImports: mocks.list,
  previewAssignedImport: mocks.preview,
  submitMemberImport: mocks.submit,
  getStaffImportOutcome: mocks.outcome,
}));
vi.mock('next-intl', () => ({
  useLocale: () => 'sq',
  useTranslations: (namespace: string) => (key: string, values?: Record<string, unknown>) =>
    `${namespace}.${key}${values ? JSON.stringify(values) : ''}`,
}));

import { StaffMemberImport } from './StaffMemberImport';

const NS = 'sponsors.memberImportStaff';
const file = (name = 'list.csv', content = 'a,b') =>
  new File([content], name, { type: 'text/csv' });
const rejected = {
  listId: 'list-rejected',
  entity: 'entity-1',
  label: { kind: 'broker' },
  position: 1,
  total: 1,
  rowCount: 1,
  submittedAt: '2026-12-20T09:00:00.000Z',
  verifiedAt: '2026-12-20T09:00:00.000Z',
  recorded: 'submitted',
  current: 'rejected',
  correctable: true,
};
const imports = (patch = {}) => ({
  success: true,
  data: {
    entities: [{ id: 'entity-1', name: 'Entity' }],
    submissions: [],
    hasMore: false,
    ...patch,
  },
});
const eligible = (patch = {}) => ({
  success: true,
  data: {
    status: 'eligible',
    key: 'key-1',
    intent: 'intent-1',
    proof: 'proof-1',
    expiresAt: Date.now() + 600_000,
    groups: [{ position: 1, rowCount: 2, label: { kind: 'direct' } }],
    ...patch,
  },
});
const recorded = (current = 'pending') => ({
  success: true,
  data: { status: 'recorded', lists: [{ listId: 'list-1', recorded: 'submitted', current }] },
});
const failure = (code: string) => ({ success: false, error: 'x', code });
const fields = (form: FormData) =>
  Object.fromEntries([...form].filter(([name]) => name !== 'file')) as Record<string, string>;
function deferred() {
  let resolve!: (value: unknown) => void;
  const promise = new Promise(done => {
    resolve = done;
  });
  return { promise, resolve };
}

type User = ReturnType<typeof userEvent.setup>;
async function ready() {
  const user = userEvent.setup();
  render(<StaffMemberImport />);
  await screen.findByTestId('staff-member-import');
  return user;
}
async function check(user: User, upload = file()) {
  await user.upload(screen.getByLabelText(`${NS}.file`), upload);
  await user.click(screen.getByTestId('staff-import-check'));
}
async function confirm(user: User) {
  await user.click(await screen.findByRole('checkbox', { name: `${NS}.verify` }));
  await user.click(screen.getByTestId('staff-import-submit'));
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.list.mockResolvedValue(imports());
  mocks.preview.mockResolvedValue(eligible());
  mocks.submit.mockResolvedValue(recorded());
});
afterEach(() => vi.useRealTimers());

describe('assignment scope and history', () => {
  it('shows loading, then the assigned entity and an empty history', async () => {
    const answer = deferred();
    mocks.list.mockReturnValue(answer.promise);
    render(<StaffMemberImport />);
    expect(screen.getByTestId('staff-import-loading')).toBeInTheDocument();
    await act(async () => answer.resolve(imports()));
    expect(screen.getByLabelText(`${NS}.entity`)).toHaveValue('entity-1');
    expect(screen.getByTestId('staff-import-history-empty')).toBeInTheDocument();
  });

  it('shows no upload form without an assignment', async () => {
    mocks.list.mockResolvedValue(imports({ entities: [] }));
    await ready();
    expect(screen.getByTestId('staff-import-no-assignment')).toBeInTheDocument();
    expect(screen.queryByLabelText(`${NS}.file`)).not.toBeInTheDocument();
  });

  it.each([
    ['an error', () => mocks.list.mockRejectedValueOnce(new Error('network')), 'error'],
    ['a refusal', () => mocks.list.mockResolvedValueOnce(failure('NOT_FOUND')), 'refused'],
  ])('reports %s and can retry', async (_name, arrange, state) => {
    arrange();
    const user = userEvent.setup();
    render(<StaffMemberImport />);
    const alert = await screen.findByTestId(`staff-import-${state}`);
    await user.click(within(alert).getByRole('button', { name: `${NS}.retry` }));
    expect(await screen.findByTestId('staff-member-import')).toBeInTheDocument();
  });

  it('keeps the newest page when an older page answers late', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected], hasMore: true }));
    const user = await ready();
    const [late, latest] = [deferred(), deferred()];
    mocks.list.mockReturnValueOnce(late.promise).mockReturnValueOnce(latest.promise);
    await user.click(screen.getByRole('button', { name: `${NS}.history.next` }));
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    await act(async () =>
      latest.resolve(imports({ submissions: [{ ...rejected, current: 'revoked' }] }))
    );
    await act(async () =>
      late.resolve(imports({ submissions: [{ ...rejected, current: 'approved' }] }))
    );
    expect(screen.getByTestId('staff-import-history-row')).toHaveTextContent(
      `${NS}.status.revoked`
    );
  });
});

describe('preview', () => {
  it('asks for a file, and refuses an oversized one without sending it', async () => {
    const user = await ready();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(screen.getByTestId('staff-import-no-file')).toBeInTheDocument();
    await check(user, file('big.csv', 'x'.repeat(2 * 1024 * 1024 - 16 * 1024 + 1)));
    expect(
      await screen.findByText('sponsors.memberImportTemplate.errors.limit')
    ).toBeInTheDocument();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('shows cell-free diagnostics by physical line', async () => {
    mocks.preview.mockResolvedValue({
      success: true,
      data: {
        status: 'format',
        preview: {
          ok: false,
          lines: [{ line: 3, issues: [{ code: 'field', field: 'email' }, { code: 'expired' }] }],
        },
      },
    });
    const user = await ready();
    await check(user);
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('rowheader')).toHaveTextContent('3');
    expect(within(table).getAllByRole('listitem')).toHaveLength(2);
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
  });

  it('offers an own rejected list as predecessor and sends it with the request', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await user.selectOptions(screen.getByLabelText(`${NS}.correction`), 'list-rejected');
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    expect(fields(mocks.preview.mock.calls[0][0])).toEqual({
      mode: 'new',
      entity: 'entity-1',
      predecessor: 'list-rejected',
    });
  });

  it('drops a late preview after the file changed', async () => {
    const user = await ready();
    const late = deferred();
    mocks.preview.mockReturnValueOnce(late.promise);
    await check(user);
    await user.upload(screen.getByLabelText(`${NS}.file`), file('other.csv'));
    await act(async () => late.resolve(eligible()));
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-check'));
    expect(await screen.findByTestId('staff-import-eligible')).toBeInTheDocument();
  });

  it('invalidates a confirmed preview when its file or assignment changes', async () => {
    const user = await ready();
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    await user.upload(screen.getByLabelText(`${NS}.file`), file('next.csv'));
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-check'));
    await screen.findByTestId('staff-import-eligible');
    mocks.list.mockResolvedValue(imports({ entities: [] }));
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    expect(await screen.findByTestId('staff-import-no-assignment')).toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
  });

  it('blocks confirmation until the scope is refreshed after the tab regains focus', async () => {
    const user = await ready();
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    const refresh = deferred();
    mocks.list.mockReturnValueOnce(refresh.promise);
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    expect(screen.getByTestId('staff-import-submit')).toBeDisabled();
    await act(async () => refresh.resolve(imports()));
    expect(screen.getByTestId('staff-import-submit')).toBeEnabled();
    mocks.list.mockResolvedValueOnce(failure('SERVICE_UNAVAILABLE'));
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    expect(await screen.findByTestId('staff-import-uncertain')).toBeInTheDocument();
    expect(screen.getByTestId('staff-import-submit')).toBeDisabled();
  });
});

describe('submission and recovery', () => {
  it('needs the self-verification, submits once and focuses the recorded result', async () => {
    const user = await ready();
    await check(user);
    expect(await screen.findByTestId('staff-import-submit')).toBeDisabled();
    const answer = deferred();
    mocks.submit.mockReturnValue(answer.promise);
    await user.click(screen.getByRole('checkbox'));
    const button = screen.getByTestId('staff-import-submit');
    fireEvent.click(button);
    fireEvent.click(button);
    expect(screen.getByLabelText(`${NS}.file`)).toBeDisabled();
    await act(async () => answer.resolve(recorded()));
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(fields(mocks.submit.mock.calls[0][0])).toEqual({
      entity: 'entity-1',
      key: 'key-1',
      intent: 'intent-1',
      proof: 'proof-1',
      verified: 'yes',
    });
    const panel = screen.getByTestId('staff-import-result-recorded');
    expect(within(panel).getByRole('heading')).toHaveFocus();
    expect(within(panel).queryByRole('button')).not.toBeInTheDocument();
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it('checks the outcome first after a lost answer, then renews and confirms again', async () => {
    mocks.submit.mockRejectedValueOnce(new Error('connection lost'));
    mocks.outcome.mockResolvedValue({ success: true, data: { status: 'unknown' } });
    const user = await ready();
    await check(user);
    await confirm(user);
    const unknown = await screen.findByTestId('staff-import-result-unknown');
    expect(within(unknown).queryByTestId('staff-import-renew')).not.toBeInTheDocument();
    await user.click(within(unknown).getByTestId('staff-import-check-outcome'));
    const open = await screen.findByTestId('staff-import-result-stillUnknown');
    expect(fields(mocks.outcome.mock.calls[0][0])).toEqual({
      entity: 'entity-1',
      key: 'key-1',
      intent: 'intent-1',
    });

    mocks.preview.mockResolvedValueOnce(eligible({ proof: 'proof-2' }));
    await user.click(within(open).getByTestId('staff-import-renew'));
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
    expect(fields(mocks.preview.mock.calls[1][0])).toEqual({
      mode: 'renew',
      entity: 'entity-1',
      key: 'key-1',
      intent: 'intent-1',
    });
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    expect(fields(mocks.submit.mock.calls[1][0])).toMatchObject({ key: 'key-1', proof: 'proof-2' });
  });

  it('shows the recorded effect with the current status when the outcome is found', async () => {
    mocks.submit.mockResolvedValueOnce(failure('IMPORT_OUTCOME_UNKNOWN'));
    mocks.outcome.mockResolvedValue(recorded('revoked'));
    const user = await ready();
    await check(user);
    await confirm(user);
    await user.click(await screen.findByTestId('staff-import-check-outcome'));
    const panel = await screen.findByTestId('staff-import-result-recorded');
    expect(within(panel).getByRole('listitem')).toHaveTextContent(`${NS}.status.revoked`);
  });

  it('keeps an open attempt open when renewal itself is unavailable', async () => {
    mocks.submit.mockRejectedValueOnce(new Error('connection lost'));
    mocks.outcome.mockRejectedValue(new Error('offline'));
    const user = await ready();
    await check(user);
    await confirm(user);
    await user.click(await screen.findByTestId('staff-import-check-outcome'));
    await screen.findByTestId('staff-import-result-stillUnknown');
    mocks.preview.mockResolvedValueOnce(failure('SERVICE_UNAVAILABLE'));
    await user.click(screen.getByTestId('staff-import-renew'));
    expect(await screen.findByTestId('staff-import-result-stillUnknown')).toBeInTheDocument();
  });

  it('keeps the first attempt unconfirmed when a renewed submission is unavailable', async () => {
    mocks.submit
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce(failure('SERVICE_UNAVAILABLE'));
    mocks.outcome.mockResolvedValue({ success: true, data: { status: 'unknown' } });
    const user = await ready();
    await check(user);
    await confirm(user);
    await user.click(await screen.findByTestId('staff-import-check-outcome'));
    await screen.findByTestId('staff-import-result-stillUnknown');
    await user.click(screen.getByTestId('staff-import-renew'));
    await confirm(user);
    expect(await screen.findByTestId('staff-import-result-stillUnknown')).toBeInTheDocument();
  });

  it.each([
    ['IMPORT_PROOF_STALE', 'stale'],
    ['IMPORT_CONFLICT', 'conflict'],
    ['NOT_FOUND', 'refused'],
    ['SERVICE_UNAVAILABLE', 'unavailable'],
    ['VALIDATION_ERROR', 'invalid'],
    ['INTERNAL_SERVER_ERROR', 'unknown'],
  ])('shows %s as %s', async (code, shown) => {
    mocks.submit.mockResolvedValue(failure(code));
    const user = await ready();
    await check(user);
    await confirm(user);
    expect(await screen.findByTestId(`staff-import-result-${shown}`)).toBeInTheDocument();
  });

  it('expires a preview in place and offers renewal only', async () => {
    mocks.preview.mockResolvedValueOnce(eligible({ expiresAt: Date.now() + 150 }));
    const user = await ready();
    await check(user);
    const stale = await screen.findByTestId('staff-import-result-stale');
    expect(within(stale).getByTestId('staff-import-renew')).toBeInTheDocument();
    expect(within(stale).queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    expect(mocks.submit).not.toHaveBeenCalled();
  });

  it('ignores an answer that arrives after a user or role change remounts the screen', async () => {
    const user = userEvent.setup();
    const view = render(<StaffMemberImport key="user-1:staff" />);
    await screen.findByTestId('staff-member-import');
    await check(user);
    const late = deferred();
    mocks.submit.mockReturnValue(late.promise);
    await confirm(user);
    view.rerender(<StaffMemberImport key="user-2:staff" />);
    await screen.findByTestId('staff-member-import');
    const reads = mocks.list.mock.calls.length;
    await act(async () => late.resolve(recorded()));
    expect(screen.queryByTestId('staff-import-result-recorded')).not.toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledTimes(reads);
  });
});
