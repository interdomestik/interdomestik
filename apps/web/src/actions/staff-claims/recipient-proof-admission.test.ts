import {
  authorizedSession,
  MANAGER_NO_BRANCH,
  MEMBER_A,
  STAFF_A,
} from '@/test/safe-action-harness';
import {
  correctCorrespondenceObservationInputSchema,
  recordCorrespondenceObservationInputSchema,
  recordOutboundCorrespondenceWithProofInputSchema,
} from '@interdomestik/domain-claims/claims/correspondence';
import { UnauthorizedError } from '@interdomestik/shared-auth/errors';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  authorize: vi.fn(),
  outbound: vi.fn(),
  observation: vi.fn(),
  correction: vi.fn(),
  read: vi.fn(),
  capture: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@sentry/nextjs', () => ({
  setTag: vi.fn(),
  setUser: vi.fn(),
  captureException: mocks.capture,
}));
vi.mock('@interdomestik/domain-claims/claims/correspondence', async original => ({
  ...(await original<object>()),
  recordOutboundCorrespondenceWithProof: mocks.outbound,
  recordCorrespondenceObservation: mocks.observation,
  correctCorrespondenceObservation: mocks.correction,
  readCorrespondenceRecipientProof: mocks.read,
}));

import {
  correctCorrespondenceObservation,
  readCorrespondenceRecipientProof,
  recordCorrespondenceObservation,
  recordOutboundCorrespondenceWithProof,
} from './recipient-proof';

const staff = authorizedSession({ ...STAFF_A, branchId: 'branch-a' });
const query = {
  claimId: 'claim-fixture',
  correspondenceId: '814d5646-e663-4a58-8d57-64670e3dd465',
};
const event = {
  ...query,
  correlationId: 'a6657b30-439c-418e-925e-6c45aadcf952',
  eventAt: '2026-12-06T11:00:00Z',
};
const outbound = {
  claimId: query.claimId,
  correlationId: event.correlationId,
  partyKind: 'insurer',
  partyOrganisation: 'Example Insurer',
  channel: 'email',
  occurredAt: '2026-12-06T10:00:00Z',
  body: 'Synthetic dispatch',
  recoveryAuthorityId: 'a3c0bb31-24dc-4a13-b774-663a8d619767',
  representationAuthorityId: '2d9bf6dd-4a02-4a91-ad89-a6a2ecb6f44a',
  recipientProof: {
    destination: 'Example 12',
    addressSource: 'official_register',
    sourceReference: '2026/12',
  },
};
const observation = { ...event, kind: 'delivered', attestation: 'Received at the desk' };
const correction = {
  ...event,
  correctsId: 'c6657b30-439c-418e-925e-6c45aadcf952',
  reason: 'Wrong timestamp',
};
const receipt = { receiptReference: 'Receipt 14' };
const taggedReceipt = { kind: 'reference', ...receipt };
const cases = [
  {
    action: recordOutboundCorrespondenceWithProof,
    command: mocks.outbound,
    input: outbound,
    expected: outbound,
    schema: recordOutboundCorrespondenceWithProofInputSchema,
    output: { correspondenceId: query.correspondenceId },
  },
  {
    action: recordCorrespondenceObservation,
    command: mocks.observation,
    input: { ...observation, evidence: taggedReceipt },
    expected: { ...observation, evidence: receipt },
    schema: recordCorrespondenceObservationInputSchema,
    output: { observationId: correction.correctsId },
  },
  {
    action: correctCorrespondenceObservation,
    command: mocks.correction,
    input: correction,
    expected: correction,
    schema: correctCorrespondenceObservationInputSchema,
    output: { observationId: correction.correctsId },
  },
  {
    action: readCorrespondenceRecipientProof,
    command: mocks.read,
    input: query,
    expected: query,
    schema: recordCorrespondenceObservationInputSchema.pick({
      claimId: true,
      correspondenceId: true,
    }),
    output: { state: 'unknown', correspondenceId: query.correspondenceId },
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  mocks.authorize.mockResolvedValue(staff);
  mocks.audit.mockResolvedValue({ ok: true });
});

describe.each(cases)('$action.name', ({ action, command, input, expected, output, schema }) => {
  it('passes only the input and the session authority to the existing command', async () => {
    command.mockResolvedValue({ ok: true, ...output });
    await expect(action(input)).resolves.toEqual({ success: true, data: output });
    expect(command).toHaveBeenCalledExactlyOnceWith(staff.session, staff.authority, expected);
    expect(schema.parse(command.mock.calls[0][2])).toEqual(expected);
  });

  it.each([
    MEMBER_A,
    { ...MANAGER_NO_BRANCH, branchId: 'branch-a' },
    { ...STAFF_A, role: 'agent' },
  ])('refuses $role before calling the command', async user => {
    mocks.authorize.mockResolvedValueOnce(authorizedSession(user));
    await expect(action(input)).resolves.toMatchObject({ success: false, code: 'FORBIDDEN' });
    expect(command).not.toHaveBeenCalled();
  });

  it('refuses an absent session before calling the command', async () => {
    mocks.authorize.mockRejectedValueOnce(new UnauthorizedError('Unauthorized'));
    await expect(action(input)).resolves.toMatchObject({ success: false, code: 'UNAUTHORIZED' });
    expect(command).not.toHaveBeenCalled();
  });

  it.each(['tenantId', 'branchId', 'userId', 'staffId', 'role', 'authority'])(
    'rejects injected %s',
    async key => {
      await expect(action({ ...input, [key]: 'injected' })).resolves.toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(command).not.toHaveBeenCalled();
    }
  );

  it.each(['other tenant', 'other branch', 'unassigned staff'])(
    'conceals the domain refusal for %s',
    async scenario => {
      const actor = authorizedSession({
        ...STAFF_A,
        tenantId: scenario === 'other tenant' ? 'tenant-b' : 'tenant-a',
        branchId: scenario === 'other branch' ? 'branch-b' : 'branch-a',
        id: scenario === 'unassigned staff' ? 'staff-other' : STAFF_A.id,
      });
      mocks.authorize.mockResolvedValueOnce(actor);
      command.mockResolvedValue({ ok: false, code: 'forbidden' });
      await expect(action(input)).resolves.toMatchObject({ success: false, code: 'NOT_FOUND' });
      expect(command).toHaveBeenCalledExactlyOnceWith(actor.session, actor.authority, expected);
      expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(
        expect.objectContaining({
          metadata: {
            code: 'FORBIDDEN',
            basis: 'role',
            subject: { type: 'claim', id: query.claimId },
          },
        })
      );
    }
  );

  it.each(['invalid', 'invalid_state', 'authority_invalid', 'document_invalid', 'conflict'])(
    'preserves the typed %s refusal',
    async code => {
      command.mockResolvedValue({ ok: false, code });
      await expect(action(input)).resolves.toMatchObject({ success: false, code });
    }
  );

  it('sanitizes unexpected database errors', async () => {
    command.mockRejectedValue(Object.assign(new Error('private destination'), { code: 'P1207' }));
    const result = await action(input);
    expect(result).toMatchObject({ success: false, code: 'INTERNAL_SERVER_ERROR' });
    expect(JSON.stringify(result)).not.toContain('private destination');
    expect(mocks.capture.mock.calls[0]?.[0]?.message).toContain('SQLSTATE P1207');
    expect(mocks.capture.mock.calls[0]?.[0]?.message).not.toContain('private destination');
  });
});

it('maps a single tagged PDF and rejects a mixed evidence choice', async () => {
  const documentId = 'synthetic-document';
  const evidence = { kind: 'document', documentId };
  await expect(
    recordCorrespondenceObservation({ ...observation, evidence: { ...evidence, ...receipt } })
  ).resolves.toMatchObject({ success: false, code: 'VALIDATION_ERROR' });
  expect(mocks.observation).not.toHaveBeenCalled();
  mocks.observation.mockResolvedValue({ ok: true, observationId: correction.correctsId });
  await recordCorrespondenceObservation({ ...observation, evidence });
  expect(mocks.observation).toHaveBeenCalledExactlyOnceWith(staff.session, staff.authority, {
    ...observation,
    evidence: { documentId },
  });
  expect(
    recordCorrespondenceObservationInputSchema.parse(mocks.observation.mock.calls[0][2])
  ).toEqual({ ...observation, evidence: { documentId } });
});

it('projects saved proof without returning tenant or recorder identity', async () => {
  const occurredAt = new Date('2026-12-06T10:00:00.000Z');
  const persisted = {
    tenantId: 'private-tenant',
    recordedBy: 'private-recorder',
    ...outbound.recipientProof,
    activeAcknowledgedId: null,
    activeDeliveredId: correction.correctsId,
  };
  mocks.read.mockResolvedValue({
    ok: true,
    state: 'delivered',
    proof: persisted,
    occurredAt,
    manifest: [{ documentId: 'fixture-doc', uploadedAt: occurredAt }],
    observations: [
      {
        id: correction.correctsId,
        kind: 'delivered',
        eventAt: occurredAt,
        recordedBy: 'private-recorder',
        evidenceDocumentId: null,
        receiptReference: receipt.receiptReference,
        attestation: observation.attestation,
        correctsId: null,
        correctionReason: null,
      },
    ],
  });
  const result = await readCorrespondenceRecipientProof(query);
  expect(result).toEqual({
    success: true,
    data: {
      state: 'delivered',
      correspondenceId: query.correspondenceId,
      ...outbound.recipientProof,
      occurredAt: occurredAt.toISOString(),
      manifest: [{ documentId: 'fixture-doc', uploadedAt: occurredAt.toISOString() }],
      observations: [
        {
          id: correction.correctsId,
          kind: 'delivered',
          eventAt: occurredAt.toISOString(),
          evidenceDocumentId: null,
          receiptReference: receipt.receiptReference,
          attestation: observation.attestation,
          correctsId: null,
          correctionReason: null,
          active: true,
        },
      ],
    },
  });
});
