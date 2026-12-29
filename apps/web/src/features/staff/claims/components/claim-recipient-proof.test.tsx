import {
  arrangeTwoLostDispatchAnswersThenSignInRefusal,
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
  submitAndSettleLostDispatch,
} from './claim-recipient-proof.test-support';
import { action, copy, set, submit } from './claim-case-register.test-support';
import common from '@/messages/en/common.json';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { expect, it } from 'vitest';
import {
  claimId,
  occurredAt,
  outbound,
  recovery,
  representation,
} from './claim-case-register.test-fixture';

it('reveals only the three proof fields on opt-in and keeps the ordinary request unchanged', async () => {
  render(registry(form()));
  expect(screen.queryByLabelText(proof.include)).not.toBeInTheDocument();
  fillDispatch(false);
  expect(screen.queryByLabelText(proof.destination)).not.toBeInTheDocument();
  const checkbox = screen.getByRole('checkbox', { name: proof.include });
  fireEvent.click(checkbox);
  for (const label of [proof.destination, proof.addressSource, proof.sourceReference]) {
    expect(screen.getByLabelText(label)).toBeRequired();
  }
  fireEvent.click(checkbox);
  submit(copy.entry.record);
  await screen.findByText(copy.feedback.saved);
  expect(mocks.dispatch).not.toHaveBeenCalled();
  expect(action.outbound).toHaveBeenCalledExactlyOnceWith({
    claimId,
    correlationId: expect.any(String),
    partyKind: 'insurer',
    partyOrganisation: 'Linden Insurance',
    partyReference: 'Their file 47',
    partyContactName: null,
    channel: 'email',
    occurredAt,
    body: 'Recorded external dispatch',
    recoveryAuthorityId: recovery.id,
    representationAuthorityId: representation.id,
    sharingAuthorityId: undefined,
    sharingCoveredByConsentConfirmed: undefined,
    sharedDocumentIds: [],
  });
});

it.each([true, false])(
  'retries the retained outbound payload after revocation (proof: %s)',
  async withProof => {
    const write = withProof ? mocks.dispatch : action.outbound;
    write.mockRejectedValueOnce(new Error('Lost response'));
    write.mockResolvedValueOnce({ success: false, code: 'authority_invalid', error: '' });
    const view = render(registry(form()));
    fillDispatch(withProof);
    submit(copy.entry.record);
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.failed);

    view.rerender(registry(form([recovery])));
    const select = screen.getByLabelText(copy.authorities.kinds.power_of_attorney);
    expect(select).not.toHaveValue(representation.id);
    const wasLocked = select.matches(':disabled');
    const retry = screen.queryByRole('button', { name: copy.feedback.retry });
    fireEvent.click(retry ?? screen.getByRole('button', { name: copy.entry.record }));
    expect(write).toHaveBeenCalledTimes(2);
    expect(retry).toBeInTheDocument();
    expect(wasLocked).toBe(true);
    expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.authorityInvalid);
    expect(write.mock.calls[1][0]).toBe(write.mock.calls[0][0]);
  }
);

it('retries the exact lost dispatch and reads the saved ID on a different page', async () => {
  render(
    registry(
      <>
        {list(true, [])}
        {form()}
      </>
    )
  );
  fillDispatch(true);
  expect(screen.queryByText(/^Uploaded on /)).not.toBeInTheDocument();
  await submitAndSettleLostDispatch();
  await retryUnconfirmedWrite();
  const panel = await screen.findByTestId('recipient-proof');
  const view = within(panel);
  expect(await view.findByText(destination)).toBeVisible();
  expect(view.getByText(/^Uploaded on /)).toBeVisible();
  expect(view.getByRole('heading', { name: proof.title })).toHaveFocus();
  expect(mocks.dispatch).toHaveBeenCalledTimes(2);
  expect(mocks.dispatch.mock.calls[1][0]).toBe(mocks.dispatch.mock.calls[0][0]);
  expect(mocks.read).toHaveBeenCalledExactlyOnceWith({ claimId, correspondenceId: outbound.id });
});

it('asks for reload when the payload changes after a lost answer', async () => {
  render(registry(form()));
  fillDispatch(true);
  await submitAndSettleLostDispatch();
  set(proof.destination, 'A different address');
  fireEvent.submit(screen.getByRole('form', { name: copy.entry.title }));
  expect(await screen.findByText(common.common.claimStatusErrors.conflict)).toBeVisible();
  expect(mocks.dispatch).toHaveBeenCalledOnce();
  expect(action.outbound).not.toHaveBeenCalled();
});

it('keeps one dispatch across two lost answers, sign-in refusal and return of the same account', async () => {
  const entries = arrangeTwoLostDispatchAnswersThenSignInRefusal();
  render(registry(form()));
  fillDispatch(true);
  submit(copy.entry.record);
  expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.failed);
  await retryUnconfirmedWrite();
  expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.failed);
  await retryUnconfirmedWrite();
  expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.signIn);
  expect(screen.getByLabelText(copy.entry.body)).toBeDisabled();
  expect(screen.queryByRole('button', { name: copy.entry.record })).not.toBeInTheDocument();

  set(copy.entry.body, 'Edited after signing in again');
  await retryUnconfirmedWrite();
  await screen.findByText(copy.feedback.saved);
  expect(mocks.dispatch).toHaveBeenCalledTimes(4);
  const payloads = mocks.dispatch.mock.calls.map(([payload]) => payload);
  expect(payloads.every(payload => payload === payloads[0])).toBe(true);
  expect([...entries.values()]).toEqual(['Recorded external dispatch']);
});

it('allows editing after a first dispatch refusal', async () => {
  mocks.dispatch.mockResolvedValueOnce({ success: false, code: 'UNAUTHORIZED', error: '' });
  render(registry(form()));
  fillDispatch(true);
  submit(copy.entry.record);
  expect(await screen.findByRole('alert')).toHaveTextContent(copy.feedback.signIn);
  await waitFor(() => expect(screen.getByLabelText(copy.entry.body)).toBeEnabled());
  expect(screen.queryByRole('button', { name: copy.feedback.retry })).not.toBeInTheDocument();
  set(copy.entry.body, 'A different summary');
  submit(copy.entry.record);
  await screen.findByText(copy.feedback.saved);
  const [initial, edited] = mocks.dispatch.mock.calls.map(([payload]) => payload);
  expect(edited.correlationId).not.toBe(initial.correlationId);
});

it('records delivery and a correction while keeping the older evidence readable', async () => {
  mocks.read
    .mockResolvedValueOnce({ success: true, data: saved })
    .mockResolvedValueOnce({
      success: true,
      data: { ...saved, state: 'delivered', observations: [observed] },
    })
    .mockResolvedValueOnce({
      success: true,
      data: {
        ...saved,
        observations: [
          { ...observed, active: false },
          {
            id: 'correction-a',
            kind: 'correction',
            eventAt: occurredAt,
            correctsId: observed.id,
            correctionReason: 'Desk slipped the date.',
          },
        ],
      },
    });
  render(registry(list()));
  submit(proof.title);
  await screen.findByText(destination);
  submit(proof.addObservation);
  expect(screen.getByRole('heading', { name: proof.title, level: 5 })).toHaveFocus();
  expect(screen.queryByLabelText(proof.evidence)).not.toBeInTheDocument();
  set(proof.eventAt, '2026-01-02T14:30');
  set(proof.receiptReference, observed.receiptReference);
  set(proof.attestation, observed.attestation);
  submit(proof.saveObservation);
  expect(await screen.findByText(observed.attestation)).toBeVisible();
  expect(screen.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'delivered');
  submit(proof.correct);
  set(proof.eventAt, '2026-01-02T15:30');
  set(proof.reason, 'Desk slipped the date.');
  submit(proof.saveObservation);
  await screen.findByText('Desk slipped the date.');
  const historyLine = screen.getByText(observed.attestation).closest('li')!;
  const corrected = within(historyLine);
  expect(await corrected.findByText('Desk slipped the date.')).toBeVisible();
  expect(corrected.getByText('01/02/2026 13:30 (12:30 UTC)')).toBeVisible();
  expect(corrected.getByText(observed.attestation)).toBeVisible();
  expect(screen.getAllByText(proof.corrected, { exact: true })).toHaveLength(1);
  expect(corrected.queryByRole('link')).not.toBeInTheDocument();
  expect(screen.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
  expect(mocks.correct).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ correctsId: observed.id, reason: 'Desk slipped the date.' })
  );
});

it('offers the received PDF only through the existing pilot and reads confirmation from the server', async () => {
  mocks.read.mockResolvedValueOnce({
    success: true,
    data: {
      ...saved,
      state: 'acknowledged',
      observations: [{ ...observed, kind: 'acknowledged' }],
    },
  });
  render(registry(list(true, [outbound], true)));
  submit(proof.title);
  const panel = within(await screen.findByTestId('recipient-proof'));
  await panel.findByText(destination);
  const current = panel.getByText(proof.acknowledged, { exact: true, selector: 'li' });
  expect(current).toHaveAttribute('aria-current', 'step');
  expect(panel.getByText(proof.delivered, { exact: true, selector: 'li' })).not.toHaveAttribute(
    'aria-current'
  );
  submit(proof.addObservation);
  set(proof.evidence, 'document');
  expect(panel.getByRole('button', { name: copy.inbound.find })).toBeVisible();
  expect(panel.getByRole('button', { name: proof.saveObservation })).toBeDisabled();
  expect(panel.queryByLabelText(proof.receiptReference)).not.toBeInTheDocument();
});

it('renders a correction on its own when the corrected observation is missing', async () => {
  mocks.read.mockResolvedValueOnce({
    success: true,
    data: {
      ...saved,
      observations: [
        {
          id: 'orphan-correction',
          kind: 'correction',
          eventAt: occurredAt,
          correctsId: 'missing-observation',
          correctionReason: 'The recorded reference was wrong.',
        },
      ],
    },
  });
  render(registry(list()));
  submit(proof.title);
  const reason = await screen.findByText('The recorded reference was wrong.');
  const line = within(reason.closest('li')!);
  expect(line.getByText(proof.corrected, { exact: true })).toBeVisible();
  expect(line.getByText('01/02/2026 13:30 (12:30 UTC)')).toBeVisible();
  expect(screen.getAllByText(proof.corrected, { exact: true })).toHaveLength(1);
  expect(line.queryByRole('link')).not.toBeInTheDocument();
});

it.each(['49', '49.125'])('uses the displayed UTC instant in a correction (:%s)', async seconds => {
  const eventAt = `2026-01-02T14:30:${seconds}Z`;
  mocks.read.mockResolvedValue({
    success: true,
    data: {
      ...saved,
      occurredAt: eventAt,
      state: 'delivered',
      observations: [{ ...observed, eventAt }],
    },
  });
  mocks.correct.mockImplementation(({ eventAt: proposed }) =>
    Promise.resolve(
      Date.parse(proposed) < Date.parse(eventAt)
        ? { success: false, code: 'invalid', error: '' }
        : { success: true, data: { observationId: 'correction-a' } }
    )
  );
  render(
    registry(
      <>
        {list(true, [])}
        {form()}
      </>
    )
  );
  fillDispatch(true);
  submit(copy.entry.record);
  const panel = within(await screen.findByTestId('recipient-proof'));
  const displayed = await panel.findAllByText(/\(14:30[\d:.]* UTC\)/);
  expect(displayed).toHaveLength(2);
  const clock = displayed[1].textContent?.match(/\(([\d:.]+) UTC\)/)?.[1];
  expect(clock).toBe(`14:30:${seconds}`);
  submit(proof.correct);
  set(proof.eventAt, `2026-01-02T${clock}`);
  set(proof.reason, 'Verified time on the receipt');
  submit(proof.saveObservation);
  expect(await panel.findByText(copy.feedback.saved)).toBeVisible();
  expect(mocks.correct).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ eventAt: new Date(eventAt).toISOString() })
  );
});
