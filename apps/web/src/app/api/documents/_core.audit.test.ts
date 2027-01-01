import { Blob } from 'node:buffer';
import { Console } from 'node:console';
import { Writable } from 'node:stream';
import { inspect } from 'node:util';
import { dbAdmin } from '@interdomestik/database/db';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { DrizzleQueryError } from 'drizzle-orm';
import postgres from 'postgres';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  appendCaseGrantDocumentAudit: vi.fn(),
  authorizeSessionTenant: vi.fn(),
  logAuditEvent: vi.fn(),
}));

vi.mock('@interdomestik/database', () => ({
  appendCaseGrantDocumentAudit: mocks.appendCaseGrantDocumentAudit,
}));

vi.mock('@/lib/tenant-authority.server', () => ({
  authorizeSessionTenant: mocks.authorizeSessionTenant,
}));

vi.mock('@/lib/audit', () => ({ logAuditEvent: mocks.logAuditEvent }));
vi.mock('@/lib/db.server', () => ({ db: {} }));
vi.mock('@/lib/rate-limit', () => ({ enforceRateLimit: () => null }));
vi.mock('@/lib/storage/service-role', () => ({
  usesDeterministicE2EStorage: () => false,
  createTenantSignedDownloadUrl: () => ({
    data: { signedUrl: 'https://signed.example.test/file' },
  }),
  downloadTenantObject: () => ({ data: new Blob(['synthetic bytes']) }),
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, read: () => unknown) => read(),
}));
vi.mock('./document-access-reads', () => ({
  readLocalDocumentAccess: () => null,
  readCrossGrantDocumentAccess: ({ mode, finalDisposition, userRole }: DocumentReadArgs) => {
    const document = {
      id: 'doc-1',
      claimId: 'claim-1',
      name: 'sample.pdf',
      bucket: 'claim-evidence',
      filePath: 'synthetic/sample.pdf',
      fileType: 'application/pdf',
      fileSize: 15,
      uploadedBy: 'user-1',
    };
    return {
      ok: true,
      tenantId: 'tenant_home',
      storageFamily: 'claims',
      document,
      audit: buildDocumentAudit({
        mode,
        disposition: finalDisposition,
        actorRole: userRole,
        document,
        documentId: document.id,
      }),
    };
  },
}));

import { logAllowedDocumentAccess, logDeniedDocumentAccess } from './_core';
import { GET as download } from './[id]/download/route';
import { GET as metadata } from './[id]/route';
import { buildDocumentAudit, type DocumentReadArgs } from './document-access-model';

const headers = new Headers({ 'user-agent': 'test' });
const session = { user: { id: 'user-1', role: 'staff' } } as never;
const authority = mintTestTenantAuthority('tenant_access', { userId: 'user-1', role: 'staff' });

function allowed(tenantId: string, claimId: string | null = 'claim-1') {
  return {
    ok: true,
    tenantId,
    document: { id: 'doc-1', claimId },
    audit: {
      action: 'document.view',
      actorRole: 'staff',
      entityId: 'doc-1',
      entityType: 'claim_document',
      metadata: { disposition: 'inline' },
    },
  } as never;
}

describe('document access audit authority', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.authorizeSessionTenant.mockResolvedValue({ session, authority });
  });

  it('records a local read under the session authority without extra metadata', async () => {
    await logAllowedDocumentAccess({
      access: allowed('tenant_access'),
      headers,
      logAuditEvent: mocks.logAuditEvent,
      session,
    });

    expect(mocks.authorizeSessionTenant).toHaveBeenCalledWith(headers);
    const [event] = mocks.logAuditEvent.mock.calls[0];
    expect(event.authority).toBe(authority);
    expect(event.metadata).toEqual({ disposition: 'inline' });
  });

  it('records a cross-tenant grant read in the home tenant through the case-grant append', async () => {
    mocks.appendCaseGrantDocumentAudit.mockResolvedValue(true);

    await logAllowedDocumentAccess({
      access: allowed('tenant_home'),
      headers,
      logAuditEvent: mocks.logAuditEvent,
      session,
    });

    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
    const [reader, event] = mocks.appendCaseGrantDocumentAudit.mock.calls[0];
    expect(reader).toBe(authority);
    expect(event).toEqual({
      homeTenantId: 'tenant_home',
      documentId: 'doc-1',
      source: 'claim_documents',
      action: 'document.view',
      entityType: 'claim_document',
      metadata: { disposition: 'inline' },
    });
  });

  it('names the documents table for a polymorphic grant read, which carries no claim', async () => {
    mocks.appendCaseGrantDocumentAudit.mockResolvedValue(true);

    await logAllowedDocumentAccess({
      access: allowed('tenant_home', null),
      headers,
      logAuditEvent: mocks.logAuditEvent,
      session,
    });

    expect(mocks.appendCaseGrantDocumentAudit.mock.calls[0][1].source).toBe('documents');
  });

  it.each([
    ['refused', () => Promise.resolve(false)],
    ['failing', () => Promise.reject(new Error('db down'))],
  ])('a %s case-grant append never falls back to another tenant', async (_label, outcome) => {
    mocks.appendCaseGrantDocumentAudit.mockImplementation(outcome);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await logAllowedDocumentAccess({
      access: allowed('tenant_home'),
      headers,
      logAuditEvent: mocks.logAuditEvent,
      session,
    });

    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalled();
    error.mockRestore();
  });

  it('records a forbidden read under the session authority', async () => {
    await logDeniedDocumentAccess({
      access: { ok: false, code: 'FORBIDDEN', message: 'Forbidden' } as never,
      documentId: 'doc-1',
      headers,
      logAuditEvent: mocks.logAuditEvent,
      session,
    });

    const [event] = mocks.logAuditEvent.mock.calls[0];
    expect(event).toMatchObject({ action: 'document.forbidden', entityId: 'doc-1' });
    expect(event.authority).toBe(authority);
  });

  it.each([
    ['no session', () => Promise.resolve(null)],
    ['another user', () => Promise.resolve({ session: { user: { id: 'user-2' } }, authority })],
    ['a session without tenant', () => Promise.reject(new Error('Missing tenant'))],
  ])('writes no audit row under %s', async (_label, resolve) => {
    mocks.authorizeSessionTenant.mockImplementationOnce(resolve);
    const error = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    await logAllowedDocumentAccess({
      access: allowed('tenant_access'),
      headers,
      logAuditEvent: mocks.logAuditEvent,
      session,
    });

    expect(mocks.logAuditEvent).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });
});

describe('document delivery when the home audit insert fails', () => {
  beforeAll(async () => {
    const { appendCaseGrantDocumentAudit } =
      await vi.importActual<typeof import('@interdomestik/database')>('@interdomestik/database');
    mocks.appendCaseGrantDocumentAudit.mockImplementation(appendCaseGrantDocumentAudit);
  }, 60_000);

  it.each([
    ['metadata', metadata, '', 'document.signed_url_issued'],
    ['download', download, '/download', 'document.download'],
    ['inline preview', download, '/download?disposition=inline', 'document.view'],
  ] as const)(
    'preserves the %s response and logs only the safe failure',
    async (_label, get, suffix, action) => {
      const documentSession = { user: { id: 'user-1', role: 'staff', tenantId: 'tenant_access' } };
      mocks.authorizeSessionTenant.mockResolvedValue({
        session: documentSession,
        authority: mintTestTenantAuthority('tenant_access', {
          userId: 'user-1',
          role: 'staff',
          purpose: 'session',
        }),
      });

      const driver: Error = Reflect.construct(postgres.PostgresError, [
        {
          message: 'audit_canary_driver',
          code: '23514',
          severity: 'ERROR',
          detail: 'audit_canary_detail',
          file: 'audit_canary_filename',
          address: '/tmp/audit_canary_socket',
          cause: new Error('audit_canary_nested'),
          custom: 'audit_canary_custom',
        },
      ]);
      driver.name = 'e'; // A bundled driver can have a minified class name.
      const failure = new DrizzleQueryError('audit_canary_sql', ['audit_canary_params'], driver);
      const limit = vi.fn().mockResolvedValue([{ caseId: 'claim-1', id: 'grant-1' }]);
      const chain = { from: () => ({ where: () => ({ limit }) }) };
      const values = vi.fn().mockResolvedValueOnce(undefined).mockRejectedValueOnce(failure);
      const select = vi.spyOn(dbAdmin, 'select').mockReturnValue(chain as never);
      const insert = vi.spyOn(dbAdmin, 'insert').mockReturnValue({ values } as never);
      let line = '';
      const output = new Writable({
        write(chunk: Buffer, _encoding, callback) {
          line += chunk.toString();
          callback();
        },
      });
      const destination = new Console({ stdout: output, stderr: output, colorMode: false });
      const log = vi
        .spyOn(console, 'error')
        .mockImplementation((...args) => destination.error(...args));
      const request = () =>
        get(new Request(`http://localhost/api/documents/doc-1${suffix}`), {
          params: Promise.resolve({ id: 'doc-1' }),
        });

      try {
        const success = await request();
        const failedAudit = await request();
        expect(values).toHaveBeenCalledTimes(2);
        expect(success.status).toBe(200);
        expect(failedAudit.status).toBe(success.status);
        expect([...failedAudit.headers]).toEqual([...success.headers]);
        const [successBody, failedBody] = await Promise.all([success.text(), failedAudit.text()]);
        expect(failedBody).toBe(successBody);
        expect(mocks.logAuditEvent).not.toHaveBeenCalled();
        expect(log).toHaveBeenCalledExactlyOnceWith(
          `[Audit] ${action} not recorded:`,
          expect.any(Error)
        );
        const call = log.mock.calls[0];
        const options = { depth: null, showHidden: true };
        expect(inspect(call[1], options)).not.toMatch(/audit_canary/u);
        expect(line).not.toMatch(/audit_canary/u);
        expect(line).toContain('23514');
      } finally {
        log.mockRestore();
        insert.mockRestore();
        select.mockRestore();
      }
    }
  );
});
