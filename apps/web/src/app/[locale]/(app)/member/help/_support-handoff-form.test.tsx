import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Activity } from 'react';
import { describe, expect, it } from 'vitest';
import {
  copy,
  draftOf,
  element,
  field,
  form,
  mocks,
  receivedHref,
  write,
} from './_support-handoff-form.test-support';

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;

describe('MemberSupportHandoffForm', () => {
  it('renders tenant-safe submission fields without ownership inputs', () => {
    form({ claimId: 'claim-1' });
    expect(field('subject')).toHaveAttribute('name', 'subject');
    expect(field('message')).toHaveAttribute('name', 'message');
    expect(field('claim')).toHaveValue('claim-1');
    expect(document.querySelector('input[name="sourceClaimId"]')).toHaveValue('claim-1');
    expect(document.querySelector('[name="tenantId"],[name="memberId"]')).toBeNull();
  });

  it('opens the confirmation of the stored message after the answer', async () => {
    form();
    await write();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
  });

  it('sends once for a double click', async () => {
    form();
    const user = userEvent.setup();
    await user.type(field('subject'), 'Offer');
    await user.type(field('message'), 'Is the sensor missing?');
    act(() => {
      field('submit').click();
      field('submit').click();
    });
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    expect(mocks.create).toHaveBeenCalledOnce();
  });

  it('stays closed after the answer until the confirmation has replaced it', async () => {
    form();
    await write();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    // The way to the confirmation is still open: router.replace has not drawn the next page.
    fireEvent.submit(field('form'));
    await act(() => Promise.resolve());
    expect(mocks.create).toHaveBeenCalledOnce();
    expect(field('message')).toHaveAttribute('readonly');
    expect(field('claim')).toBeDisabled();
  });

  it('begins a new draft when the router shows the sent page again', async () => {
    const kept = (mode: 'hidden' | 'visible') => <Activity mode={mode}>{element()}</Activity>;
    const { rerender } = render(kept('visible'));
    await write();
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
    rerender(kept('hidden'));
    rerender(kept('visible'));
    await waitFor(() => expect(field('message')).toHaveValue(''));
    expect(field('submit')).toBeEnabled();
    expect(mocks.replace).toHaveBeenCalledOnce();
    await write();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(draftOf(1).operationId).not.toBe(draftOf(0).operationId);
  });

  it('opens the confirmation on the return when the answer came to a page that was left', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.create.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    const kept = (mode: 'hidden' | 'visible') => <Activity mode={mode}>{element()}</Activity>;
    const { rerender } = render(kept('visible'));
    await write();
    rerender(kept('hidden'));
    await act(async () => {
      answer({ success: true, data: { id: 'handoff-new' } });
      await Promise.resolve();
    });
    expect(mocks.replace).not.toHaveBeenCalled();
    rerender(kept('visible'));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledExactlyOnceWith(receivedHref));
  });

  it('drops the draft of one account when the page becomes the page of another', async () => {
    const { rerender } = form();
    await userEvent.type(field('message'), 'Written by the first member');
    rerender(element());
    expect(field('message')).toHaveValue('Written by the first member');
    rerender(element({ memberId: 'member-2' }));
    expect(field('message')).toHaveValue('');
    await write();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create.mock.calls[0]![0]).toMatchObject({
      message: ' Is the sensor missing? ',
      writtenAs: 'member-2',
    });
  });

  it('does not lead another account to the answer of a dropped draft', async () => {
    let answer: (value: unknown) => void = () => undefined;
    mocks.create.mockReturnValueOnce(new Promise(resolve => (answer = resolve)));
    const { rerender } = form();
    await write();
    rerender(element({ memberId: 'member-2' }));
    await act(async () => {
      answer({ success: true, data: { id: 'handoff-new' } });
      await Promise.resolve();
    });
    expect(mocks.replace).not.toHaveBeenCalled();
  });

  it('gives the draft of another case its own id', async () => {
    mocks.create.mockResolvedValue({ success: false, error: 'x', code: 'VALIDATION_ERROR' });
    const { rerender } = form();
    await write();
    await screen.findByTestId('member-support-handoff-refused');
    rerender(element({ claimId: 'claim-1' }));
    await write();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledTimes(2));
    expect(draftOf(1).operationId).not.toBe(draftOf(0).operationId);
  });

  it('asks for more text before anything is sent', async () => {
    form();
    await write('Hi');
    expect(screen.getByRole('alert')).toHaveTextContent(copy.tooShort);
    expect(field('message')).toHaveFocus();
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([
    ['VALIDATION_ERROR', 'refused'],
    ['UNAUTHORIZED', 'signedOut'],
  ] as const)('keeps the text after the answer %s', async (code, notice) => {
    mocks.create.mockResolvedValueOnce({ success: false, error: code, code });
    form();
    const user = await write();
    expect(await screen.findByTestId(`member-support-handoff-${notice}`)).toHaveTextContent(
      copy[notice]
    );
    expect(field('message')).toHaveValue(' Is the sensor missing? ');
    await user.click(screen.getByRole('button', { name: copy.retry }));
    await waitFor(() => expect(mocks.replace).toHaveBeenCalledOnce());
  });

  it('sends exactly the fields of the page, with the case it came from', async () => {
    form({ claimId: 'claim-1' });
    await write();
    await waitFor(() => expect(mocks.create).toHaveBeenCalledOnce());
    expect(mocks.create).toHaveBeenCalledWith({
      claimId: 'claim-1',
      contactPreference: 'staff_reply',
      message: ' Is the sensor missing? ',
      operationId: expect.stringMatching(UUID),
      source: 'member_claim_detail',
      sourceClaimId: 'claim-1',
      subject: 'Offer  sensor',
      writtenAs: 'member-1',
    });
  });

  it('does not read a fault of the server as a refusal: it may have saved the message', async () => {
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: 'Internal Server Error',
      code: 'INTERNAL_SERVER_ERROR',
    });
    form();
    await write();
    expect(await screen.findByTestId('member-support-handoff-unknown')).toBeVisible();
    expect(screen.queryByTestId('member-support-handoff-submit')).not.toBeInTheDocument();
  });
});
