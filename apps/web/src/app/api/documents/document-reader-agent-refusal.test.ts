import { describe, expect, it, vi } from 'vitest';
import { canReadLegacyClaimDocument } from './claim-document-access';
import { claimRow, legacyDoc } from './document-access-tenant.test-support';
import { readCrossGrantDocumentAccess, readLocalDocumentAccess } from './document-access-reads';
import { canReadPolymorphicDocument } from './polymorphic-document-access';

const member = { id: claimRow.claimOwnerId, role: 'member' };
const staff = { id: claimRow.claimStaffId, role: 'staff' };
const doc = legacyDoc({ category: 'legal' });
const tenantId = doc.tenantId;
const request = {
  documentId: doc.id,
  finalDisposition: 'attachment',
  mode: 'download',
  tenantId,
} as const;
const concealed = { ok: false, code: 'NOT_FOUND', message: 'Document not found' };

function selectRows(...results: unknown[][]) {
  const select = vi.fn();
  for (const rows of results) {
    const chain = { leftJoin: () => chain, where: () => Promise.resolve(rows) };
    select.mockReturnValueOnce({ from: () => chain });
  }
  return select;
}

describe('direct document readers refuse agents before querying', () => {
  it('refuses the local reader before looking up an existing document', async () => {
    const select = selectRows([], [{ doc, ...claimRow }], [], [{ doc, ...claimRow }]);
    const read = (user: typeof member) =>
      readLocalDocumentAccess({
        ...request,
        db: { select } as never,
        session: { user },
        userRole: user.role,
      });

    await expect(read({ ...member, role: 'agent' })).resolves.toEqual(concealed);
    expect(select).not.toHaveBeenCalled();
    for (const user of [member, staff]) {
      await expect(read(user)).resolves.toMatchObject({ ok: true, document: doc, tenantId });
    }
    expect(select).toHaveBeenCalledTimes(4);
  });

  it('refuses the cross-grant reader before opening a transaction or reading grants', async () => {
    const homeTenantId = 'tenant-home';
    const grant = {
      tenantId: homeTenantId,
      accessTenantId: tenantId,
      actorId: staff.id,
      caseId: doc.claimId,
      documentClasses: ['legal'],
    };
    const polyDoc = {
      id: doc.id,
      tenantId: homeTenantId,
      entityType: 'claim',
      entityId: doc.claimId,
      category: doc.category,
      storagePath: doc.filePath,
    };
    const tx = {
      select: selectRows([grant], [{ caseLifecycleState: 'submitted' }], [polyDoc], [grant]),
      execute: vi.fn(),
    };
    const transaction = vi.fn((read: (db: typeof tx) => Promise<unknown>) => read(tx));
    const read = (user: typeof staff) =>
      readCrossGrantDocumentAccess({
        ...request,
        db: { ...tx, transaction } as never,
        session: { user },
        userRole: user.role,
      });

    await expect(read({ ...staff, role: 'agent' })).resolves.toEqual(concealed);
    expect(transaction).not.toHaveBeenCalled();
    expect(tx.execute).not.toHaveBeenCalled();
    expect(tx.select).not.toHaveBeenCalled();
    await expect(read(staff)).resolves.toMatchObject({
      ok: true,
      document: { id: doc.id },
      tenantId: homeTenantId,
    });
    expect(tx.select).toHaveBeenCalledTimes(4);
  });

  it('refuses the legacy reader before looking up an otherwise valid durable grant', async () => {
    const grantHolder = { id: 'grant-holder', role: 'staff' };
    const select = selectRows([
      {
        accessTenantId: tenantId,
        actorId: grantHolder.id,
        caseId: doc.claimId,
        documentClasses: ['legal'],
      },
    ]);
    const claim = {
      branchId: claimRow.claimBranchId,
      caseLifecycleState: claimRow.claimCaseLifecycleState,
      ownerId: claimRow.claimOwnerId,
      staffId: claimRow.claimStaffId,
    };
    const read = (user: typeof member) =>
      canReadLegacyClaimDocument({
        claim,
        db: { select } as never,
        document: doc,
        session: { user },
        tenantId,
        userRole: user.role,
      });

    for (const user of [member, grantHolder]) {
      await expect(read({ ...user, role: 'agent' })).resolves.toBe(false);
    }
    expect(select).not.toHaveBeenCalled();
    await expect(read(member)).resolves.toBe(true);
    await expect(read(grantHolder)).resolves.toBe(true);
    expect(select).toHaveBeenCalledOnce();
  });

  it('refuses the polymorphic reader before an owner lookup or uploader access', async () => {
    const polyDoc = {
      id: doc.id,
      entityId: doc.claimId,
      entityType: 'claim',
      uploadedBy: member.id,
    };
    const select = selectRows([claimRow]);
    const read = (user: typeof member) =>
      canReadPolymorphicDocument({
        db: { select } as never,
        polyDoc,
        session: { user },
        tenantId,
        userRole: user.role,
      });

    for (const user of [member, staff]) {
      await expect(read({ ...user, role: 'agent' })).resolves.toBe(false);
    }
    expect(select).not.toHaveBeenCalled();
    await expect(read(member)).resolves.toBe(true);
    await expect(read(staff)).resolves.toBe(true);
    expect(select).toHaveBeenCalledOnce();
  });
});
