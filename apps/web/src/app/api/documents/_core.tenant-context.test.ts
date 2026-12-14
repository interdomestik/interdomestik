import { describe, expect, it, vi } from 'vitest';
import {
  access,
  baseDb,
  deps,
  runner,
  setupLocalReads,
  tenantTx,
  txDb,
  user,
} from './_core.tenant-context.test-support';
import { sessionAuthority, tenantContextOf } from './document-access.test-support';
import { getDocumentAccessCore } from './_core';
import { lookupCrossGrantDoc } from './cross-tenant-document-lookup';
import { hasDurableCaseScopedDocumentGrant } from './durable-case-grants';
import { claimRow, legacyDoc } from './document-access-tenant.test-support';

describe.each([
  ['branch_manager', { ok: false, code: 'FORBIDDEN', message: 'Forbidden' }],
  ['agent', { ok: false, code: 'NOT_FOUND', message: 'Document not found' }],
])('%s document content veto', (role, denial) => {
  it.each([
    { mode: 'signed_url' as const, disposition: 'attachment' as const },
    { mode: 'download' as const, disposition: 'inline' as const },
    { mode: 'download' as const, disposition: 'attachment' as const },
  ])('denies $mode/$disposition before reads, grants or storage', async options => {
    const session = user('member-1', role);
    // Ownership, upload history and grants confer no document access for either role.
    session.user.caseScopedAccessGrants = [
      {
        accessTenantId: 'tenant-a',
        actorId: 'member-1',
        caseId: 'claim-1',
        documentClasses: ['legal'],
      },
    ];
    const doc = legacyDoc({ category: 'legal' });
    setupLocalReads([], [{ doc, ...claimRow }]);
    vi.mocked(hasDurableCaseScopedDocumentGrant).mockResolvedValue(true);
    vi.mocked(lookupCrossGrantDoc).mockResolvedValue({
      kind: 'legacy',
      doc: doc as never,
      homeTenantId: 'tenant-a',
    });
    for (const documentId of ['doc-1', 'arbitrary-missing-document']) {
      await expect(
        getDocumentAccessCore({
          authority: sessionAuthority(session),
          deps,
          session,
          documentId,
          ...options,
        })
      ).resolves.toEqual(denial);
    }
    expect(runner).not.toHaveBeenCalled();
    expect(txDb.select).not.toHaveBeenCalled();
    expect(baseDb.select).not.toHaveBeenCalled();
    expect(hasDurableCaseScopedDocumentGrant).not.toHaveBeenCalled();
    expect(lookupCrossGrantDoc).not.toHaveBeenCalled();
    expect(deps.storage.createSignedUrl).not.toHaveBeenCalled();
    expect(deps.storage.download).not.toHaveBeenCalled();
  });
});

describe('getDocumentAccessCore normal-tenant transaction', () => {
  it.each([
    { label: 'explicit-tenant owner', session: user('member-1', 'member'), doc: legacyDoc() },
    {
      label: 'null-legacy owner',
      session: user('member-1', 'member'),
      doc: legacyDoc({ accessTenantId: null }),
    },
    { label: 'assigned staff', session: user('staff-1', 'staff'), doc: legacyDoc() },
  ])('returns the exact DTO to the $label', async ({ session, doc }) => {
    setupLocalReads([], [{ doc, ...claimRow }]);

    await expect(access(session)).resolves.toEqual({
      ok: true,
      document: doc,
      storageFamily: 'claims',
      tenantId: 'tenant-a',
      audit: {
        action: 'document.download',
        entityType: 'claim_document',
        entityId: 'doc-1',
        actorRole: session.user.role,
        metadata: {
          claimId: 'claim-1',
          bucket: 'claim-evidence',
          filePath: 'pii/tenants/tenant-a/claims/claim-1/doc-1.pdf',
          fileType: 'application/pdf',
          fileSize: 1024,
          disposition: 'attachment',
        },
      },
    });
    expect(tenantContextOf(runner.mock.calls[0]?.[0])).toEqual({
      accessTenantId: 'tenant-a',
      role: session.user.role,
      tenantId: 'tenant-a',
    });
    expect(baseDb.select).not.toHaveBeenCalled();
    expect(lookupCrossGrantDoc).not.toHaveBeenCalled();
  });

  it.each([
    { label: 'wrong owner', session: user('member-2', 'member') },
    { label: 'unassigned same-branch staff', session: user('staff-2', 'staff') },
  ])('denies the $label inside the transaction without fallback', async ({ session }) => {
    setupLocalReads([], [{ doc: legacyDoc(), ...claimRow }]);

    await expect(access(session)).resolves.toEqual({
      ok: false,
      code: 'FORBIDDEN',
      message: 'Forbidden',
    });
    expect(hasDurableCaseScopedDocumentGrant).toHaveBeenCalledWith(
      expect.objectContaining({
        accessTenantId: 'tenant-a',
        actorId: session.user.id,
        caseId: 'claim-1',
        db: txDb,
      })
    );
    expect(baseDb.select).not.toHaveBeenCalled();
    expect(lookupCrossGrantDoc).not.toHaveBeenCalled();
  });

  it('keeps same-tenant durable grants on the pass-through tenant transaction', async () => {
    vi.mocked(hasDurableCaseScopedDocumentGrant).mockImplementationOnce(async args => {
      expect(tenantTx.active).toBe(true);
      expect(args.db).toBe(txDb);
      return true;
    });
    setupLocalReads([], [{ doc: legacyDoc({ category: 'legal' }), ...claimRow }]);

    await expect(access(user('staff-2', 'staff'))).resolves.toEqual(
      expect.objectContaining({ ok: true, tenantId: 'tenant-a' })
    );
    expect(lookupCrossGrantDoc).not.toHaveBeenCalled();
  });

  it('uses the effective access tenant, not the session compatibility tenant', async () => {
    setupLocalReads([], []);

    await access({
      user: {
        id: 'member-1',
        role: 'member',
        tenantId: 'tenant-legal',
        accessTenantId: 'tenant-a',
      },
    });

    expect(tenantContextOf(runner.mock.calls[0]?.[0])).toEqual({
      accessTenantId: 'tenant-a',
      role: 'member',
      tenantId: 'tenant-a',
    });
  });
});
