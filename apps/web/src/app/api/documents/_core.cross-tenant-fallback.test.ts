import { describe, expect, it, vi } from 'vitest';
import {
  access,
  baseDb,
  deps,
  runner,
  setupLocalReads,
  tenantTx,
  user,
} from './_core.tenant-context.test-support';
import { getDocumentAccessCore } from './_core';
import { lookupCrossGrantDoc } from './cross-tenant-document-lookup';
import { legacyDoc } from './document-access-tenant.test-support';
import { sessionAuthority } from './document-access.test-support';

describe('getDocumentAccessCore cross-tenant fallback', () => {
  it('runs the fallback on the base client after release', async () => {
    setupLocalReads([], []);
    const homeDoc = legacyDoc({ tenantId: 'tenant-home', accessTenantId: null });
    vi.mocked(lookupCrossGrantDoc).mockImplementationOnce(async args => {
      expect(tenantTx.active).toBe(false);
      expect(tenantTx.released).toBe(1);
      expect(args.db).toBe(baseDb);
      return { kind: 'legacy', doc: homeDoc as never, homeTenantId: 'tenant-home' };
    });

    await expect(access(user('legal-1', 'staff'))).resolves.toEqual(
      expect.objectContaining({ ok: true, document: homeDoc, tenantId: 'tenant-home' })
    );
    expect(lookupCrossGrantDoc).toHaveBeenCalledWith({
      actorId: 'legal-1',
      accessTenantId: 'tenant-a',
      db: baseDb,
      documentId: 'doc-1',
    });
  });

  it('returns NOT_FOUND for foreign-tenant or missing documents without a grant', async () => {
    setupLocalReads([], []);

    await expect(access(user('member-1', 'member'))).resolves.toEqual({
      ok: false,
      code: 'NOT_FOUND',
      message: 'Document not found',
    });
    expect(tenantTx.released).toBe(1);
    expect(lookupCrossGrantDoc).toHaveBeenCalledTimes(1);
  });

  it('propagates tenant context failures instead of failing open to the fallback', async () => {
    runner.mockRejectedValueOnce(new Error('tenant context unavailable'));

    await expect(access(user('member-1', 'member'))).rejects.toThrow('tenant context unavailable');
    expect(lookupCrossGrantDoc).not.toHaveBeenCalled();
    expect(baseDb.select).not.toHaveBeenCalled();
  });

  it('opens the local transaction with exactly the authority it is given, and refuses others', async () => {
    const session = user('member-1', 'member');
    const authority = sessionAuthority(session);
    setupLocalReads([], []);
    await getDocumentAccessCore({
      authority,
      deps,
      documentId: 'doc-1',
      mode: 'download',
      session,
    });
    expect(runner.mock.calls[0]?.[0]).toBe(authority);

    runner.mockClear();
    vi.mocked(lookupCrossGrantDoc).mockClear();
    const forged = { tenantId: 'tenant-a' } as unknown as typeof authority;
    await expect(
      getDocumentAccessCore({
        authority: forged,
        deps,
        documentId: 'doc-1',
        mode: 'download',
        session,
      })
    ).rejects.toThrow('Unrecognized tenant authority');
    expect(runner).not.toHaveBeenCalled();
    expect(lookupCrossGrantDoc).not.toHaveBeenCalled();
  });
});
