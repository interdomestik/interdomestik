import { describe, expect, it } from 'vitest';
import { hoisted, mockLegacyDocumentAccess, mockSelectChain } from './route.test-support';
import { GET } from './route';
import { GET as download } from './download/route';

describe('GET /api/documents/[id]', () => {
  it.each([
    ['polymorphic claim', { entityType: 'claim', entityId: 'claim-1' }],
    ['personal', { entityType: 'member', entityId: 'user-1' }],
    ['policy', { entityType: 'policy', entityId: 'policy-1' }],
    ['legacy', null],
    ['soft-deleted', { entityType: 'claim', deletedAt: new Date() }],
    ['foreign', { entityType: 'claim', tenantId: 'foreign' }],
    ['missing', null],
  ])(
    'conceals %s documents before every lookup, audit lookup or storage operation',
    async (label, row) => {
      const id = label.replaceAll(' ', '-');
      const url = `http://localhost:3000/api/documents/${id}`;
      hoisted.getSession.mockResolvedValue({
        user: { id: 'user-1', role: 'agent', tenantId: 'tenant_mk' },
      });
      if (row) {
        mockSelectChain.where.mockResolvedValue([{ id, uploadedBy: 'user-1', ...row }]);
      } else if (label === 'legacy') {
        mockLegacyDocumentAccess();
      }

      for (const [handle, path] of [
        [GET, url],
        [download, `${url}/download`],
        [download, `${url}/download?disposition=inline`],
      ] as const) {
        const response = await handle(new Request(path), { params: Promise.resolve({ id }) });
        expect(response.status).toBe(404);
        expect(await response.text()).toBe('{"error":"Document not found"}');
        expect(response.headers.has('content-disposition')).toBe(false);
      }
      expect(hoisted.dbSelect).not.toHaveBeenCalled();
      expect(hoisted.createSignedUrl).not.toHaveBeenCalled();
      expect(hoisted.storageDownload).not.toHaveBeenCalled();
      expect(hoisted.logAuditEvent).toHaveBeenCalledTimes(3);
      for (const [event] of hoisted.logAuditEvent.mock.calls) {
        expect(event).toMatchObject({
          action: 'document.forbidden',
          actorRole: 'agent',
          entityId: id,
        });
        expect(event.metadata).toEqual({ error: 'Document not found' });
      }
    }
  );

  it.each(['legacy', 'polymorphic'])(
    'keeps %s read, preview and download for a draft owner promoted to staff',
    async representation => {
      const url = 'http://localhost:3000/api/documents/doc-1';
      const params = Promise.resolve({ id: 'doc-1' });
      const owner = { id: 'user-1', tenantId: 'tenant_mk' };
      const draft = { claimOwnerId: owner.id, claimCaseLifecycleState: 'draft' };
      const storagePath = 'pii/tenants/tenant_mk/claims/claim-1/file.pdf';
      const poly = {
        id: 'doc-1',
        entityType: 'claim',
        entityId: 'claim-1',
        storagePath,
        fileName: 'file.pdf',
        uploadedBy: 'someone-else',
      };
      const legacy = {
        ...draft,
        doc: {
          id: 'doc-1',
          claimId: 'claim-1',
          bucket: 'claim-evidence',
          filePath: storagePath,
          name: 'file.pdf',
          uploadedBy: 'someone-else',
        },
      };
      const paths = [
        [GET, url],
        [download, `${url}/download`],
        [download, `${url}/download?disposition=inline`],
      ] as const;

      hoisted.getSession.mockResolvedValue({ user: { ...owner, role: 'agent' } });
      for (const [handle, path] of paths) {
        const response = await handle(new Request(path), { params });
        expect(response.status).toBe(404);
        expect(await response.text()).toBe('{"error":"Document not found"}');
      }
      expect(hoisted.dbSelect).not.toHaveBeenCalled();

      for (const role of ['member', 'staff']) {
        hoisted.getSession.mockResolvedValue({ user: { ...owner, role } });
        for (const [handle, path] of paths) {
          mockSelectChain.where
            .mockResolvedValueOnce(representation === 'legacy' ? [] : [poly])
            .mockResolvedValueOnce(representation === 'legacy' ? [legacy] : [draft]);
          const response = await handle(new Request(path), { params });
          expect(response.status).toBe(200);
        }
      }
      expect(hoisted.dbSelect).toHaveBeenCalledTimes(12);
      expect(hoisted.createSignedUrl).toHaveBeenCalledTimes(2);
      expect(hoisted.storageDownload).toHaveBeenCalledTimes(4);
    }
  );
});
