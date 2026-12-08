import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { describe, expect, it } from 'vitest';
// The support module registers the module mocks, so it loads before the module under test.
import {
  adminAuthority,
  authority,
  DOCUMENT_VALUES,
  hoisted,
  MEMBER_WITH_CONSENT,
  params,
  useClaimDocumentWriteContext,
} from './claim-document-write-context.test-support';
import {
  ClaimDocumentActorRoleError,
  ClaimDocumentTenantAuthorityError,
  persistClaimDocumentMetadata,
} from './claim-document-write';

useClaimDocumentWriteContext();

describe('persistClaimDocumentMetadata ordinary tenant context', () => {
  it('writes member metadata on the member tenant transaction only', async () => {
    const created = await persistClaimDocumentMetadata(params({ actorRole: 'member' }));

    expect(created).toBe(true);
    expect(hoisted.contexts).toHaveLength(1);
    expect(hoisted.contexts[0]).toBe(authority);
    expect(hoisted.globalTransaction).not.toHaveBeenCalled();
    expect(hoisted.committed).toEqual([{ table: 'claim_documents', values: DOCUMENT_VALUES }]);
  });

  it('keeps the trusted admin role rather than attributing it to a member', async () => {
    const created = await persistClaimDocumentMetadata(
      params({ authority: adminAuthority, actorRole: 'admin', userId: 'admin-1' })
    );

    expect(created).toBe(true);
    expect(hoisted.contexts).toHaveLength(1);
    expect(hoisted.contexts[0]).toBe(adminAuthority);
    expect(hoisted.committed).toEqual([
      { table: 'claim_documents', values: { ...DOCUMENT_VALUES, uploadedBy: 'admin-1' } },
    ]);
  });

  it('commits the opted-in consent row atomically with the document', async () => {
    await persistClaimDocumentMetadata(params(MEMBER_WITH_CONSENT));

    expect(hoisted.withTenantContext).toHaveBeenCalledTimes(1);
    expect(hoisted.committed.map(write => write.table)).toEqual([
      'claim_documents',
      'claim_document_ai_extraction_consents',
    ]);
    expect(hoisted.committed[1]?.values).toEqual(
      expect.objectContaining({
        actorId: 'member-1',
        claimId: 'claim-1',
        documentId: 'doc-1',
        privacyVersion: 'privacy-2026-05',
        status: 'accepted',
        subjectId: 'member-1',
        tenantId: 'tenant-1',
      })
    );
  });

  it.each(['claim_documents', 'claim_document_ai_extraction_consents'])(
    'rolls back every write when the %s insert is rejected',
    async failingTable => {
      hoisted.failTable.value = failingTable;

      await expect(persistClaimDocumentMetadata(params(MEMBER_WITH_CONSENT))).rejects.toThrow(
        'row-level security'
      );
      expect(hoisted.committed).toEqual([]);
      expect(hoisted.globalTransaction).not.toHaveBeenCalled();
    }
  );

  it('fails closed before any transaction when the authority is for another tenant', async () => {
    await expect(
      persistClaimDocumentMetadata(
        params({ actorRole: 'member', authority: mintTestTenantAuthority('tenant-2') })
      )
    ).rejects.toBeInstanceOf(ClaimDocumentTenantAuthorityError);
    expect(hoisted.withTenantContext).not.toHaveBeenCalled();
    expect(hoisted.committed).toEqual([]);
  });

  it('fails closed before any transaction without a trusted ordinary role', async () => {
    await expect(persistClaimDocumentMetadata(params())).rejects.toBeInstanceOf(
      ClaimDocumentActorRoleError
    );
    expect(hoisted.withTenantContext).not.toHaveBeenCalled();
    expect(hoisted.globalTransaction).not.toHaveBeenCalled();
  });
});
