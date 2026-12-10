import { describe, expect, it } from 'vitest';
// The harness registers the module mocks, so it loads before the module under test.
import {
  authority,
  h,
  input,
  owned,
  session,
  statesOf,
  useInformationRequestHarness,
} from './information-request-create.test-support';
import {
  allowsInformationRequest,
  createInformationRequest,
  INFORMATION_REQUEST_STATUSES,
} from './information-requests';

useInformationRequestHarness();

describe('information request admitted statuses and member notice', () => {
  it('admits every active status and no draft or closed one', () => {
    expect(INFORMATION_REQUEST_STATUSES).toEqual([
      'submitted',
      'submitted_to_airline',
      'verification',
      'evaluation',
      'negotiation',
      'court',
    ]);
    // A lifecycle pair that names no status is refused, not mapped to a neighbour.
    expect(allowsInformationRequest('recovery', 'not_started')).toBe(false);
    expect(allowsInformationRequest('verification', 'negotiation')).toBe(false);
  });
  it.each(['draft', 'resolved', 'rejected'] as const)(
    'refuses a request in %s without a write or a notice',
    async status => {
      h.rows = [[{ ...owned, ...statesOf(status) }], []];
      expect(await createInformationRequest(session, authority, input)).toEqual({
        success: false,
        error: 'invalid_state',
      });
      expect(h.insert).not.toHaveBeenCalled();
      expect(h.notify).not.toHaveBeenCalled();
    }
  );
  it.each([
    'submitted',
    'submitted_to_airline',
    'verification',
    'evaluation',
    'negotiation',
    'court',
  ] as const)('creates in %s and notifies the member in the same transaction', async status => {
    h.rows = [[{ ...owned, ...statesOf(status) }], [], [{ id: 'request-1' }]];
    expect(await createInformationRequest(session, authority, input)).toEqual({
      success: true,
      requestId: 'request-1',
    });
    expect(h.insert).toHaveBeenCalledTimes(2); // the request and its audit row
    const transaction = expect.objectContaining({ select: expect.any(Function) });
    expect(h.notify).toHaveBeenCalledExactlyOnceWith(transaction, {
      tenantId: 'tenant-1',
      claimId: 'claim-1',
      requestId: 'request-1',
      claimTitle: 'Car damage',
      recipientId: 'member-1',
    });
    expect(h.lockRecipient).toHaveBeenCalledExactlyOnceWith(transaction, 'tenant-1', 'member-1');
  });
  it('opens no request when the claim member cannot be routed in the claim tenant', async () => {
    // The owner lookup is scoped to the claim tenant; a member of another tenant is not found.
    h.lockRecipient.mockResolvedValueOnce(undefined);
    expect(await createInformationRequest(session, authority, input)).toEqual({
      success: false,
      error: 'invalid_state',
    });
    expect(h.lockRecipient).toHaveBeenCalledWith(expect.anything(), 'tenant-1', 'member-1');
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
  });
  it('fails the request when its member notice cannot be written', async () => {
    h.notify.mockRejectedValueOnce(new Error('notification insert failed'));
    await expect(createInformationRequest(session, authority, input)).rejects.toThrow(
      'notification insert failed'
    );
    expect(h.insert).toHaveBeenCalledOnce(); // the request only: no audit row for a failed create
  });
});
