import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  clickStaffControl,
  check,
  confirm,
  copy,
  deferred,
  eligible,
  failure,
  file,
  imports,
  installScreenMocks,
  lose,
  mocks,
  ready,
  rejected,
  renew,
  turnPage,
  settle,
  submission,
} from './StaffMemberImport.test-support';

// The faults of the second R-02. Every case was red on c8f7f4050. After a resume, a refusal or a
// changed session nothing earlier is shown or usable until a fresh answer confirms exactly it.
installScreenMocks();

const announced = () => screen.getByRole('status');
const picker = () => screen.getByLabelText<HTMLInputElement>(copy.file);

describe('B1: one reset for a changed session', () => {
  it('clears the native file input with the reducer, the focus and the live region', async () => {
    const user = await ready();
    await user.upload(picker(), file('synthetic-A.csv'));
    expect(picker().files).toHaveLength(1);
    await turnPage(imports({ viewer: 'viewer-2' }));
    expect(picker().files).toHaveLength(0);
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: copy.choose.title })).toHaveFocus();
    expect(announced()).toHaveTextContent(copy.note.sessionChanged);
  });

  it('shows the next session no file or note from before a refused history', async () => {
    const user = await ready();
    await check(user, file('checked-A.csv'));
    await screen.findByTestId('staff-import-eligible');
    await turnPage(imports());
    const field = picker();
    await turnPage(failure('UNAUTHORIZED'));
    // The dialog of the replaced field was still open.
    fireEvent.change(field, { target: { files: [file('late-A.csv')] } });
    const second = imports({ viewer: 'viewer-2' });
    mocks.list.mockResolvedValue(second);
    await turnPage(second);
    await screen.findByTestId('staff-import-choose');
    expect(document.body).not.toHaveTextContent('-A.csv');
    expect(document.body).not.toHaveTextContent(copy.note.checkCleared);
    expect(announced()).toHaveTextContent(copy.note.sessionChanged);
    // The account menu still shows the earlier session.
    expect(mocks.refreshShell).toHaveBeenCalledOnce();
  });

  it.each([
    ['before', false],
    ['after', true],
  ])(
    'takes no file from a dialog of the earlier session, %s the new list',
    async (_when, listed) => {
      await ready();
      const field = picker();
      const second = imports({ viewer: 'viewer-2' });
      const answer = deferred();
      mocks.list.mockResolvedValueOnce(second).mockReturnValueOnce(answer.promise);
      const page = turnPage();
      await waitFor(() => expect(mocks.refreshShell).toHaveBeenCalledOnce());
      if (listed) await settle(answer, second);
      // The browser reports to the field whose dialog it was.
      fireEvent.change(field, { target: { files: [file('late-A.csv')] } });
      if (!listed) await settle(answer, second);
      await page;
      await screen.findByTestId('staff-import-choose');
      expect(document.body).not.toHaveTextContent('late-A.csv');
      expect(announced()).toHaveTextContent(copy.note.sessionChanged);
    }
  );

  it('clears it as well when only the chosen entity has ended', async () => {
    const user = await ready();
    await user.upload(picker(), file('synthetic-A.csv'));
    await turnPage(imports({ entities: [{ id: 'entity-2', name: 'Other' }] }));
    expect(picker().files).toHaveLength(0);
  });
});

describe('B3: a checked preview after a page change', () => {
  it('is cleared, and only a new check by the person brings the groups back', async () => {
    const user = await ready();
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    // The assignment behind the group ended; another one keeps the entity in the list.
    await turnPage(imports());
    expect(screen.queryByTestId('staff-import-eligible')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('list.csv');
    expect(announced()).toHaveTextContent(copy.note.checkCleared);
    // A return uploads nothing.
    expect(mocks.preview).toHaveBeenCalledOnce();
    mocks.preview.mockResolvedValueOnce(failure('IMPORT_CONFLICT'));
    await clickStaffControl(user, 'staff-import-check');
    expect(await screen.findByTestId('staff-import-result-conflict')).toBeVisible();
    expect(announced()).toHaveTextContent(copy.result.conflict.title);
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
  });

  it('starts its self-verification again with the new check', async () => {
    const user = await ready();
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    await turnPage(imports());
    await clickStaffControl(user, 'staff-import-check');
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
    expect(screen.getByTestId('staff-import-submit')).toBeDisabled();
  });

  it('is not restored for a correction that the fresh page does not show', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await clickStaffControl(user, 'staff-import-correct');
    await check(user);
    await user.click(await screen.findByRole('checkbox'));
    await turnPage(imports({ submissions: [submission('list-newer')], hasMore: true }));
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(announced()).toHaveTextContent('could not be confirmed');
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe('B4: a refusal', () => {
  it('removes file, entity and history until the scope is read again', async () => {
    mocks.list.mockResolvedValue(imports({ submissions: [rejected] }));
    const user = await ready();
    await check(user);
    mocks.submit.mockResolvedValueOnce(failure('UNAUTHORIZED'));
    mocks.list.mockResolvedValue(failure('SERVICE_UNAVAILABLE'));
    await confirm(user);
    const retry = await screen.findByTestId('staff-import-error');
    expect(document.body).not.toHaveTextContent('list.csv');
    expect(document.body).not.toHaveTextContent('Entity');
    expect(screen.queryByTestId('staff-import-history-row')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: copy.correct })).not.toBeInTheDocument();
    mocks.list.mockResolvedValue(imports());
    await user.click(within(retry).getByRole('button', { name: copy.retry }));
    expect(await screen.findByTestId('staff-import-result-refused')).toBeVisible();
  });
});

describe('an unresolved submission after a page change', () => {
  it('has its outcome checked again before its renewed proof can be used', async () => {
    const user = await ready();
    await lose(user);
    await renew(user);
    await screen.findByTestId('staff-import-eligible');
    await turnPage(imports());
    expect(await screen.findByTestId('staff-import-result-unknown')).toBeVisible();
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-renew')).not.toBeInTheDocument();
    expect(document.body).not.toHaveTextContent('list.csv');
    expect(announced()).toHaveTextContent(copy.result.unknown.title);
    // The person asks; the return itself does not upload the sheet again.
    expect(mocks.outcome).toHaveBeenCalledOnce();
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    expect(await screen.findByTestId('staff-import-renew')).toBeEnabled();
    expect(mocks.submit).toHaveBeenCalledOnce();
  });

  it('announces that its renewed proof expired', async () => {
    const user = await ready();
    await lose(user);
    const preview = deferred();
    mocks.preview.mockReturnValueOnce(preview.promise);
    await renew(user);

    vi.useFakeTimers({ toFake: ['Date', 'setTimeout', 'clearTimeout'] });
    try {
      await settle(preview, eligible({ expiresAt: Date.now() + 300 }));
      expect(screen.getByTestId('staff-import-eligible')).toBeVisible();
      await act(() => vi.advanceTimersByTimeAsync(300));
      expect(screen.getByTestId('staff-import-result-stillUnknown')).toBeVisible();
      expect(announced()).toHaveTextContent('has expired');
      expect(announced()).not.toHaveTextContent('Nothing was submitted');
    } finally {
      vi.useRealTimers();
    }
  });
});
