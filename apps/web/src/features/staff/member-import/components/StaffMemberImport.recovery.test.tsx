import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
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
  installScreenMocks,
  mocks,
  NS,
  ready,
  recorded,
  settle,
} from './StaffMemberImport.test-support';
import { StaffMemberImport } from './StaffMemberImport';

installScreenMocks();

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
    await settle(answer, recorded());
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(fields(mocks.submit.mock.calls[0][1])).toEqual({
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
    expect(fields(mocks.outcome.mock.calls[0][1])).toEqual({
      entity: 'entity-1',
      key: 'key-1',
      intent: 'intent-1',
    });

    mocks.preview.mockResolvedValueOnce(eligible({ proof: 'proof-2' }));
    await user.click(within(open).getByTestId('staff-import-renew'));
    expect(await screen.findByRole('checkbox')).not.toBeChecked();
    expect(fields(mocks.preview.mock.calls[1][1])).toEqual({
      mode: 'renew',
      entity: 'entity-1',
      key: 'key-1',
      intent: 'intent-1',
    });
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    expect(fields(mocks.submit.mock.calls[1][1])).toMatchObject({ key: 'key-1', proof: 'proof-2' });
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
    await settle(late, recorded());
    expect(screen.queryByTestId('staff-import-result-recorded')).not.toBeInTheDocument();
    expect(mocks.list).toHaveBeenCalledTimes(reads);
  });
});

describe('an unconfirmed dispatch', () => {
  async function lose() {
    mocks.submit.mockRejectedValueOnce(new Error('connection lost'));
    mocks.outcome.mockResolvedValue({ success: true, data: { status: 'unknown' } });
    const user = await ready();
    await check(user);
    await confirm(user);
    await screen.findByTestId('staff-import-result-unknown');
    return user;
  }
  async function reopen(user: Awaited<ReturnType<typeof ready>>, expiresAt?: number) {
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    await screen.findByTestId('staff-import-result-stillUnknown');
    if (expiresAt) mocks.preview.mockResolvedValueOnce(eligible({ expiresAt }));
    await user.click(screen.getByTestId('staff-import-renew'));
  }
  function stillOpen() {
    const panel = screen.getByTestId('staff-import-result-stillUnknown');
    expect(within(panel).getByTestId('staff-import-check-outcome')).toBeInTheDocument();
    expect(within(panel).getByTestId('staff-import-renew')).toBeInTheDocument();
  }

  it('cannot be replaced by a new check of the same selection', async () => {
    const user = await lose();
    mocks.preview.mockClear().mockRejectedValue(new Error('offline'));
    const button = screen.getByTestId('staff-import-check');
    expect(button).toBeDisabled();
    fireEvent.submit(button.closest('form')!);
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(screen.getByTestId('staff-import-check-outcome')).toBeInTheDocument();
    // Choosing another file deliberately starts a new request, so nobody is trapped.
    await user.upload(screen.getByLabelText(`${NS}.file`), file('other.csv'));
    expect(screen.getByTestId('staff-import-check')).toBeEnabled();
  });

  it('cannot be replaced by a new check while its renewed preview waits', async () => {
    const user = await lose();
    await reopen(user);
    await screen.findByTestId('staff-import-eligible');
    mocks.preview.mockClear().mockRejectedValue(new Error('offline'));
    const button = screen.getByTestId('staff-import-check');
    expect(button).toBeDisabled();
    fireEvent.submit(button.closest('form')!);
    expect(mocks.preview).not.toHaveBeenCalled();
    expect(screen.getByTestId('staff-import-eligible')).toBeInTheDocument();
  });

  it('stays open when its renewed preview expires', async () => {
    const user = await lose();
    await reopen(user, Date.now() + 150);
    await screen.findByTestId('staff-import-result-stillUnknown', {}, { timeout: 2_000 });
    expect(screen.queryByTestId('staff-import-result-stale')).not.toBeInTheDocument();
    stillOpen();
  });

  it.each(['SERVICE_UNAVAILABLE', 'IMPORT_PROOF_STALE'])(
    'stays open when its renewed submission answers %s',
    async code => {
      const user = await lose();
      await reopen(user);
      mocks.submit.mockResolvedValueOnce(failure(code));
      await confirm(user);
      await screen.findByTestId('staff-import-result-stillUnknown');
      stillOpen();
    }
  );
});
