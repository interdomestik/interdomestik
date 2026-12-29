import { copy, set, submit } from './claim-case-register.test-support';
import common from '@/messages/en/common.json';
import catalog from '@/messages/en/staff-correspondence.json';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { NextIntlClientProvider } from 'next-intl';
import type { ReactNode } from 'react';
import { beforeEach, expect, vi } from 'vitest';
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

export const { proof } = copy;
export const destination = '12 Linden Street';
export const reference = 'Directory 601';
export const saved = {
  state: 'sent',
  correspondenceId: outbound.id,
  occurredAt,
  destination,
  sourceReference: reference,
  addressSource: 'official_register',
  manifest: [{ documentId: documents[0].id, uploadedAt: occurredAt }],
  observations: [],
};
export const observed = {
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

export function registry(children: ReactNode, context = claimId) {
  return (
    <NextIntlClientProvider locale="en" messages={{ ...catalog, ...common }}>
      <RecipientProofSelection key={context}>{children}</RecipientProofSelection>
    </NextIntlClientProvider>
  );
}

export function form(authorities = [recovery, representation]) {
  return (
    <ClaimCorrespondenceForm
      claimId={claimId}
      authorities={authorities}
      documents={documents}
      entries={[]}
      maxSharedDocuments={4}
    />
  );
}

export function list(canWrite = true, entries = [outbound], inboundPilot = false) {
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

export function fillDispatch(withProof: boolean) {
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

export async function submitAndSettleLostDispatch() {
  mocks.dispatch.mockRejectedValueOnce(new Error('Lost response'));
  await act(() => {
    submit(copy.entry.record);
    return Promise.resolve();
  });
  expect(screen.getByRole('alert')).toHaveTextContent(copy.feedback.failed);
}

export async function retryUnconfirmedWrite() {
  const retry = await screen.findByRole('button', { name: copy.feedback.retry });
  await waitFor(() => expect(retry).toBeEnabled());
  await act(() => {
    fireEvent.click(retry);
    return Promise.resolve();
  });
}

export function arrangeTwoLostDispatchAnswersThenSignInRefusal() {
  const entries = new Map<string, string>();
  const commit = (input: { correlationId: string; body: string }) => {
    if (!entries.has(input.correlationId)) entries.set(input.correlationId, input.body);
  };
  const lose = (input: Parameters<typeof commit>[0]) => {
    commit(input);
    return Promise.reject(new Error('Lost dispatch response'));
  };
  mocks.dispatch.mockImplementationOnce(lose).mockImplementationOnce(lose);
  mocks.dispatch.mockResolvedValueOnce({ success: false, code: 'UNAUTHORIZED', error: '' });
  mocks.dispatch.mockImplementationOnce(input => {
    commit(input);
    return Promise.resolve({ success: true, data: { correspondenceId: outbound.id } });
  });
  return entries;
}

export { mocks };
