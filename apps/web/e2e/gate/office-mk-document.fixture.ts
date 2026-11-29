import { randomUUID } from 'node:crypto';
import {
  agentClients,
  auditLog,
  claimDocuments,
  claims,
  createAdminClient,
  db,
  E2E_USER_IDS,
  eq,
  user,
} from '@interdomestik/database';
import { readDisposableTargetClass } from '@interdomestik/database/seed-target-classification';
import { withDisposableCleanup } from '../../../../packages/database/src/disposable-client';
import { resolveEvidenceBucketName } from '../../src/lib/storage/evidence-bucket';
import { requireDoorActor } from '../fixtures/one-door-data.fixture';

type OfficeDocument = { id: string; name: string; bucket: string };

export function isLocalOfficeHttpUrl(value: string) {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return (
    ['http:', 'https:'].includes(url.protocol) &&
    !url.username &&
    !url.password &&
    /^(localhost|127\.0\.0\.1|\[::1\]|[-a-z0-9.]+\.(localhost|127\.0\.0\.1\.nip\.io))$/i.test(
      url.hostname
    )
  );
}

function requireDisposableOfficeTarget(origin: string, realStorage: boolean) {
  const adminUrl = process.env.DATABASE_URL;
  const runtimeUrl = process.env.E2E_SERVER_DATABASE_URL_RLS;
  const local = (DATABASE_URL: string) =>
    readDisposableTargetClass({ ...process.env, DATABASE_URL }) === 'local';
  if (
    !isLocalOfficeHttpUrl(origin) ||
    !adminUrl ||
    !runtimeUrl ||
    !local(adminUrl) ||
    !local(runtimeUrl)
  ) {
    throw new Error('MK office fixtures need a loopback app and disposable database logins');
  }
  const admin = new URL(adminUrl);
  const runtime = new URL(runtimeUrl);
  if (
    admin.host !== runtime.host ||
    admin.pathname !== runtime.pathname ||
    admin.username === runtime.username ||
    (admin.pathname !== '/interdomestik_test' &&
      !(admin.pathname === '/postgres' && admin.port === '54322'))
  ) {
    throw new Error('MK office fixtures need distinct logins on the same disposable database');
  }
  if (realStorage) {
    const storage = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
    const serverStorage = process.env.SUPABASE_URL || storage;
    if (!isLocalOfficeHttpUrl(storage) || !isLocalOfficeHttpUrl(serverStorage)) {
      throw new Error('MK office fixtures require loopback storage for real object writes');
    }
  }
}

export async function withMkOfficeDocument<T>(
  origin: string,
  realStorage: boolean,
  prove: (document: OfficeDocument, bytes: Buffer, deactivate: () => Promise<void>) => Promise<T>
): Promise<T> {
  requireDisposableOfficeTarget(origin, realStorage);
  const [staff, agent] = await Promise.all([
    requireDoorActor('MK_STAFF'),
    requireDoorActor('MK_AGENT'),
  ]);
  if (staff.tenantId !== 'tenant_mk' || agent.tenantId !== staff.tenantId || !agent.branchId) {
    throw new Error('The MK office actors must belong to the same tenant');
  }

  const tenantId = staff.tenantId;
  const prefix = `office-doc-${randomUUID()}`;
  const ownerId = `${prefix}-owner`;
  const claimId = `${prefix}-claim`;
  const docId = `${prefix}-document`;
  const linkId = `${prefix}-link`;
  const name = 'Synthetic evidence.pdf';
  const bucket = resolveEvidenceBucketName();
  const path = `pii/tenants/${tenantId}/claims/${claimId}/${docId}.pdf`;
  const bytes = Buffer.from('%PDF-1.4\nWP-16 synthetic MK document\n%%EOF\n');
  const downloadBytes = realStorage ? bytes : Buffer.from('deterministic-e2e-storage-object');
  const storage = realStorage ? createAdminClient().storage.from(bucket) : null;
  let objectCreated = false;

  const run = async () => {
    const now = new Date();
    await db.insert(user).values({
      id: ownerId,
      tenantId,
      branchId: agent.branchId,
      email: `${ownerId}@example.invalid`,
      name: 'Synthetic evidence owner',
      role: 'member',
      emailVerified: true,
      createdAt: now,
      updatedAt: now,
    });
    await db.insert(agentClients).values({
      id: linkId,
      tenantId,
      agentId: agent.id,
      memberId: ownerId,
      status: 'active',
    });
    await db.insert(claims).values({
      id: claimId,
      tenantId,
      accessTenantId: tenantId,
      branchId: agent.branchId,
      userId: ownerId,
      agentId: agent.id,
      staffId: staff.id,
      title: 'Synthetic office evidence witness',
      category: 'vehicle',
      companyName: 'Synthetic insurer',
      caseLifecycleState: 'submitted',
    });
    if (storage) {
      const uploaded = await storage.upload(path, bytes, { contentType: 'application/pdf' });
      if (uploaded.error) throw new Error('Could not store the synthetic MK evidence fixture');
      objectCreated = true;
    }
    await db.insert(claimDocuments).values({
      id: docId,
      tenantId,
      accessTenantId: tenantId,
      claimId,
      bucket,
      name,
      filePath: path,
      fileSize: downloadBytes.length,
      fileType: 'application/pdf',
      uploadedBy: E2E_USER_IDS.MK_ADMIN,
    });

    return await prove({ id: docId, name, bucket }, downloadBytes, async () => {
      await db.update(agentClients).set({ status: 'inactive' }).where(eq(agentClients.id, linkId));
    });
  };
  const cleanup = async () => {
    const removal = storage && objectCreated ? await storage.remove([path]) : null;
    try {
      await db.delete(auditLog).where(eq(auditLog.entityId, docId));
      await db.delete(claimDocuments).where(eq(claimDocuments.id, docId));
      await db.delete(claims).where(eq(claims.id, claimId));
      await db.delete(agentClients).where(eq(agentClients.id, linkId));
      await db.delete(user).where(eq(user.id, ownerId));
    } catch (error) {
      if (removal?.error) {
        throw new AggregateError([error], 'Could not clean up the MK evidence fixture or object');
      }
      throw error;
    }
    if (removal?.error) throw new Error('Could not remove the MK evidence object');
  };
  return withDisposableCleanup(run, cleanup, 'MK office evidence proof and teardown both failed');
}
