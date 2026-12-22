import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import {
  check,
  confirm,
  deferred,
  eligible,
  failure,
  fields,
  file,
  imports,
  installScreenMocks,
  mocks,
  NS,
  ready,
  rejected,
} from './StaffMemberImport.test-support';
import { StaffMemberImport } from './StaffMemberImport';

installScreenMocks();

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

describe('a scope that hides the form', () => {
  it.each([
    ['a revoked assignment', () => imports({ entities: [] }), 'staff-import-no-assignment'],
    ['a refused list read', () => failure('NOT_FOUND'), 'staff-import-refused'],
  ])('forgets the chosen file after %s', async (_name, answer, shown) => {
    const user = await ready();
    await user.upload(screen.getByLabelText(`${NS}.file`), file());
    mocks.list.mockResolvedValueOnce(answer());
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    await screen.findByTestId(shown);
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    await user.click(await screen.findByTestId('staff-import-check'));
    expect(await screen.findByTestId('staff-import-no-file')).toBeInTheDocument();
    expect(mocks.preview).not.toHaveBeenCalled();
  });

  it('shows a pending retry, then a new alert with focus when it fails again', async () => {
    mocks.list.mockRejectedValueOnce(new Error('offline'));
    const user = userEvent.setup();
    render(<StaffMemberImport />);
    const first = await screen.findByTestId('staff-import-error');
    expect(within(first).getByRole('button')).not.toHaveFocus();
    const retry = deferred();
    mocks.list.mockReturnValueOnce(retry.promise);
    await user.click(within(first).getByRole('button'));
    expect(screen.getByTestId('staff-import-loading')).toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-error')).not.toBeInTheDocument();
    await act(async () => retry.resolve(failure('SERVICE_UNAVAILABLE')));
    const second = screen.getByTestId('staff-import-error');
    expect(second).not.toBe(first);
    expect(within(second).getByRole('button')).toHaveFocus();
  });
});

describe('a rejected predecessor', () => {
  const corrected = { ...rejected, correctable: false };
  const other = { ...rejected, listId: 'list-other' };
  async function choose(user: Awaited<ReturnType<typeof ready>>) {
    await user.selectOptions(screen.getByLabelText(`${NS}.correction`), 'list-rejected');
  }

  it('is used up by its recorded correction', async () => {
    mocks.list.mockResolvedValueOnce(imports({ submissions: [rejected] }));
    mocks.list.mockResolvedValue(imports({ submissions: [corrected] }));
    const user = await ready();
    await choose(user);
    await check(user);
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    await check(user, file('next.csv'));
    await screen.findByTestId('staff-import-eligible');
    expect(fields(mocks.submit.mock.calls[0][0])).toMatchObject({ predecessor: 'list-rejected' });
    expect(fields(mocks.preview.mock.calls[1][0])).not.toHaveProperty('predecessor');
  });

  it.each([
    ['corrected in another tab', [corrected, other]],
    ['no longer in the complete history', [other]],
  ])('is dropped once it is %s', async (_name, submissions) => {
    mocks.list.mockResolvedValueOnce(imports({ submissions: [rejected, other] }));
    mocks.list.mockResolvedValue(imports({ submissions }));
    const user = await ready();
    await choose(user);
    act(() => void globalThis.dispatchEvent(new Event('focus')));
    await waitFor(() => expect(screen.getByLabelText(`${NS}.correction`)).toHaveValue(''));
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    expect(fields(mocks.preview.mock.calls[0][0])).not.toHaveProperty('predecessor');
  });

  it('stays shown and sent while the history shows another page', async () => {
    mocks.list.mockResolvedValueOnce(imports({ submissions: [rejected], hasMore: true }));
    mocks.list.mockResolvedValue(imports({ submissions: [other] }));
    const user = await ready();
    await choose(user);
    await user.click(screen.getByRole('button', { name: `${NS}.history.next` }));
    await screen.findByText(`${NS}.history.page{"page":2}`);
    expect(screen.getByLabelText(`${NS}.correction`)).toHaveValue('list-rejected');
    await check(user);
    await screen.findByTestId('staff-import-eligible');
    expect(fields(mocks.preview.mock.calls[0][0])).toMatchObject({ predecessor: 'list-rejected' });
  });
});
