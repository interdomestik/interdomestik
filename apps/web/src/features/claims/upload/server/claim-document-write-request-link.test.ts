import { describe, expect, it } from 'vitest';
// The support module registers the module mocks, so it loads before the module under test.
import {
  authority,
  CLAIM_ROW,
  hoisted,
  notifyAnswered,
  params,
  REQUEST_ID,
  useClaimDocumentWriteContext,
} from './claim-document-write-context.test-support';
import {
  ClaimDocumentActorRoleError,
  InformationRequestUploadConflictError,
  persistClaimDocumentMetadata,
} from './claim-document-write';

useClaimDocumentWriteContext();

describe('persistClaimDocumentMetadata request-linked path', () => {
  const linked = { informationRequestId: REQUEST_ID };

  it('keeps the member context, ownership locks, evidence link, and audit row', async () => {
    hoisted.selectRows.push([{ id: REQUEST_ID }]);

    const created = await persistClaimDocumentMetadata(params(linked));

    expect(created).toBe(true);
    expect(hoisted.contexts).toHaveLength(1);
    expect(hoisted.contexts[0]).toBe(authority);
    expect(hoisted.committed.map(write => write.table)).toEqual([
      'claim_documents',
      'claim_information_request_evidence',
      'audit_log',
    ]);
    expect(hoisted.committed[1]?.values).toEqual({
      tenantId: 'tenant-1',
      claimId: 'claim-1',
      requestId: REQUEST_ID,
      documentId: 'doc-1',
      submittedByMemberId: 'member-1',
    });
    expect(hoisted.committed[2]?.values).toEqual(
      expect.objectContaining({
        action: 'claim_information_request.evidence_submitted',
        actorId: 'member-1',
        actorRole: 'member',
        entityId: REQUEST_ID,
        metadata: { documentId: 'doc-1' },
      })
    );
    expect(notifyAnswered).toHaveBeenCalledExactlyOnceWith(
      expect.anything(),
      expect.objectContaining({
        tenantId: 'tenant-1',
        claimId: 'claim-1',
        requestId: REQUEST_ID,
        documentId: 'doc-1',
      })
    );
  });

  it.each([
    {
      label: 'another owner',
      claimRows: [{ ...CLAIM_ROW, userId: 'member-2' }],
      requestRows: [{ id: REQUEST_ID }],
    },
    {
      label: 'a closed or missing request',
      claimRows: [CLAIM_ROW],
      requestRows: [],
    },
  ])('rejects $label without partial writes', async ({ claimRows, requestRows }) => {
    hoisted.selectRows.splice(0, hoisted.selectRows.length, claimRows, requestRows);

    await expect(
      persistClaimDocumentMetadata(params({ ...linked, actorRole: 'member' }))
    ).rejects.toBeInstanceOf(InformationRequestUploadConflictError);
    expect(hoisted.committed).toEqual([]);
  });

  it('refuses a non-member role for member-only request evidence', async () => {
    await expect(
      persistClaimDocumentMetadata(params({ ...linked, actorRole: 'staff' }))
    ).rejects.toBeInstanceOf(ClaimDocumentActorRoleError);
    expect(hoisted.withTenantContext).not.toHaveBeenCalled();
  });
});
