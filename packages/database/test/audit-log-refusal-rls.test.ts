import assert from 'node:assert/strict';
import test from 'node:test';
import { inspect } from 'node:util';

import { eq, sql } from 'drizzle-orm';

import { auditLog, caseScopedAccessGrants, documents, user } from '../src/schema';
import { grantRow } from './case-scoped-access-grants-rls-fixture';
import { quoteIdentifier, TEST_DB_ROLE } from './rls-test-connection';
import {
  KS_TENANT_ID,
  MK_TENANT_ID,
  openS8RestrictedSession,
  type S8RestrictedSession,
} from './s8-claim-restricted-rls.fixture';

// WP-02: the action wrapper records every authenticated refusal as one `action.refused` audit row
// written under the caller's own authority (design §5.2). Proved here on the real database under
// the restricted role: the caller's tenant writes its row, cannot write one for another tenant,
// and another tenant cannot read it.

type PgFailure = { code?: unknown; message?: unknown; cause?: unknown };

// The row policy itself refused the write (SQLSTATE 42501, row-level security), not a connection,
// constraint or any other failure.
function rowPolicyRejection(error: unknown): boolean {
  for (let current = error as PgFailure | undefined; current;) {
    if (current.code === '42501' && /row-level security/iu.test(String(current.message)))
      return true;
    current = current.cause as PgFailure | undefined;
  }
  return false;
}

async function verifyHomeDocumentAudit({ adminDb, fixture }: S8RestrictedSession): Promise<void> {
  const [{ appendCaseGrantDocumentAudit }, { mintTestTenantAuthority }] = await Promise.all([
    import('../src/case-grant-document-audit'),
    import('../src/testing/tenant-authority'),
  ]);
  const documentId = fixture.newId('home_audit_document');
  const grantId = fixture.newId('home_audit_grant');
  const fileName = 'audit_canary_filename.pdf';
  const reader = mintTestTenantAuthority(MK_TENANT_ID, {
    userId: fixture.mk.userId,
    role: 'staff',
  });
  const event = {
    homeTenantId: KS_TENANT_ID,
    documentId,
    source: 'documents',
    action: 'document.view',
    entityType: 'claim_document',
    metadata: { fileName },
  } as const;
  const rows = () => adminDb.select().from(auditLog).where(eq(auditLog.entityId, documentId));
  const grant = eq(caseScopedAccessGrants.id, grantId);

  try {
    await adminDb.update(user).set({ role: 'staff' }).where(eq(user.id, fixture.mk.userId));
    await adminDb.insert(documents).values({
      id: documentId,
      tenantId: KS_TENANT_ID,
      entityType: 'claim',
      entityId: fixture.ks.claimId,
      fileName,
      mimeType: 'application/pdf',
      fileSize: 15,
      storagePath: `pii/tenants/${KS_TENANT_ID}/claims/${fixture.ks.claimId}/${documentId}.pdf`,
      category: 'legal',
      uploadedBy: fixture.ks.userId,
    });
    await adminDb.insert(caseScopedAccessGrants).values({
      ...grantRow({ id: grantId, actorId: fixture.mk.userId, caseId: fixture.ks.claimId }),
      createdById: fixture.ks.userId,
    });

    // JSON.stringify escapes the NUL. PostgreSQL's jsonb input rejects it during the real insert.
    await assert.rejects(
      appendCaseGrantDocumentAudit(reader, {
        ...event,
        metadata: { fileName, note: 'audit_canary_detail\u0000' },
      }),
      error => {
        assert.ok(error instanceof Error);
        assert.doesNotMatch(
          inspect(error, { depth: null, showHidden: true }),
          /audit_canary|insert into/u
        );
        assert.deepEqual(new Set(Reflect.ownKeys(error)), new Set(['code', 'message', 'name']));
        assert.equal(error.name, 'PostgresError');
        assert.equal(error.message, 'Case-grant document audit failed');
        assert.equal(Reflect.get(error, 'code'), '22P05');
        return true;
      }
    );
    assert.deepEqual(await rows(), []);

    await adminDb.update(caseScopedAccessGrants).set({ revokedAt: new Date() }).where(grant);
    assert.equal(await appendCaseGrantDocumentAudit(reader, event), false);
    assert.deepEqual(await rows(), []);

    await adminDb.update(caseScopedAccessGrants).set({ revokedAt: null }).where(grant);
    assert.equal(await appendCaseGrantDocumentAudit(reader, event), true);
    const retried = await rows();
    assert.equal(retried.length, 1);
    assert.equal(retried[0]?.tenantId, KS_TENANT_ID);
    assert.equal(retried[0]?.actorId, fixture.mk.userId);
  } finally {
    await adminDb.delete(auditLog).where(eq(auditLog.entityId, documentId));
    await adminDb.delete(caseScopedAccessGrants).where(grant);
    await adminDb.delete(documents).where(eq(documents.id, documentId));
  }
}

test(
  'a refusal row stays inside the caller tenant under the restricted role',
  { timeout: 30_000 },
  async t => {
    const session = await openS8RestrictedSession(t, {
      DB_MAX_CONNECTIONS: process.env.DB_MAX_CONNECTIONS ?? '1',
    });
    if (!session) return;
    const { adminDb, fixture } = session;
    const operation = fixture.newId('refusal_rls_operation');
    const byOperation = eq(auditLog.entityId, operation);
    try {
      await adminDb.execute(
        sql.raw(`grant select, insert on table "audit_log" to ${quoteIdentifier(TEST_DB_ROLE)}`)
      );
      const [{ withTenantAuthority }, { mintTestTenantAuthority }] = await Promise.all([
        import('../src/tenant-authority-context'),
        import('../src/testing/tenant-authority'),
      ]);
      const callerA = mintTestTenantAuthority(KS_TENANT_ID, {
        userId: fixture.ks.userId,
        role: 'member',
      });
      const callerB = mintTestTenantAuthority(MK_TENANT_ID, {
        userId: fixture.mk.userId,
        role: 'staff',
      });
      const refusalRow = (id: string, tenantId: string) => ({
        id,
        tenantId,
        actorId: fixture.ks.userId,
        actorRole: 'member',
        action: 'action.refused',
        entityType: 'server_action',
        entityId: operation,
        metadata: { code: 'FORBIDDEN', basis: 'role', subject: { type: 'claim', id: 'unknown' } },
      });

      await t.test("tenant A's authority writes tenant A's refusal row", async () => {
        await withTenantAuthority(callerA, tx =>
          tx.insert(auditLog).values(refusalRow(fixture.newId('refusal_a'), KS_TENANT_ID))
        );
        const rows = await adminDb.select().from(auditLog).where(byOperation);
        assert.equal(rows.length, 1);
        assert.equal(rows[0]?.tenantId, KS_TENANT_ID);
      });

      await t.test("a row claiming tenant B under tenant A's context is refused", async () => {
        await assert.rejects(
          withTenantAuthority(callerA, tx =>
            tx.insert(auditLog).values(refusalRow(fixture.newId('refusal_b'), MK_TENANT_ID))
          ),
          rowPolicyRejection
        );
        const rows = await adminDb.select().from(auditLog).where(byOperation);
        assert.deepEqual(
          rows.map(row => row.tenantId),
          [KS_TENANT_ID]
        );
      });

      await t.test("tenant B cannot read tenant A's refusal row; tenant A can", async () => {
        const seenByB = await withTenantAuthority(callerB, tx =>
          tx.select({ id: auditLog.id }).from(auditLog).where(byOperation)
        );
        const seenByA = await withTenantAuthority(callerA, tx =>
          tx.select({ id: auditLog.id }).from(auditLog).where(byOperation)
        );
        assert.equal(seenByB.length, 0);
        assert.equal(seenByA.length, 1);
      });
      await t.test(
        'the home audit sanitizes PostgreSQL failure, denies a revoked grant and retries',
        () => verifyHomeDocumentAudit(session)
      );
    } finally {
      try {
        await adminDb.delete(auditLog).where(byOperation);
      } finally {
        await session.close();
      }
    }
  }
);
