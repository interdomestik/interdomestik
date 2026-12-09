import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const hoisted = vi.hoisted(() => ({
  createTenantSignedUploadUrl: vi.fn(),
  findClaimFirst: vi.fn(),
  tx: {} as { query: { claims: { findFirst: (...args: unknown[]) => unknown } } },
}));
hoisted.tx.query = { claims: { findFirst: (...args) => hoisted.findClaimFirst(...args) } };

vi.mock('@/features/claims/upload/server/claim-upload-cutover', () => ({
  isClaimUploadPaused: () => Promise.resolve(false),
}));
vi.mock('@interdomestik/database', () => ({
  and: vi.fn(),
  claims: { id: 'id', tenantId: 'tenant_id' },
  db: { query: { claims: { findFirst: hoisted.findClaimFirst } } },
  eq: vi.fn(),
  withTenantContext: async (_context: unknown, callback: (tx: unknown) => unknown) =>
    callback(hoisted.tx),
}));
vi.mock('@/lib/db/access-tenant-predicate', () => ({ matchesAccessTenant: vi.fn() }));
vi.mock('@/lib/storage/service-role', () => ({
  createTenantSignedUploadUrl: hoisted.createTenantSignedUploadUrl,
}));
vi.mock('nanoid', () => ({ nanoid: () => 'evidence-123' }));

import { createSignedUploadCore } from './_core';

const CLAIM = {
  id: 'claim-1',
  tenantId: 'tenant-ks',
  userId: 'member-1',
  agentId: 'agent-1',
  branchId: 'branch-a',
};

type Actor = { id: string; role?: string };

function upload(user: Actor, claimId?: string, principal: Actor = user) {
  return createSignedUploadCore({
    authority: mintTestTenantAuthority('tenant-ks', {
      userId: principal.id,
      role: principal.role,
    }),
    bucket: 'claim-evidence',
    input: { claimId, fileName: 'proof.pdf', fileSize: 10, fileType: 'application/pdf' },
    session: { user: { ...user, tenantId: 'tenant-ks' } },
  });
}

describe('createSignedUploadCore role and agent scope', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv('CLAIM_UPLOAD_INTENT_SECRET', 'test-upload-intent-secret-value-123456');
    hoisted.findClaimFirst.mockResolvedValue(CLAIM);
    hoisted.createTenantSignedUploadUrl.mockResolvedValue({
      data: { token: 'tok', signedUrl: 'https://signed.example/upload' },
      error: null,
    });
  });

  it.each(['member', 'user'])('signs an initial upload for a %s', async role => {
    const result = await upload({ id: 'actor-1', role });

    expect(result.ok).toBe(true);
    expect(hoisted.createTenantSignedUploadUrl).toHaveBeenCalledTimes(1);
  });

  it.each([
    'auditor',
    'global_support',
    'staff',
    'branch_manager',
    'tenant_admin',
    'admin',
    'super_admin',
    'unknown',
    undefined,
  ])('gives a %s no initial upload capability', async role => {
    await expect(upload({ id: 'actor-1', role })).resolves.toEqual({
      ok: false,
      status: 403,
      error: 'Forbidden',
    });
    expect(hoisted.createTenantSignedUploadUrl).not.toHaveBeenCalled();
  });

  it.each(['member', 'user'])('signs an owned claim upload for a matched %s', async role => {
    const result = await upload({ id: 'member-1', role }, 'claim-1');

    expect(result.ok).toBe(true);
  });

  it.each([
    ['an initial upload', undefined, 'member-1'],
    ['an attributed claim', 'claim-1', 'member-1'],
    ['a formerly owned claim', 'claim-1', 'agent-1'],
    ['a missing claim', 'claim-x', 'member-1'],
  ] as const)(
    'refuses an agent before lookup or signing for %s',
    async (_label, claimId, ownerId) => {
      hoisted.findClaimFirst.mockResolvedValue(
        claimId === 'claim-x' ? undefined : { ...CLAIM, userId: ownerId }
      );

      await expect(upload({ id: 'agent-1', role: 'agent' }, claimId)).resolves.toEqual({
        ok: false,
        status: 403,
        error: 'Forbidden',
      });
      expect(hoisted.findClaimFirst).not.toHaveBeenCalled();
      expect(hoisted.createTenantSignedUploadUrl).not.toHaveBeenCalled();
    }
  );

  it.each([
    ['agent session', { id: 'member-1', role: 'agent' }, { id: 'member-1', role: 'member' }],
    ['staff session', { id: 'member-1', role: 'staff' }, { id: 'member-1', role: 'member' }],
    ['agent authority', { id: 'member-1', role: 'member' }, { id: 'member-1', role: 'agent' }],
    ['different subject', { id: 'member-1', role: 'member' }, { id: 'other-1', role: 'member' }],
    [
      'different member alias',
      { id: 'member-1', role: 'user' },
      { id: 'member-1', role: 'member' },
    ],
  ])('refuses a %s mismatch before lookup or signing', async (_label, session, principal) => {
    await expect(upload(session, 'claim-1', principal)).resolves.toEqual({
      ok: false,
      status: 403,
      error: 'Forbidden',
    });
    expect(hoisted.findClaimFirst).not.toHaveBeenCalled();
    expect(hoisted.createTenantSignedUploadUrl).not.toHaveBeenCalled();
  });

  it.each([
    ['a read-only owner', { id: 'member-1', role: 'auditor' }],
    ['staff on a member claim', { id: 'staff-1', role: 'staff' }],
    ['a member on another member claim', { id: 'member-2', role: 'member' }],
  ])('refuses %s', async (_label, user) => {
    await expect(upload(user, 'claim-1')).resolves.toMatchObject({ status: 403 });
    expect(hoisted.createTenantSignedUploadUrl).not.toHaveBeenCalled();
  });

  it.each(['admin', 'auditor', 'member', undefined])(
    'keeps a missing or foreign claim a 404 for a %s',
    async role => {
      hoisted.findClaimFirst.mockResolvedValue(undefined);

      await expect(upload({ id: 'actor-1', role }, 'claim-x')).resolves.toEqual({
        ok: false,
        status: 404,
        error: 'Claim not found',
      });
      expect(hoisted.createTenantSignedUploadUrl).not.toHaveBeenCalled();
    }
  );
});
