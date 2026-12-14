import { expect, vi } from 'vitest';
import type { SessionDTO } from '@/app/api/documents/document-access-model';
import { buildEvidenceStoragePath } from '@/features/claims/upload/server/storage-path';
import { resolveEvidenceBucketName } from '@/lib/storage/evidence-bucket';

type DocumentFixture = {
  accessTenant: string;
  homeTenant: string;
  claimId: string;
  ownerId: string;
  staffId: string;
  foreignStaffId: string;
  otherMemberId: string;
  agentId: string;
};

export async function proveOfficeDocumentRead(fixture: DocumentFixture) {
  const { agentClients, claimDocuments, dbAdmin, eq } = await import('@interdomestik/database');
  const { withTenantAuthority } = await import('@interdomestik/database/tenant-authority-context');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { readLocalDocumentAccess } = await import('@/app/api/documents/document-access-reads');
  const {
    accessTenant,
    homeTenant,
    claimId,
    ownerId,
    staffId,
    foreignStaffId,
    otherMemberId,
    agentId,
  } = fixture;
  const documentId = `${claimId}-document`;
  const linkId = `${claimId}-agent-link`;
  const bucket = resolveEvidenceBucketName();
  const name = 'Office synthetic evidence.pdf';

  const read = (tenantId: string, userId: string, role: 'staff' | 'agent' | 'member') => {
    const session: SessionDTO = { user: { id: userId, tenantId, role } };
    const authority = mintTestTenantAuthority(tenantId, { userId, role });
    return withTenantAuthority(authority, async db => {
      // Count reader calls after the restricted transaction has set its RLS context.
      const select = vi.spyOn(db, 'select');
      const execute = vi.spyOn(db, 'execute');
      const transaction = vi.spyOn(db, 'transaction');
      try {
        const result = await readLocalDocumentAccess({
          db,
          session,
          tenantId,
          userRole: role,
          mode: 'download',
          finalDisposition: 'attachment',
          documentId,
        });
        if (role === 'agent') {
          expect(select).not.toHaveBeenCalled();
          expect(execute).not.toHaveBeenCalled();
          expect(transaction).not.toHaveBeenCalled();
        } else {
          expect(select).toHaveBeenCalled();
        }
        return result;
      } finally {
        transaction.mockRestore();
        execute.mockRestore();
        select.mockRestore();
      }
    });
  };

  try {
    await dbAdmin.insert(agentClients).values({
      id: linkId,
      tenantId: accessTenant,
      agentId,
      memberId: ownerId,
      status: 'active',
    });
    await dbAdmin.insert(claimDocuments).values({
      id: documentId,
      tenantId: accessTenant,
      accessTenantId: accessTenant,
      claimId,
      name,
      bucket,
      filePath: buildEvidenceStoragePath({
        bucket,
        claimId,
        fileId: documentId,
        fileName: name,
        shape: 'assigned',
        tenantId: accessTenant,
      }),
      fileType: 'application/pdf',
      fileSize: 32,
      uploadedBy: ownerId,
    });

    const allowed = { ok: true, document: { id: documentId, claimId }, tenantId: accessTenant };
    await expect(read(accessTenant, staffId, 'staff')).resolves.toMatchObject(allowed);
    const concealed = { ok: false, code: 'NOT_FOUND', message: 'Document not found' };
    await expect(read(accessTenant, agentId, 'agent')).resolves.toEqual(concealed);
    await expect(read(accessTenant, ownerId, 'member')).resolves.toMatchObject(allowed);
    // RLS and the application gate may hide an existing document in different ways.
    const noDocument = (result: Awaited<ReturnType<typeof read>>) => {
      if (result === null) return;
      expect(result).toEqual({ ok: false, code: 'FORBIDDEN', message: 'Forbidden' });
    };
    noDocument(await read(accessTenant, otherMemberId, 'member'));
    expect(await read(homeTenant, foreignStaffId, 'staff')).toBeNull();

    await dbAdmin
      .update(agentClients)
      .set({ status: 'inactive' })
      .where(eq(agentClients.id, linkId));
    await expect(read(accessTenant, agentId, 'agent')).resolves.toEqual(concealed);
  } finally {
    await dbAdmin.delete(claimDocuments).where(eq(claimDocuments.id, documentId));
    await dbAdmin.delete(agentClients).where(eq(agentClients.id, linkId));
  }
}
