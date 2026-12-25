import { screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  copy,
  draftOf,
  field,
  form,
  found,
  mocks,
  nothing,
  receivedHref,
  write,
} from './_support-handoff-form.test-support';

describe('message to the office after a lost answer', () => {
  beforeEach(() => mocks.create.mockRejectedValueOnce(new TypeError('Failed to fetch')));

  it('offers no second sending before the office was asked, and finds the message', async () => {
    mocks.ofDraft.mockResolvedValue(found);
    form();
    const user = await write();
    expect(await screen.findByTestId('member-support-handoff-unknown')).toHaveTextContent(
      copy.unknown
    );
    expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
    expect(field('message')).toHaveValue(' Is the sensor missing? ');
    await user.click(field('check'));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
    expect(mocks.create).toHaveBeenCalledOnce();
    // Asked by the id of this draft only: a later message or the same words elsewhere are no answer.
    expect(mocks.ofDraft).toHaveBeenCalledExactlyOnceWith({
      operationId: draftOf(0).operationId,
    });
  });

  it('sends the very same message under the same id when nothing is stored', async () => {
    mocks.ofDraft.mockResolvedValue(nothing);
    form();
    const user = await write();
    await user.click(await screen.findByTestId('member-support-handoff-check'));
    expect(await screen.findByTestId('member-support-handoff-notArrived')).toHaveTextContent(
      copy.notArrived
    );
    expect(mocks.replace).not.toHaveBeenCalled();
    // The first sending may still be on its way: what belongs to the id cannot change any more.
    expect(field('message')).toHaveAttribute('readonly');
    expect(field('claim')).toBeDisabled();
    await user.click(screen.getByRole('button', { name: copy.retry }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.create.mock.calls[1]).toEqual(mocks.create.mock.calls[0]);
  });

  it('opens what is stored when the id was used after all', async () => {
    mocks.ofDraft.mockResolvedValueOnce(nothing).mockResolvedValueOnce(found);
    form();
    const user = await write();
    await user.click(await screen.findByTestId('member-support-handoff-check'));
    mocks.create.mockResolvedValueOnce({ success: false, error: 'x', code: 'CONFLICT' });
    await user.click(await screen.findByRole('button', { name: copy.retry }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
  });

  it.each([
    ['UNAUTHORIZED', 'unknown'],
    ['FORBIDDEN', 'unknown'],
    ['INTERNAL_SERVER_ERROR', 'unknown'],
    ['VALIDATION_ERROR', 'refused'],
  ])('reads the later answer %s as %s', async (code, notice) => {
    mocks.ofDraft.mockResolvedValue(nothing);
    form();
    const user = await write();
    await user.click(await screen.findByTestId('member-support-handoff-check'));
    mocks.create.mockResolvedValueOnce({ success: false, error: code, code });
    await user.click(await screen.findByRole('button', { name: copy.retry }));
    expect(await screen.findByTestId(`member-support-handoff-${notice}`)).toBeVisible();
    expect(screen.queryByText(copy.signedOut)).not.toBeInTheDocument();
  });

  it('takes nothing from the messages of another account', async () => {
    mocks.ofDraft.mockResolvedValue({
      success: true,
      data: { readFor: 'member-2', receipt: null },
    });
    form();
    const user = await write();
    await user.click(await screen.findByTestId('member-support-handoff-check'));
    await waitFor(() => expect(mocks.ofDraft).toHaveBeenCalledOnce());
    expect(await screen.findByTestId('member-support-handoff-check')).toBeEnabled();
    expect(screen.getByTestId('member-support-handoff-unknown')).toBeVisible();
    expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
  });

  it.each(['an answer', 'no answer'])(
    'offers the sign-in and no second sending when the check has no session (%s)',
    async kind => {
      if (kind === 'an answer') {
        mocks.ofDraft.mockResolvedValue({ success: false, error: 'x', code: 'UNAUTHORIZED' });
      } else mocks.ofDraft.mockRejectedValue(new TypeError('Failed to fetch'));
      form();
      const user = await write();
      await screen.findByTestId('member-support-handoff-check');
      mocks.ended.mockResolvedValue(true);
      await user.click(field('check'));
      expect(await screen.findByRole('link', { name: copy.signIn })).toBeVisible();
      expect(screen.getByRole('alert')).toHaveTextContent(copy.unknown);
      expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
    }
  );

  it('offers the sign-in, and never says "not sent", when the session has ended too', async () => {
    mocks.ended.mockResolvedValue(true);
    form();
    await write();
    expect(await screen.findByRole('link', { name: copy.signIn })).toBeVisible();
    expect(screen.getByRole('alert')).toHaveTextContent(copy.unknown);
    expect(screen.queryByText(copy.signedOut)).not.toBeInTheDocument();
    expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
    expect(field('message')).toHaveValue(' Is the sensor missing? ');
  });

  it('still does not know when the check has no answer either', async () => {
    mocks.ofDraft.mockRejectedValue(new TypeError('Failed to fetch'));
    form();
    const user = await write();
    await user.click(await screen.findByTestId('member-support-handoff-check'));
    await waitFor(() => expect(mocks.ofDraft).toHaveBeenCalledOnce());
    expect(await screen.findByTestId('member-support-handoff-unknown')).toBeVisible();
    expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
  });
});
