import {
  authorizedSession,
  MANAGER_NO_BRANCH,
  MEMBER_A,
  STAFF_A,
} from '@/test/safe-action-harness';
import {
  findCrossTenantAttempts,
  type RefusedAccess,
} from '@interdomestik/domain-claims/case-access';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { claimDocuments } from '@interdomestik/database';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  authorize: vi.fn(),
  inbound: vi.fn(),
  outbound: vi.fn(),
  followUp: vi.fn(),
  cutover: vi.fn(),
  observationDocument: vi.fn(),
  observationInsert: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/features/claims/upload/server/claim-upload-cutover', () => ({
  isClaimUploadPaused: mocks.cutover,
}));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-claims/claims/correspondence', async original => ({
  ...(await original<object>()),
  recordInboundCorrespondence: mocks.inbound,
  recordOutboundCorrespondence: mocks.outbound,
  setCorrespondenceFollowUp: mocks.followUp,
}));
vi.mock('@interdomestik/database/free-start-drafts', async original => ({
  ...(await original<object>()),
  withPrincipalTenantContext: (_authority: unknown, run: (tx: object) => Promise<unknown>) =>
    run({
      select: () => ({
        from: (table: unknown) => ({
          where: (condition: unknown) =>
            table === claimDocuments
              ? { for: () => mocks.observationDocument(condition) }
              : Promise.resolve([{}]),
        }),
      }),
      insert: () => ({ values: () => ({ returning: mocks.observationInsert }) }),
    }),
}));

import {
  recordInboundCorrespondence,
  recordOutboundCorrespondence,
  setCorrespondenceFollowUp,
} from './correspondence';
import { recordCorrespondenceObservation } from './recipient-proof';

const claimId = 'claim-fixture';
const entry = {
  claimId,
  correlationId: 'a6657b30-439c-418e-925e-6c45aadcf952',
  partyKind: 'insurer',
  partyOrganisation: 'Example Insurer',
  channel: 'email',
  occurredAt: '2026-12-06T10:00:00Z',
  body: 'Synthetic correspondence',
};
const staff = authorizedSession(STAFF_A);

const cases = [
  {
    name: 'recordInboundCorrespondence',
    action: recordInboundCorrespondence,
    writer: mocks.inbound,
    input: entry,
  },
  {
    name: 'recordOutboundCorrespondence',
    action: recordOutboundCorrespondence,
    writer: mocks.outbound,
    input: {
      ...entry,
      recoveryAuthorityId: 'a3c0bb31-24dc-4a13-b774-663a8d619767',
      representationAuthorityId: '2d9bf6dd-4a02-4a91-ad89-a6a2ecb6f44a',
    },
  },
  {
    name: 'setCorrespondenceFollowUp',
    action: setCorrespondenceFollowUp,
    writer: mocks.followUp,
    input: {
      claimId,
      correspondenceId: '814d5646-e663-4a58-8d57-64670e3dd465',
      expectedFollowUpAt: null,
      followUpAt: null,
    },
  },
];

function expectRefusal(actor: typeof staff, name: string) {
  expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({
      action: 'action.refused',
      actorId: actor.session.user.id,
      actorRole: actor.session.user.role,
      entityId: `staffClaims.${name}`,
      metadata: { code: 'FORBIDDEN', basis: 'role', subject: { type: 'claim', id: claimId } },
    })
  );
  expect(mocks.audit.mock.calls[0][0].authority).toBe(actor.authority);
}

describe.each(cases)('$name admission', ({ action, name, input, writer }) => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(staff);
    mocks.audit.mockResolvedValue({ ok: true });
  });

  it.each([MEMBER_A, { ...MANAGER_NO_BRANCH, branchId: 'branch-a' }])(
    'refuses $role before invoking the writer',
    async user => {
      const caller = authorizedSession(user);
      mocks.authorize.mockResolvedValueOnce(caller);

      await expect(action(input)).resolves.toMatchObject({ success: false, code: 'FORBIDDEN' });

      expect(writer).not.toHaveBeenCalled();
      expectRefusal(caller, name);
    }
  );

  it('rejects a supplied tenant before invoking the writer', async () => {
    await expect(action({ ...input, tenantId: 'tenant-b' })).resolves.toMatchObject({
      success: false,
      code: 'VALIDATION_ERROR',
    });

    expect(writer).not.toHaveBeenCalled();
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('conceals an out-of-scope claim and audits the refusal', async () => {
    writer.mockResolvedValueOnce({ ok: false, code: 'forbidden' });

    await expect(action(input)).resolves.toMatchObject({ success: false, code: 'NOT_FOUND' });

    expect(writer).toHaveBeenCalledExactlyOnceWith(staff.session, staff.authority, input);
    expectRefusal(staff, name);
  });
});

describe('inbound document refusal', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.authorize.mockResolvedValue(staff);
    mocks.audit.mockResolvedValue({ ok: true });
    mocks.cutover.mockResolvedValue(false);
  });

  const input = {
    ...entry,
    receivedDocumentIds: ['present-document', 'Document-KS', 'last-document'],
  };
  const invalid = '{"success":false,"error":"Request failed","code":"document_invalid"}';

  function expectDocumentCrossing() {
    expect(mocks.audit).toHaveBeenCalledOnce();
    const { type, id } = mocks.audit.mock.calls[0][0].metadata.subject;
    const refused: RefusedAccess = {
      refusalId: 'refusal-1',
      day: '2026-12-06',
      actorId: staff.session.user.id,
      actorRole: staff.session.user.role,
      subject: type,
      subjectId: id,
      declaredForeign: false,
    };
    const empty = { claim: new Set([claimId]), document: new Set<string>() };
    const [home] = findCrossTenantAttempts([
      { tenantId: 'tenant-home', refused: [refused], visible: empty },
      {
        tenantId: 'tenant-other',
        refused: [],
        visible: { claim: new Set(), document: new Set(['Document-KS']) },
      },
    ]);
    expect(home?.attempts).toEqual([refused]);
  }

  it('counts the first unavailable foreign document in the weekly review', async () => {
    mocks.inbound.mockResolvedValue({
      ok: false,
      code: 'document_invalid',
      refusedDocumentId: 'Document-KS',
    });
    expect(JSON.stringify(await recordInboundCorrespondence(input))).toBe(invalid);
    expectDocumentCrossing();
  });

  function observeDocument(guardCode: string, rows: { id: string }[] = []) {
    mocks.authorize.mockResolvedValueOnce({
      ...staff,
      authority: mintTestTenantAuthority(STAFF_A.tenantId, {
        purpose: 'session',
        userId: STAFF_A.id,
        role: STAFF_A.role,
      }),
    });
    mocks.observationDocument.mockResolvedValue(rows);
    mocks.observationInsert.mockRejectedValue(
      Object.assign(new Error('Unavailable'), { code: guardCode })
    );
    return recordCorrespondenceObservation({
      claimId,
      correspondenceId: entry.correlationId,
      correlationId: entry.correlationId,
      eventAt: entry.occurredAt,
      kind: 'delivered',
      attestation: 'Synthetic receipt',
      evidence: { kind: 'document', documentId: 'Document-KS' },
    });
  }

  it('counts a foreign observation document in the weekly review', async () => {
    expect(JSON.stringify(await observeDocument('P1203'))).toBe(invalid);
    expectDocumentCrossing();
  });

  it('keeps a present but ineligible observation document out of refusal records', async () => {
    expect(JSON.stringify(await observeDocument('P1203', [{ id: 'Document-KS' }]))).toBe(invalid);
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('keeps dispatch-proof denial ahead of the missing observation document', async () => {
    expect(JSON.stringify(await observeDocument('P1206'))).toBe(
      '{"success":false,"error":"Not found","code":"NOT_FOUND"}'
    );
    expect(mocks.audit).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        metadata: { code: 'FORBIDDEN', basis: 'role', subject: { type: 'claim', id: claimId } },
      })
    );
  });

  it('keeps a conflicting replay ahead of the missing observation document', async () => {
    expect(await observeDocument('P1205')).toMatchObject({ success: false, code: 'conflict' });
    expect(mocks.audit).not.toHaveBeenCalled();
  });

  it('keeps the paused cutover answer and records the concealed case refusal', async () => {
    mocks.cutover.mockResolvedValue(true);
    expect(JSON.stringify(await recordInboundCorrespondence(input))).toBe(
      '{"success":false,"error":"Not found","code":"NOT_FOUND"}'
    );
    expect(mocks.inbound).not.toHaveBeenCalled();
    expectRefusal(staff, 'recordInboundCorrespondence');
  });

  it('keeps the ordinary domain state answer and records nothing', async () => {
    mocks.inbound.mockResolvedValue({ ok: false, code: 'document_invalid' });
    expect(JSON.stringify(await recordInboundCorrespondence(input))).toBe(invalid);
    expect(mocks.audit).not.toHaveBeenCalled();
  });
});
