import {
  authorizedSession,
  MANAGER_NO_BRANCH,
  MEMBER_A,
  STAFF_A,
} from '@/test/safe-action-harness';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  audit: vi.fn(),
  authorize: vi.fn(),
  inbound: vi.fn(),
  outbound: vi.fn(),
  followUp: vi.fn(),
}));

vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.audit }));
vi.mock('@sentry/nextjs', () => ({ setTag: vi.fn(), setUser: vi.fn(), captureException: vi.fn() }));
vi.mock('@interdomestik/domain-claims/claims/correspondence', async original => ({
  ...(await original<object>()),
  recordInboundCorrespondence: mocks.inbound,
  recordOutboundCorrespondence: mocks.outbound,
  setCorrespondenceFollowUp: mocks.followUp,
}));

import {
  recordInboundCorrespondence,
  recordOutboundCorrespondence,
  setCorrespondenceFollowUp,
} from './correspondence';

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
