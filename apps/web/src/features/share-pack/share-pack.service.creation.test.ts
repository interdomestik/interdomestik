import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it, vi } from 'vitest';
import { hoisted } from './share-pack.service.test-support';
import jwt from 'jsonwebtoken';
import { createSharePackCore } from '@/app/api/share-pack/_core';
import {
  createSharePack,
  getSharePack,
  logAuditEvent,
  verifyShareToken,
} from './share-pack.service';

describe('share-pack.service token security', () => {
  const actor = { id: 'user-1', role: 'member', branchId: null };
  const actorAuthority = () =>
    mintTestTenantAuthority('tenant_mk', {
      purpose: 'session',
      userId: actor.id,
      role: actor.role,
    });

  it('creates a share pack under the session tenant authority in one transaction', async () => {
    const authority = actorAuthority();
    hoisted.canShareAllDocuments.mockResolvedValueOnce(true);

    const result = await createSharePack({ authority, actor, documentIds: ['doc-1', 'doc-2'] });

    expect(hoisted.withTenantContext).toHaveBeenCalledTimes(1);
    expect(hoisted.withTenantContext).toHaveBeenCalledWith(authority);
    expect(hoisted.canShareAllDocuments).toHaveBeenCalledWith({
      actor,
      documentIds: ['doc-1', 'doc-2'],
      tenantId: 'tenant_mk',
      tx: expect.objectContaining({ insert: hoisted.insert }),
    });
    expect(hoisted.values).toHaveBeenCalledWith(
      expect.objectContaining({ tenantId: 'tenant_mk', createdByUserId: 'user-1' })
    );
    expect(verifyShareToken(result.token)).toMatchObject({
      packId: result.packId,
      tenantId: 'tenant_mk',
    });
  });

  it('inserts no pack when the actor may not share every document', async () => {
    const authority = actorAuthority();
    hoisted.canShareAllDocuments.mockResolvedValueOnce(false);

    await expect(
      createSharePack({ authority, actor, documentIds: ['doc-1', 'foreign'] })
    ).rejects.toThrow('Invalid IDs');
    expect(hoisted.values).not.toHaveBeenCalled();
  });

  it('inserts no pack when the eligibility check fails', async () => {
    const authority = actorAuthority();
    hoisted.canShareAllDocuments.mockRejectedValueOnce(new Error('read failed'));

    await expect(createSharePack({ authority, actor, documentIds: ['doc-1'] })).rejects.toThrow(
      'read failed'
    );
    expect(hoisted.values).not.toHaveBeenCalled();
  });

  it.each([
    { authorityRole: 'agent', attemptedActor: { ...actor, role: 'agent' } },
    { authorityRole: 'agent', attemptedActor: actor },
    { authorityRole: 'member', attemptedActor: { ...actor, role: 'staff' } },
    { authorityRole: 'member', attemptedActor: { ...actor, id: 'another-user' } },
    { authorityRole: 'member', attemptedActor: { ...actor, branchId: 'other-branch' } },
  ])(
    'refuses creation with mismatched or denied principal %o before eligibility, insertion, signing or audit',
    async ({ authorityRole, attemptedActor }) => {
      const sign = vi.spyOn(jwt, 'sign');
      try {
        const authority = mintTestTenantAuthority('tenant_mk', {
          purpose: 'session',
          userId: actor.id,
          role: authorityRole,
        });
        await expect(
          createSharePackCore({
            authority,
            actor: attemptedActor,
            documentIds: ['doc-1', 'doc-1', 'doc-2'],
            services: { createSharePack, getSharePack, logAuditEvent },
          })
        ).resolves.toEqual({ ok: false, error: 'Invalid IDs' });
        expect(hoisted.withTenantContext).not.toHaveBeenCalled();
        expect(hoisted.canShareAllDocuments).not.toHaveBeenCalled();
        expect(hoisted.insert).not.toHaveBeenCalled();
        expect(sign).not.toHaveBeenCalled();
      } finally {
        sign.mockRestore();
      }
    }
  );
});
