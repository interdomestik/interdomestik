import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it } from 'vitest';
import { decideDraftConversion, decideDraftCreation } from './pre-intake-policy';

const branch = { tenantId: 'tenant-a', branchId: 'branch-a' };
const staff = (userId = 'creator', branchId = branch.branchId, tenantId = branch.tenantId) =>
  mintTestTenantAuthority(tenantId, { userId, branchId, purpose: 'session', role: 'staff' });
const actor = staff();
const owner = { ...branch, userId: 'follow-up', active: true, role: 'staff' };
const create = {
  source: 'phone',
  received: 'Initial account',
  missing: 'Decision letter',
  followUpOwnerId: owner.userId,
};
const draft = {
  ...branch,
  id: 'draft-a',
  creatorId: 'creator',
  followUpOwnerId: owner.userId,
  revision: 2,
  state: 'internal' as const,
};
const command = { draftId: draft.id, expectedRevision: draft.revision, requestId: 'request-a' };
const now = 10_000;
const verification = {
  ...branch,
  id: 'verification-a',
  actorId: 'creator',
  draftId: draft.id,
  draftRevision: draft.revision,
  memberId: 'member-a',
  memberTenantId: branch.tenantId,
  caseFieldsDigest: 'a'.repeat(64),
  state: 'verified' as const,
  issuedAtMs: now - 1,
  expiresAtMs: now + 1,
};
const eligibility = {
  verificationId: verification.id,
  caseFieldsDigest: verification.caseFieldsDigest,
  eligible: true,
  legalAcceptanceVerified: true,
};
const context = { actorActive: true, draft, owner, verification, eligibility, nowMs: now };

describe('pre-intake staff authority', () => {
  it.each([
    [
      mintTestTenantAuthority(branch.tenantId, {
        userId: 'creator',
        role: 'member',
        branchId: branch.branchId,
        purpose: 'session',
      }),
      true,
    ],
    [
      mintTestTenantAuthority(branch.tenantId, {
        userId: 'creator',
        role: 'staff',
        branchId: branch.branchId,
        purpose: 'test',
      }),
      true,
    ],
    [actor, false],
  ] as const)(
    'refuses unadmitted staff authority for both decisions',
    (credential, actorActive) => {
      const denied = { ok: false, code: 'not_found' };
      expect(decideDraftCreation(credential, create, { actorActive, owner })).toEqual(denied);
      expect(decideDraftConversion(credential, command, { ...context, actorActive })).toEqual(
        denied
      );
    }
  );
});

describe('private staff pre-intake creation', () => {
  it.each(['phone', 'office'])(
    'plans an internal %s draft under the real staff and branch',
    source => {
      expect(
        decideDraftCreation(actor, { ...create, source }, { actorActive: true, owner })
      ).toEqual({
        ok: true,
        decision: 'create_internal_draft',
        plan: { ...create, ...branch, source, creatorId: 'creator' },
      });
    }
  );

  it.each([
    { tenantId: 'x' },
    { actorId: 'x' },
    { submitted: true },
    { storagePath: 'x' },
    { memberVerified: true },
  ])('refuses client-supplied fields %j', fields =>
    expect(
      decideDraftCreation(actor, { ...create, ...fields }, { actorActive: true, owner })
    ).toEqual({ ok: false, code: 'invalid' })
  );

  it('requires information about what was received or what is missing', () => {
    expect(
      decideDraftCreation(actor, { ...create, received: ' ', missing: '\t' }, context)
    ).toEqual({ ok: false, code: 'invalid' });
    for (const singleSummary of [
      { ...create, received: '' },
      { ...create, missing: '' },
    ]) {
      expect(decideDraftCreation(actor, singleSummary, context)).toMatchObject({ ok: true });
    }
  });

  it('conceals a foreign or inactive follow-up owner', () => {
    for (const unfit of [
      { ...owner, active: false },
      { ...owner, branchId: 'foreign' },
      { ...owner, tenantId: 'foreign' },
    ]) {
      expect(decideDraftCreation(actor, create, { actorActive: true, owner: unfit })).toEqual({
        ok: false,
        code: 'not_found',
      });
    }
  });
});

describe('private staff pre-intake conversion', () => {
  it('plans conversion only with separately bound identity and eligibility evidence', () => {
    expect(decideDraftConversion(actor, command, context)).toEqual({
      ok: true,
      decision: 'convert',
      request: command,
      plan: {
        ...branch,
        actorId: 'creator',
        draftId: draft.id,
        memberId: 'member-a',
        verificationId: verification.id,
        caseFieldsDigest: verification.caseFieldsDigest,
      },
    });
  });

  it('allows the designated active follow-up staff member with their own verification', () => {
    const followUp = { ...context, verification: { ...verification, actorId: owner.userId } };
    expect(decideDraftConversion(staff(owner.userId), command, followUp)).toMatchObject({
      ok: true,
      decision: 'convert',
      plan: { actorId: owner.userId, memberId: 'member-a' },
    });
  });

  it.each([
    null,
    staff('other'),
    staff('creator', 'foreign'),
    staff('creator', branch.branchId, 'foreign'),
  ])('conceals private draft contents from unauthorized callers', other =>
    expect(decideDraftConversion(other, command, context)).toEqual({ ok: false, code: 'not_found' })
  );

  it('gives the same refusal for a missing and a foreign draft', () => {
    const denied = { ok: false, code: 'not_found' };
    expect(decideDraftConversion(actor, command, { ...context, draft: null })).toEqual(denied);
    expect(
      decideDraftConversion(actor, command, {
        ...context,
        draft: { ...draft, tenantId: 'foreign' },
      })
    ).toEqual(denied);
  });

  it('refuses lookup evidence, unverified legal acceptance and wrongly bound verification', () => {
    expect(
      decideDraftConversion(actor, { ...command, memberNumber: 'MEM-2026-000111' }, context)
    ).toEqual({ ok: false, code: 'invalid' });
    for (const candidate of [
      { ...context, verification: null },
      { ...context, verification: { ...verification, state: 'revoked' as const } },
      { ...context, verification: { ...verification, expiresAtMs: now } },
      { ...context, verification: { ...verification, actorId: owner.userId } },
      { ...context, verification: { ...verification, draftRevision: 1 } },
      { ...context, verification: { ...verification, memberTenantId: 'foreign' } },
      { ...context, verification: { ...verification, caseFieldsDigest: '' } },
      { ...context, eligibility: { ...eligibility, legalAcceptanceVerified: false } },
      { ...context, eligibility: { ...eligibility, eligible: false } },
    ]) {
      expect(decideDraftConversion(actor, command, candidate)).toEqual({
        ok: false,
        code: 'verification_required',
      });
    }
  });

  it('returns only the existing claim for an admitted exact retry and rejects a different request', () => {
    const finished = {
      ...context,
      draft: { ...draft, revision: 3, state: 'converted' as const },
      verification: null,
      receipt: { actorId: 'creator', request: command, claimId: 'claim-a' },
    };
    expect(decideDraftConversion(actor, command, finished)).toEqual({
      ok: true,
      decision: 'replay',
      claimId: 'claim-a',
    });
    expect(decideDraftConversion(actor, { ...command, requestId: 'wrong' }, finished)).toEqual({
      ok: false,
      code: 'conflict',
    });
    expect(decideDraftConversion(staff(owner.userId), command, finished)).toEqual({
      ok: false,
      code: 'not_found',
    });
  });
});
