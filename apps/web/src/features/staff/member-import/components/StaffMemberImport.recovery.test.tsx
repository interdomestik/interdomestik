import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  clickStaffControl,
  check,
  confirm,
  copy,
  deferred,
  eligible,
  failure,
  fields,
  file,
  formatErrors,
  imports,
  installScreenMocks,
  lose,
  mocks,
  ready,
  recorded,
  renew,
  turnPage,
  settle,
  submission,
} from './StaffMemberImport.test-support';

installScreenMocks();

const original = { entity: 'entity-1', key: 'key-1', intent: 'intent-1' };

describe('submission', () => {
  it('needs the self-verification, submits once and focuses the recorded result', async () => {
    const user = await ready();
    await check(user);
    const button = await screen.findByTestId('staff-import-submit');
    expect(button).toBeDisabled();
    expect(screen.getByTestId('staff-import-eligible')).toHaveTextContent(copy.eligible.nothing);
    const answer = deferred();
    mocks.submit.mockReturnValue(answer.promise);
    await user.click(screen.getByRole('checkbox', { name: copy.verify }));
    fireEvent.click(button);
    fireEvent.click(button);
    expect(await screen.findByRole('heading', { name: copy.submitting })).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(copy.submitting);
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await settle(answer, recorded());
    expect(mocks.submit).toHaveBeenCalledOnce();
    expect(fields(mocks.submit.mock.calls[0][1])).toEqual({
      ...original,
      proof: 'proof-1',
      verified: 'yes',
    });
    const card = screen.getByTestId('staff-import-result-recorded');
    expect(within(card).getByRole('heading')).toHaveFocus();
    expect(card).toHaveTextContent(copy.noActivation);
    expect(screen.getByRole('status')).toHaveTextContent(copy.status.pending);
    await waitFor(() => expect(mocks.list).toHaveBeenCalledTimes(2));
  });

  it.each([
    ['pending', 'info'],
    ['approved', 'success'],
    ['rejected', 'warning'],
    ['revoked', 'warning'],
  ] as const)('shows a recorded list that is %s in words, with the %s tone', async (now, tone) => {
    mocks.submit.mockResolvedValue(recorded(now));
    const user = await ready();
    await check(user);
    mocks.list.mockResolvedValue(imports({ submissions: [submission('list-1', now)] }));
    await confirm(user);
    const card = await screen.findByTestId('staff-import-result-recorded');
    expect(card).toHaveAttribute('data-tone', tone);
    expect(card).toHaveTextContent(copy.status[now]);
    expect(card.textContent?.includes(copy.rejectedHelp)).toBe(now === 'rejected');
  });

  it('starts another list from a result without its file or attempt', async () => {
    const user = await ready();
    await check(user);
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await confirm(user);
    await clickStaffControl(user, 'staff-import-check-another');
    expect(screen.getByLabelText(copy.file)).toBeInTheDocument();
    expect(screen.queryByTestId('staff-import-chosen-file')).not.toBeInTheDocument();
  });

  it.each([
    ['IMPORT_PROOF_STALE', 'stale', true],
    ['SERVICE_UNAVAILABLE', 'unavailable', true],
    ['IMPORT_CONFLICT', 'conflict', false],
    ['NOT_FOUND', 'refused', true],
    ['VALIDATION_ERROR', 'invalid', false],
  ])('shows a first submission refused with %s as %s', async (code, shown, kept) => {
    mocks.submit.mockResolvedValue(failure(code));
    const user = await ready();
    await check(user);
    await confirm(user);
    expect(await screen.findByTestId(`staff-import-result-${shown}`)).toBeVisible();
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    // Nothing is renewed: the file is checked again, or another one is chosen.
    expect(screen.queryByTestId('staff-import-renew')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-check')).toBeEnabled();
    expect(screen.queryAllByTestId('staff-import-chosen-file')).toHaveLength(kept ? 1 : 0);
  });

  it('ends an expired preview, announces it, and offers a new check of the file', async () => {
    mocks.preview.mockResolvedValueOnce(eligible({ expiresAt: Date.now() + 300 }));
    const user = await ready();
    await check(user);
    const card = await screen.findByTestId('staff-import-result-stale');
    expect(card).toHaveTextContent(copy.result.stale.text);
    expect(screen.queryByTestId('staff-import-submit')).not.toBeInTheDocument();
    expect(screen.getByTestId('staff-import-chosen-file')).toHaveTextContent('list.csv');
    expect(screen.getByTestId('staff-import-check')).toBeEnabled();
    expect(screen.queryByTestId('staff-import-check-outcome')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(copy.result.stale.title);
    expect(mocks.submit).not.toHaveBeenCalled();
  });
});

describe('recovery', () => {
  it('checks the outcome first, then renews and confirms the same request again', async () => {
    const user = await ready();
    await lose(user);
    expect(screen.queryByTestId('staff-import-renew')).not.toBeInTheDocument();
    mocks.preview.mockResolvedValueOnce(eligible({ proof: 'proof-2' }));
    await renew(user);
    expect(fields(mocks.outcome.mock.calls[0][1])).toEqual(original);
    const card = await screen.findByTestId('staff-import-eligible');
    expect(card).toHaveTextContent(copy.reconfirm.text);
    expect(within(card).getByRole('checkbox')).not.toBeChecked();
    expect(within(card).getByTestId('staff-import-check-outcome')).toBeEnabled();
    expect(fields(mocks.preview.mock.calls[1][1])).toEqual({ mode: 'renew', ...original });
    mocks.list.mockResolvedValue(imports({ submissions: [submission()] }));
    await confirm(user);
    await screen.findByTestId('staff-import-result-recorded');
    expect(fields(mocks.submit.mock.calls[1][1])).toMatchObject({ key: 'key-1', proof: 'proof-2' });
  });

  it('sends its own copy of the file, not the file on disk', async () => {
    const user = await ready();
    const disk = file();
    await lose(user, disk);
    // The file on disk was moved or changed after the check: it cannot be read any more.
    for (const read of ['text', 'arrayBuffer'] as const) {
      vi.spyOn(disk, read).mockRejectedValue(new DOMException('gone', 'NotReadableError'));
    }
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    const [checked, asked] = [mocks.preview, mocks.outcome].map(
      mock => (mock.mock.calls[0][1] as FormData).get('file') as File
    );
    expect(await asked.text()).toBe('a,b');
    expect(await checked.text()).toBe('a,b');
  });

  it('shows the recorded effect with its current status when the outcome is found', async () => {
    const user = await ready();
    await lose(user);
    mocks.outcome.mockResolvedValueOnce(recorded('revoked'));
    mocks.list.mockResolvedValue(imports({ submissions: [submission('list-1', 'revoked')] }));
    await user.click(screen.getByTestId('staff-import-check-outcome'));
    expect(await screen.findByTestId('staff-import-result-recorded')).toHaveTextContent(
      copy.status.revoked
    );
  });

  it('shows format errors of a renewal beside the open attempt', async () => {
    const user = await ready();
    await lose(user);
    mocks.preview.mockResolvedValueOnce(formatErrors([{ line: 2, issues: [{ code: 'expired' }] }]));
    await renew(user);
    const card = await screen.findByTestId('staff-import-result-stillUnknown');
    await waitFor(() => expect(card).toHaveTextContent(copy.note.renewalInvalid));
    expect(within(card).getByTestId('staff-import-issue-line')).toHaveTextContent('2');
  });

  it('is left only after a second, explained step', async () => {
    const user = await ready();
    await lose(user);
    const other = screen.getByTestId('staff-import-choose-other');
    await user.click(other);
    expect(other).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText(copy.abandon.text)).toBeVisible();
    expect(screen.queryByLabelText(copy.file)).not.toBeInTheDocument();
    await user.click(screen.getByTestId('staff-import-leave'));
    expect(await screen.findByLabelText(copy.file)).toBeInTheDocument();
  });

  // B3 of R-02: the card without an assignment replaced the open submission and ended its duty.
  it('stays open when the assignment ends meanwhile, and says that it may be recorded', async () => {
    const user = await ready();
    await lose(user);
    await turnPage(imports({ entities: [] }));
    expect(screen.queryByTestId('staff-import-no-assignment')).not.toBeInTheDocument();
    const card = screen.getByTestId('staff-import-result-unknown');
    expect(card).toHaveTextContent(copy.note.openDropped);
    expect(within(card).getByTestId('staff-import-check-outcome')).toBeEnabled();
  });
});
