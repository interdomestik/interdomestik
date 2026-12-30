import {
  destination,
  fillDispatch,
  form,
  list,
  mocks,
  observed,
  proof,
  registry,
  retryUnconfirmedWrite,
  saved,
} from './claim-recipient-proof.test-support';
import { copy, set, submit } from './claim-case-register.test-support';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import { claimId, occurredAt, outbound } from './claim-case-register.test-fixture';

it('announces a failed read without state and retries only that read', async () => {
  mocks.read.mockRejectedValueOnce(new Error('Read failed'));
  render(registry(list()));
  submit(proof.title);
  const panel = within(screen.getByTestId('recipient-proof'));
  expect(await panel.findByRole('alert')).toHaveTextContent(copy.feedback.readFailed);
  expect(panel.queryByTestId('recipient-proof-state')).not.toBeInTheDocument();
  fireEvent.click(panel.getByRole('button', { name: copy.feedback.retry }));
  expect(await panel.findByText(destination)).toBeVisible();
  expect(mocks.read).toHaveBeenCalledTimes(2);
  expect(mocks.dispatch).not.toHaveBeenCalled();
});

it('uses the ordinary empty state for legacy entries and clears a waiting read when write access is lost', async () => {
  mocks.read.mockResolvedValueOnce({
    success: true,
    data: { state: 'unknown', correspondenceId: outbound.id },
  });
  const view = render(registry(list(true, [outbound, { ...outbound, id: 'contact-b' }])));
  fireEvent.click(screen.getAllByRole('button', { name: proof.title })[0]);
  expect(await screen.findByText(copy.notRecorded)).toBeVisible();
  let finishRead!: (result: object) => void;
  const pendingRead = new Promise<object>(resolve => {
    finishRead = resolve;
  });
  mocks.read.mockReturnValueOnce(pendingRead);
  submit(proof.title);
  expect(screen.getByText(copy.feedback.loading)).toBeVisible();
  view.rerender(registry(list(false)));
  await act(() => {
    finishRead({ success: true, data: saved });
    return Promise.resolve();
  });
  expect(screen.queryByTestId('recipient-proof')).not.toBeInTheDocument();
  expect(screen.queryByText(destination)).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: proof.title })).not.toBeInTheDocument();
});

it('keeps the first panel and read when the saved entry arrives late', async () => {
  const view = render(
    registry(
      <>
        {list(true, [])}
        {form()}
      </>
    )
  );
  fillDispatch(true);
  submit(copy.entry.record);
  const panel = await screen.findByTestId('recipient-proof');
  await within(panel).findByText(destination);

  view.rerender(
    registry(
      <>
        {list()}
        {form()}
      </>
    )
  );

  const entry = screen.getByTestId('staff-correspondence-entry');
  expect(within(entry).getByTestId('recipient-proof')).toBe(panel);
  expect(screen.getAllByTestId('recipient-proof')).toHaveLength(1);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith({ claimId, correspondenceId: outbound.id });
});

it('retains an open, typed editor across refreshes and pages', async () => {
  const newerEntry = { ...outbound, id: 'contact-b', occurredAt: observed.eventAt };
  const view = render(
    registry(
      <>
        {list(true, [newerEntry])}
        {form()}
      </>
    )
  );
  fillDispatch(true);
  submit(copy.entry.record);
  const panel = await screen.findByTestId('recipient-proof');
  await within(panel).findByText(destination);
  expect(within(panel).getByText('01/02/2026 13:30 (12:30 UTC)')).toBeVisible();
  submit(proof.addObservation);
  const draft = 'Draft typed during refresh';
  set(proof.attestation, draft);

  view.rerender(
    registry(
      <>
        {list(true, [newerEntry, outbound])}
        {form()}
      </>
    )
  );
  expect(within(panel).getByLabelText(proof.attestation)).toHaveValue(draft);
  expect(within(panel).queryByText('01/02/2026 13:30 (12:30 UTC)')).not.toBeInTheDocument();
  view.rerender(
    registry(
      <>
        {list(true, [newerEntry])}
        {form()}
      </>
    )
  );
  expect(screen.getByTestId('recipient-proof')).toBe(panel);
  expect(within(panel).getByLabelText(proof.attestation)).toHaveValue(draft);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith({ claimId, correspondenceId: outbound.id });

  view.rerender(
    registry(
      <>
        {list(true, [newerEntry, outbound])}
        {form()}
      </>,
      'another-case-or-account'
    )
  );
  expect(screen.queryByTestId('recipient-proof')).not.toBeInTheDocument();
  expect(screen.queryByLabelText(proof.attestation)).not.toBeInTheDocument();
  expect(mocks.read).toHaveBeenCalledTimes(1);
});

const delivered = { ...saved, state: 'delivered', observations: [observed] };
const corrected = {
  ...saved,
  observations: [
    {
      id: 'correction-a',
      kind: 'correction',
      eventAt: occurredAt,
      correctsId: observed.id,
      correctionReason: 'The stored correction',
    },
    { ...observed, active: false },
  ],
};

async function editCorrection() {
  mocks.read.mockResolvedValueOnce({ success: true, data: delivered });
  render(registry(list()));
  submit(proof.title);
  await screen.findByText(observed.receiptReference);
  submit(proof.correct);
  set(proof.eventAt, '2026-01-02T15:30');
  set(proof.reason, 'Draft correction');
}

it.each([
  { code: 'conflict', message: copy.feedback.conflict },
  { code: 'invalid_state', message: copy.feedback.invalidState },
  { code: undefined, message: copy.feedback.failed },
])(
  'rereads before showing state after a stale or lost correction ($code)',
  async ({ code, message }) => {
    await editCorrection();
    let finishRead!: (result: object) => void;
    const pendingRead = new Promise<object>(resolve => {
      finishRead = resolve;
    });
    mocks.read.mockReturnValueOnce(pendingRead);
    if (code) mocks.correct.mockResolvedValueOnce({ success: false, code, error: '' });
    else mocks.correct.mockRejectedValueOnce(new Error('Lost correction response'));

    submit(proof.saveObservation);
    expect(await screen.findByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByTestId('recipient-proof-state')).not.toBeInTheDocument();
    expect(screen.getByText(copy.feedback.loading)).toBeVisible();
    await act(() => {
      finishRead({ success: true, data: corrected });
      return Promise.resolve();
    });
    expect(await screen.findByText('The stored correction')).toBeVisible();
    expect(screen.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
    expect(screen.getByRole('alert')).toHaveTextContent(message);
    expect(screen.queryByLabelText(proof.reason)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: copy.feedback.retry })).not.toBeInTheDocument();
    expect(mocks.correct).toHaveBeenCalledOnce();
  }
);

it('shows no stale state when the reconciliation read fails', async () => {
  await editCorrection();
  mocks.correct.mockRejectedValueOnce(new Error('Lost correction response'));
  mocks.read.mockRejectedValueOnce(new Error('Read failed'));
  submit(proof.saveObservation);
  expect(await screen.findByText(copy.feedback.readFailed)).toBeVisible();
  expect(screen.getByText(copy.feedback.failed)).toBeVisible();
  expect(screen.queryByTestId('recipient-proof-state')).not.toBeInTheDocument();

  mocks.read.mockResolvedValueOnce({ success: true, data: corrected });
  submit(copy.feedback.retry);
  expect(await screen.findByText('The stored correction')).toBeVisible();
  expect(mocks.correct).toHaveBeenCalledOnce();
});

it('retries a lost observation with the retained submission after the panel rereads', async () => {
  mocks.observe.mockRejectedValueOnce(new Error('Lost observation response'));
  render(registry(list()));
  submit(proof.title);
  await screen.findByText(destination);
  submit(proof.addObservation);
  set(proof.eventAt, '2026-01-02T14:30');
  set(proof.receiptReference, observed.receiptReference);
  set(proof.attestation, observed.attestation);
  submit(proof.saveObservation);
  expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.failed);
  await screen.findByRole('button', { name: copy.feedback.retry });
  expect(screen.getByLabelText(proof.attestation)).toBeDisabled();

  mocks.read.mockResolvedValueOnce({ success: true, data: delivered });
  submit(copy.feedback.retry);
  expect(await screen.findByText(observed.receiptReference)).toBeVisible();
  expect(mocks.observe).toHaveBeenCalledTimes(2);
  expect(mocks.observe.mock.calls[1][0]).toBe(mocks.observe.mock.calls[0][0]);
});

it.each(['observation', 'correction'] as const)(
  'keeps the %s locked after a lost answer and a sign-in refusal',
  async kind => {
    const correcting = kind === 'correction';
    const write = correcting ? mocks.correct : mocks.observe;
    const label = correcting ? proof.reason : proof.attestation;
    if (correcting) {
      await editCorrection();
      mocks.read.mockResolvedValue({ success: true, data: delivered });
    } else {
      render(registry(list()));
      submit(proof.title);
      await screen.findByText(destination);
      submit(proof.addObservation);
      set(proof.eventAt, '2026-01-02T14:30');
      set(proof.receiptReference, observed.receiptReference);
      set(proof.attestation, observed.attestation);
    }

    write.mockRejectedValueOnce(new Error('Lost response'));
    write.mockResolvedValueOnce({ success: false, code: 'UNAUTHORIZED', error: '' });
    submit(proof.saveObservation);
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.failed);
    await retryUnconfirmedWrite();
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.signIn);
    await screen.findByRole('button', { name: copy.feedback.retry });
    expect(screen.getByLabelText(label)).toBeDisabled();
    expect(screen.queryByRole('button', { name: proof.saveObservation })).not.toBeInTheDocument();
    set(label, 'Edited after signing in again');
    mocks.read.mockResolvedValue({ success: true, data: correcting ? corrected : delivered });
    await retryUnconfirmedWrite();
    await screen.findByText(copy.feedback.saved);
    expect(write).toHaveBeenCalledTimes(3);
    const [[initial], [refused], [retried]] = write.mock.calls;
    expect(refused).toBe(initial);
    expect(retried).toBe(initial);
  }
);
