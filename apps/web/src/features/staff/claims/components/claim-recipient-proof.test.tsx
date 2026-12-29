import { action, copy, set, submit } from './claim-case-register.test-support';
import common from '@/messages/en/common.json';
import catalog from '@/messages/en/staff-correspondence.json';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, expect, it, vi } from 'vitest';
import { ClaimCorrespondenceForm } from './ClaimCorrespondenceForm';
import { ClaimCorrespondenceList } from './ClaimCorrespondenceList';
import { RecipientProofSelection } from './ClaimRecipientProofPanel';
import {
  claimId,
  documents,
  occurredAt,
  outbound,
  recovery,
  representation,
} from './claim-case-register.test-fixture';

const mocks = vi.hoisted(() => ({
  dispatch: vi.fn(),
  read: vi.fn(),
  observe: vi.fn(),
  correct: vi.fn(),
}));
vi.mock('@/actions/staff-claims/recipient-proof', () => ({
  recordOutboundCorrespondenceWithProof: mocks.dispatch,
  readCorrespondenceRecipientProof: mocks.read,
  recordCorrespondenceObservation: mocks.observe,
  correctCorrespondenceObservation: mocks.correct,
}));

const { proof } = copy;
const destination = '12 Linden Street';
const reference = 'Directory 601';
const saved = {
  state: 'sent',
  correspondenceId: outbound.id,
  occurredAt,
  destination,
  sourceReference: reference,
  addressSource: 'official_register',
  manifest: [{ documentId: documents[0].id, uploadedAt: occurredAt }],
  observations: [],
};
const observed = {
  id: 'delivery-a',
  kind: 'delivered',
  eventAt: '2026-01-02T14:30:00.000Z',
  receiptReference: 'Desk slip 71',
  attestation: 'The front desk accepted the envelope.',
  active: true,
};

beforeEach(() => {
  mocks.dispatch.mockResolvedValue({ success: true, data: { correspondenceId: outbound.id } });
  mocks.read.mockResolvedValue({ success: true, data: saved });
  mocks.observe.mockResolvedValue({ success: true, data: { observationId: observed.id } });
  mocks.correct.mockResolvedValue({ success: true, data: { observationId: 'correction-a' } });
});

function registry(children: ReactNode) {
  return (
    <NextIntlClientProvider locale="en" messages={{ ...catalog, ...common }}>
      <RecipientProofSelection>{children}</RecipientProofSelection>
    </NextIntlClientProvider>
  );
}

function form() {
  return (
    <ClaimCorrespondenceForm
      claimId={claimId}
      authorities={[recovery, representation]}
      documents={documents}
      entries={[]}
      maxSharedDocuments={4}
    />
  );
}

function list(canWrite = true, entries = [outbound], inboundPilot = false) {
  return (
    <ClaimCorrespondenceList
      claimId={claimId}
      canWrite={canWrite}
      entries={entries}
      documents={documents}
      inboundPilot={inboundPilot}
    />
  );
}

function fillDispatch(withProof: boolean) {
  set(copy.entry.directionLabel, 'outbound');
  set(copy.entry.occurredUtc, '2026-01-02T12:30');
  set(copy.entry.organisation, 'Linden Insurance');
  set(copy.entry.reference, 'Their file 47');
  set(copy.entry.body, 'Recorded external dispatch');
  set(copy.authorities.kinds.recovery_agreement, recovery.id);
  set(copy.authorities.kinds.power_of_attorney, representation.id);
  if (withProof) {
    fireEvent.click(screen.getByRole('checkbox', { name: proof.include }));
    set(proof.destination, destination);
    set(proof.addressSource, 'official_register');
    set(proof.sourceReference, reference);
  }
}

async function submitAndSettleLostDispatch() {
  mocks.dispatch.mockRejectedValueOnce(new Error('Lost response'));
  await act(() => {
    submit(copy.entry.record);
    return Promise.resolve();
  });
  expect(screen.getByRole('alert')).toHaveTextContent(copy.feedback.failed);
  expect(screen.getByRole('button', { name: copy.entry.record })).toHaveAttribute(
    'aria-disabled',
    'false'
  );
}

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
  submit(copy.entry.record);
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
  submit(copy.entry.record);
  expect(await screen.findByText(common.common.claimStatusErrors.conflict)).toBeVisible();
  expect(mocks.dispatch).toHaveBeenCalledOnce();
  expect(action.outbound).not.toHaveBeenCalled();
});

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
  expect(await screen.findByText('Desk slipped the date.')).toBeVisible();
  expect(screen.getByText(observed.attestation)).toBeVisible();
  expect(screen.getByTestId('recipient-proof-state')).toHaveAttribute('data-state', 'sent');
  expect(mocks.correct).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ correctsId: observed.id, reason: 'Desk slipped the date.' })
  );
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
