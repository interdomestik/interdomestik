import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  expectScopedClaimLockDenial,
  mockInformationRequestQuery,
} from './information-request.test-support';

const h = vi.hoisted(() => ({
  rows: [] as unknown[][],
  insert: vi.fn(),
  notify: vi.fn(),
  lockRecipient: vi.fn(),
  transaction: vi.fn(),
  where: vi.fn(),
}));
vi.mock('@interdomestik/domain-communications/notification-deliveries', () => ({
  enqueueInformationRequestCreatedNotification: h.notify,
  lockClaimNotificationRecipient: h.lockRecipient,
}));
vi.mock('@interdomestik/database', async importOriginal => {
  const actual = await importOriginal<typeof import('@interdomestik/database')>();
  return { ...actual, withTenantContext: h.transaction };
});
import {
  allowsInformationRequest,
  createInformationRequest,
  getInformationRequests,
  INFORMATION_REQUEST_STATUSES,
  informationRequestInput,
} from './information-requests';
import { CLAIM_STATUS_LIFECYCLE_STATE_MAP } from './lifecycle-state';

const session = { user: { id: 'staff-1', role: 'staff', tenantId: 'tenant-1' } };
const authority = mintTestTenantAuthority('tenant-1');
const input = {
  claimId: 'claim-1',
  correlationId: '12345678-1234-4234-8234-123456789012',
  requestedInformation: 'Repair estimate',
  explanationForMember: 'Needed to assess the damage.',
  dueAt: '2026-01-01T10:00:00.000Z',
};
const owned = {
  staffId: 'staff-1',
  userId: 'member-1',
  title: 'Car damage',
  caseState: 'verification',
  recoveryState: 'not_started',
};
const statesOf = (status: keyof typeof CLAIM_STATUS_LIFECYCLE_STATE_MAP) => ({
  caseState: CLAIM_STATUS_LIFECYCLE_STATE_MAP[status].caseLifecycleState,
  recoveryState: CLAIM_STATUS_LIFECYCLE_STATE_MAP[status].recoveryLifecycleState,
});
const existing = {
  ...input,
  id: 'request-1',
  createdByStaffId: 'staff-1',
  dueAt: new Date(input.dueAt),
};

beforeEach(() => {
  vi.clearAllMocks();
  h.lockRecipient.mockResolvedValue({ id: 'member-1', role: 'member', emailVerified: true });
  h.rows = [[owned], [], [{ id: 'request-1' }]];
  const chain = () =>
    mockInformationRequestQuery(
      h.rows.shift() ?? [],
      ['from', 'for', 'innerJoin', 'leftJoin', 'orderBy', 'onConflictDoNothing', 'returning'],
      h.where
    );
  h.insert.mockImplementation(() => ({ values: vi.fn(() => chain()) }));
  h.transaction.mockImplementation((_context, run) => run({ select: chain, insert: h.insert }));
});

describe('information request contract', () => {
  it('scopes the claim lock to the active authority and denies a missing row', async () => {
    h.rows = [[]];
    await expectScopedClaimLockDenial({
      claimId: input.claimId,
      run: accessAuthority => createInformationRequest(session, accessAuthority, input),
      where: h.where,
      writeEffects: [h.insert],
    });
  });

  it.each([
    null,
    { user: { ...session.user, role: 'member' } },
    { user: { ...session.user, role: 'agent' } },
    { user: { ...session.user, role: 'branch_manager' } },
  ])('denies non-staff before database access', async actor => {
    expect(await createInformationRequest(actor, authority, input)).toEqual({
      success: false,
      error: 'access_denied',
    });
    expect(h.transaction).not.toHaveBeenCalled();
  });
  it('denies a missing authority before database access', async () => {
    expect(await createInformationRequest(session, null, input)).toEqual({
      success: false,
      error: 'access_denied',
    });
    expect(h.transaction).not.toHaveBeenCalled();
  });
  it.each([
    { dueAt: '' },
    { dueAt: '2026-02-30T10:00:00Z' },
    { dueAt: '2026-01-01T10:00' },
    { requestedInformation: ' ' },
    { explanationForMember: 'x'.repeat(1001) },
    { requestedInformation: 'a\u0000b' },
    { responsibleStaffId: 'other' },
    { correlationId: 'bad' },
  ])('rejects malformed or injected payload %j', async change => {
    expect(await createInformationRequest(session, authority, { ...input, ...change })).toEqual({
      success: false,
      error: 'invalid_input',
    });
    expect(h.transaction).not.toHaveBeenCalled();
  });
  it('accepts explicit past and distant future timestamps and exact text bound', () => {
    for (const dueAt of ['2000-01-01T00:00:00Z', '9999-12-31T23:59:59Z']) {
      expect(
        informationRequestInput.safeParse({
          ...input,
          dueAt,
          requestedInformation: 'x'.repeat(1000),
        }).success
      ).toBe(true);
    }
  });
  it.each([
    { claim: [] },
    { claim: [{ ...owned, staffId: 'other' }] },
    { claim: [{ ...owned, staffId: null }] },
  ])('requires exact current owner', async ({ claim }) => {
    h.rows = [claim];
    expect(await createInformationRequest(session, authority, input)).toEqual({
      success: false,
      error: 'access_denied',
    });
    expect(h.insert).not.toHaveBeenCalled();
  });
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
    expect(h.insert).toHaveBeenCalledOnce();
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
  });
  it('replays canonical payload even after claim advances without another insert', async () => {
    h.rows = [[{ ...owned, caseState: 'evaluation' }], [existing]];
    expect(
      await createInformationRequest(session, authority, {
        ...input,
        requestedInformation: ' Repair estimate ',
      })
    ).toEqual({ success: true, requestId: 'request-1' });
    expect(h.insert).not.toHaveBeenCalled();
    expect(h.notify).not.toHaveBeenCalled();
  });
  it.each([
    { requestedInformation: 'Other' },
    { claimId: 'other' },
    { createdByStaffId: 'other' },
    { dueAt: new Date('2027-01-01') },
  ])('conflicts on reused correlation %j', async change => {
    h.rows = [[owned], [{ ...existing, ...change }]];
    expect(await createInformationRequest(session, authority, input)).toEqual({
      success: false,
      error: 'conflict',
    });
  });
  it('resolves an insert conflict with the canonical persisted request', async () => {
    h.rows = [[owned], [], [], [existing]];
    expect(await createInformationRequest(session, authority, input)).toEqual({
      success: true,
      requestId: 'request-1',
    });
    expect(h.notify).not.toHaveBeenCalled();
  });
  it('denies unapproved read roles before querying', async () => {
    expect(
      await getInformationRequests(
        { user: { ...session.user, role: 'agent' } },
        authority,
        input.claimId
      )
    ).toEqual([]);
    expect(h.transaction).not.toHaveBeenCalled();
  });
  it.each(['staff', 'member', 'user'])('reads under the session authority for %s', async role => {
    h.rows = [[]];
    const actor = { user: { ...session.user, role } };
    await getInformationRequests(actor, authority, input.claimId);
    expect(h.transaction).toHaveBeenCalledWith(authority, expect.any(Function));
    expect(h.transaction.mock.calls[0][0]).toBe(authority);
    expect(h.insert).not.toHaveBeenCalled();
  });

  it('denies a read with no authority or no session before querying', async () => {
    await expect(getInformationRequests(session, null, input.claimId)).resolves.toEqual([]);
    await expect(getInformationRequests(null, authority, input.claimId)).resolves.toEqual([]);
    expect(h.transaction).not.toHaveBeenCalled();
  });

  it('groups request-linked evidence and derives explicit acknowledgement progress', async () => {
    h.rows = [
      [
        {
          requestId: 'request-1',
          requestedInformation: 'Repair estimate',
          explanationForMember: 'Needed to assess the damage.',
          dueAt: new Date('2026-01-01T10:00:00.000Z'),
          status: 'open',
          slaPosture: 'incomplete',
          createdAt: new Date('2025-12-01T10:00:00.000Z'),
          documentId: 'document-1',
          documentName: 'estimate.pdf',
          submittedAt: new Date('2025-12-02T10:00:00.000Z'),
          acknowledgedAt: new Date('2025-12-03T10:00:00.000Z'),
        },
      ],
    ];

    await expect(
      getInformationRequests(
        { user: { id: 'member-1', role: 'member', tenantId: 'tenant-1' } },
        authority,
        input.claimId
      )
    ).resolves.toEqual([
      {
        requestId: 'request-1',
        requestedInformation: 'Repair estimate',
        explanationForMember: 'Needed to assess the damage.',
        dueAt: '2026-01-01T10:00:00.000Z',
        status: 'open',
        fulfilledAt: null,
        fulfilledDocumentId: null,
        slaPosture: 'incomplete',
        createdAt: '2025-12-01T10:00:00.000Z',
        evidence: [
          {
            documentId: 'document-1',
            documentName: 'estimate.pdf',
            submittedAt: '2025-12-02T10:00:00.000Z',
            acknowledgedAt: '2025-12-03T10:00:00.000Z',
          },
        ],
        progress: 'acknowledged',
      },
    ]);
  });
});

it('writes under the session authority and stamps its tenant on the row', async () => {
  const other = mintTestTenantAuthority('tenant-access');
  const result = await createInformationRequest(session, other, input);
  expect(result.success).toBe(true);
  expect(h.transaction.mock.calls[0][0]).toBe(other);
  expect(h.insert.mock.results[0].value.values).toHaveBeenCalledWith(
    expect.objectContaining({ tenantId: 'tenant-access' })
  );
});
