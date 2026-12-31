import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import {
  findCrossTenantAttempts,
  type RefusedAccess,
} from '@interdomestik/domain-claims/case-access';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  admit: vi.fn(),
  authorize: vi.fn(),
  create: vi.fn(),
  write: vi.fn(),
}));
vi.mock('next/headers', () => ({ headers: () => Promise.resolve(new Headers()) }));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/privacy/require-member-acceptance', () => ({
  // The real guard is proven in member-acceptance-chokepoints.test.ts.
  memberGuarded:
    (handler: (authorized: unknown, ...args: unknown[]) => unknown) =>
    async (...args: unknown[]) => {
      const admission = await mocks.admit();
      return admission.ok ? handler(admission.authorized, ...args) : admission.answer;
    },
}));
vi.mock('@/lib/audit.core', () => ({ writeAuditEvent: mocks.write }));
vi.mock('./create.core', () => ({ createMemberSupportHandoffCore: mocks.create }));

import { createMemberSupportHandoff, type MemberSupportHandoffInput } from './create';

const authority = mintTestTenantAuthority('tenant-ks', { userId: 'member-1', role: 'member' });
const session = { user: { id: 'member-1', role: 'member', tenantId: 'tenant-ks' } };
const message = {
  claimId: '',
  contactPreference: 'staff_reply',
  message: 'Is the sensor missing?',
  operationId: '0b8f2f8e-2f43-4c55-9a53-0a3c5a6d7e81',
  source: 'member_help',
  sourceClaimId: '',
  subject: 'Offer',
} as const;
const input: MemberSupportHandoffInput = { ...message, writtenAs: 'member-1' };

describe('createMemberSupportHandoff', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    mocks.authorize.mockResolvedValue({ authority, session });
    mocks.write.mockResolvedValue({ ok: true });
    mocks.admit.mockResolvedValue({ ok: true, authorized: { authority, session } });
    mocks.create.mockResolvedValue({ success: true, data: { id: 'handoff-1' } });
  });

  it('writes under the session of the request and answers with the stored id', async () => {
    await expect(createMemberSupportHandoff(input)).resolves.toEqual({
      success: true,
      data: { id: 'handoff-1' },
    });
    expect(mocks.create).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ authority, input: message, session })
    );
  });

  it.each([{ tenantId: 'tenant-mk' }, { memberId: 'member-2' }, { status: 'closed' }])(
    'refuses the injected field %o before any write',
    async extra => {
      const forged = { ...input, ...extra } as MemberSupportHandoffInput;
      await expect(createMemberSupportHandoff(forged)).resolves.toMatchObject({
        success: false,
        code: 'VALIDATION_ERROR',
      });
      expect(mocks.create).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['Unauthorized', 'FORBIDDEN'],
    ['Claim not found or access denied', 'VALIDATION_ERROR'],
    ['Another message was sent under this id', 'CONFLICT'],
  ])('answers the refusal "%s" as %s', async (error, code) => {
    mocks.create.mockResolvedValue({ success: false, error, code });
    await expect(createMemberSupportHandoff(input)).resolves.toMatchObject({
      success: false,
      code,
    });
  });

  it('records a rejected case under the caller with the same validation answer', async () => {
    const error = 'Claim not found or access denied';
    mocks.create.mockResolvedValueOnce({ success: false, error, targetRefused: 'foreign-case' });

    await expect(
      createMemberSupportHandoff({ ...input, claimId: 'foreign-case' })
    ).resolves.toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      error,
    });
    expect(mocks.write).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        authority,
        entityId: 'supportHandoffs.createOwn',
        metadata: {
          basis: 'self',
          code: 'NOT_FOUND',
          subject: { type: 'claim', id: 'foreign-case' },
        },
      })
    );
  });

  it('counts a padded foreign case in the weekly review with the original answer', async () => {
    mocks.create.mockResolvedValueOnce({
      success: false,
      error: 'Claim not found or access denied',
      targetRefused: 'Case-KS',
    });

    const answer = await createMemberSupportHandoff({ ...input, claimId: ' Case-KS  ' });
    expect(JSON.stringify(answer)).toBe(
      '{"success":false,"error":"Claim not found or access denied","code":"VALIDATION_ERROR"}'
    );
    const { type, id } = mocks.write.mock.calls[0][0].metadata.subject;
    const refused: RefusedAccess = {
      refusalId: 'refusal-1',
      day: '2026-12-06',
      actorId: 'member-1',
      actorRole: 'member',
      subject: type,
      subjectId: id,
      declaredForeign: false,
    };
    const empty = { claim: new Set<string>(), document: new Set<string>() };
    const [home] = findCrossTenantAttempts([
      { tenantId: 'tenant-ks', refused: [refused], visible: empty },
      { tenantId: 'tenant-mk', refused: [], visible: { ...empty, claim: new Set(['Case-KS']) } },
    ]);
    expect(home?.attempts).toEqual([refused]);
  });

  it('does not record an ordinary validation failure on a message with a case', async () => {
    const error = 'Message must include enough detail';
    mocks.create.mockResolvedValueOnce({ success: false, error });
    await expect(
      createMemberSupportHandoff({ ...input, claimId: 'case-1', message: 'bad' })
    ).resolves.toEqual({
      success: false,
      code: 'VALIDATION_ERROR',
      error,
    });
    const missingSubject: Partial<MemberSupportHandoffInput> = { ...input };
    delete missingSubject.subject;
    await expect(
      createMemberSupportHandoff(missingSubject as MemberSupportHandoffInput)
    ).resolves.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.write).not.toHaveBeenCalled();
  });

  it('keeps a fault of the server apart from a refusal', async () => {
    mocks.create.mockRejectedValue(new Error('connection reset'));
    await expect(createMemberSupportHandoff(input)).resolves.toMatchObject({
      success: false,
      code: 'INTERNAL_SERVER_ERROR',
    });
  });

  it('writes nothing for a text of another account', async () => {
    await expect(
      createMemberSupportHandoff({ ...input, writtenAs: 'member-2' })
    ).resolves.toMatchObject({ success: false, code: 'FORBIDDEN' });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it.each([undefined, '', 'handoff-1'])('refuses the operation id %o', async operationId => {
    const forged = { ...input, operationId } as MemberSupportHandoffInput;
    await expect(createMemberSupportHandoff(forged)).resolves.toMatchObject({
      code: 'VALIDATION_ERROR',
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });

  it('writes nothing without a session', async () => {
    mocks.authorize.mockResolvedValue(null);
    await expect(createMemberSupportHandoff(input)).resolves.toMatchObject({
      success: false,
      code: 'UNAUTHORIZED',
    });
    expect(mocks.create).not.toHaveBeenCalled();
  });
});
