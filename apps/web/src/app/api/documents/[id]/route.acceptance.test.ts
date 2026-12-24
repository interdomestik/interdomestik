import { refuseAcceptance } from '@/test/member-acceptance.test-support';
import { describe, expect, it } from 'vitest';
import { hoisted, mockLegacyDocumentAccess } from './route.test-support';
import { GET } from './route';
import { GET as download } from './download/route';

const url = 'http://localhost:3000/api/documents/doc-1';
const entries = [
  ['signed URL', GET, url],
  ['download', download, `${url}/download`],
  ['inline preview', download, `${url}/download?disposition=inline`],
] as const;

describe('document access before the legal documents are accepted', () => {
  describe.each(['member', 'user'])('for the raw %s role', role => {
    it.each(entries)('refuses the %s of an own document', async (_name, handle, path) => {
      hoisted.getSession.mockResolvedValue({
        user: { id: 'user-1', role, tenantId: 'tenant_mk' },
      });
      mockLegacyDocumentAccess();
      refuseAcceptance();

      const response = await handle(new Request(path), {
        params: Promise.resolve({ id: 'doc-1' }),
      });

      expect(response.status).toBe(403);
      await expect(response.json()).resolves.toEqual({ error: 'acceptance_required' });
      expect(hoisted.dbSelect).not.toHaveBeenCalled();
      expect(hoisted.createSignedUrl).not.toHaveBeenCalled();
      expect(hoisted.storageDownload).not.toHaveBeenCalled();
    });
  });
});
