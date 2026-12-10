import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it } from 'vitest';
// The harness registers the module mocks, so it loads before the module under test.
import {
  authority,
  existing,
  h,
  input,
  owned,
  session,
  useInformationRequestHarness,
} from './information-request-create.test-support';
import { expectScopedClaimLockDenial } from './information-request.test-support';
import {
  createInformationRequest,
  getInformationRequests,
  informationRequestInput,
} from './information-requests';

useInformationRequestHarness();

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
    expect(h.insert).toHaveBeenCalledOnce(); // the conflicting insert only: no audit row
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

it('audits the creation in the same transaction with ids only', async () => {
  expect(await createInformationRequest(session, authority, input)).toEqual({
    success: true,
    requestId: 'request-1',
  });
  expect(h.insert).toHaveBeenCalledTimes(2);
  const audit = h.insert.mock.results[1].value.values;
  expect(audit).toHaveBeenCalledExactlyOnceWith({
    id: expect.any(String),
    tenantId: 'tenant-1',
    actorId: 'staff-1',
    actorRole: 'staff',
    action: 'claim_information_request.created',
    entityType: 'claim_information_request',
    entityId: 'request-1',
    metadata: { claimId: 'claim-1' },
  });
  expect(JSON.stringify(audit.mock.calls)).not.toContain('Repair estimate');
});

it('writes no audit row for a replayed or refused creation', async () => {
  h.rows = [[owned], [existing]];
  await createInformationRequest(session, authority, input);
  h.rows = [[{ ...owned, staffId: 'other' }]];
  await createInformationRequest(session, authority, input);
  expect(h.insert).not.toHaveBeenCalled();
});
