import { randomUUID } from 'node:crypto';
import {
  agentClients,
  auditLog,
  claimDocuments,
  claims,
  createAdminClient,
  E2E_USER_IDS,
  E2E_USERS,
  eq,
  user,
} from '@interdomestik/database';
import {
  classifySeedTarget,
  readDisposableTargetClass,
} from '@interdomestik/database/seed-target-classification';
import { drizzle } from 'drizzle-orm/postgres-js';
import {
  withDisposableCleanup,
  withDisposableClient,
} from '../../../../packages/database/src/disposable-client';
import { buildEvidenceStoragePath } from '../../src/features/claims/upload/server/storage-path';
import { resolveEvidenceBucketName } from '../../src/lib/storage/evidence-bucket';

type SignedOfficeObject = { origin: string; pathname: string };
export type OfficeDocument = {
  id: string;
  name: string;
  bucket: string;
  signedObject?: SignedOfficeObject;
};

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

export function requireOfficeDatabase(origin: string): string {
  const env = process.env;
  const adminUrl = env.DATABASE_URL;
  const serverEnv = { ...env, DATABASE_URL_RLS: env.E2E_SERVER_DATABASE_URL_RLS };
  if (
    !isLocalOfficeHttpUrl(origin) ||
    !adminUrl ||
    readDisposableTargetClass(env) !== 'local' ||
    readDisposableTargetClass(serverEnv) !== 'local'
  ) {
    throw new Error('Office fixtures need a loopback app and disposable database logins');
  }
  const { admin, rls: worker } = classifySeedTarget(env).expected;
  const { rls: server } = classifySeedTarget(serverEnv).expected;
  const sameDatabase = (target: typeof admin) =>
    target.host === admin.host && target.port === admin.port && target.database === admin.database;
  if (
    !sameDatabase(worker) ||
    !sameDatabase(server) ||
    server.user === admin.user ||
    ![admin.user, server.user].includes(worker.user) ||
    (admin.database !== 'interdomestik_test' &&
      !(admin.database === 'postgres' && admin.port === 54322))
  ) {
    throw new Error('Office fixtures need distinct server logins on the same disposable database');
  }
  return adminUrl;
}

function requireOfficeStorageOrigin(): string {
  const client = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
  const server = process.env.SUPABASE_URL || client;
  if (!isLocalOfficeHttpUrl(client) || !isLocalOfficeHttpUrl(server)) {
    throw new Error('MK office fixtures require loopback storage for real object writes');
  }
  const clientUrl = new URL(client);
  const serverUrl = new URL(server);
  if ([clientUrl, serverUrl].some(url => url.href !== `${clientUrl.origin}/`)) {
    throw new Error('MK office fixtures need one shared local storage origin');
  }
  return clientUrl.origin;
}

async function withOfficeRows<T>(
  db: ReturnType<typeof drizzle>,
  storageOrigin: string | null,
  prove: (document: OfficeDocument, bytes: Buffer, deactivate: () => Promise<void>) => Promise<T>
): Promise<T> {
  const readActor = async (name: 'MK_STAFF' | 'MK_AGENT') => {
    const [actor] = await db.select().from(user).where(eq(user.id, E2E_USER_IDS[name]));
    if (actor?.role !== E2E_USERS[name].dbRole || actor.tenantId !== 'tenant_mk') {
      throw new Error('The expected MK office actor is missing');
    }
    return actor;
  };
  const [staff, agent] = await Promise.all([readActor('MK_STAFF'), readActor('MK_AGENT')]);
  if (!agent.branchId) throw new Error('The MK office agent must belong to a branch');

  const tenantId = 'tenant_mk';
  const prefix = `office-doc-${randomUUID()}`;
  const ownerId = `${prefix}-owner`;
  const claimId = `${prefix}-claim`;
  const docId = `${prefix}-document`;
  const linkId = `${prefix}-link`;
  const name = 'Synthetic evidence.pdf';
  const bucket = resolveEvidenceBucketName();
  const path = buildEvidenceStoragePath({
    bucket,
    claimId,
    fileId: docId,
    fileName: name,
    shape: 'assigned',
    tenantId,
  });
  const bytes = Buffer.from('%PDF-1.4\nWP-16 synthetic MK document\n%%EOF\n');
  const downloadBytes = storageOrigin ? bytes : Buffer.from('deterministic-e2e-storage-object');
  const storage = storageOrigin ? createAdminClient().storage.from(bucket) : null;
  const document: OfficeDocument = { id: docId, name, bucket };
  if (storageOrigin) {
    document.signedObject = {
      origin: storageOrigin,
      pathname:
        '/storage/v1/object/sign/' + [bucket, ...path.split('/')].map(encodeURIComponent).join('/'),
    };
  }
  let uploadAttempted = false;

  const run = async () => {
    const now = new Date();
    if (storage) {
      uploadAttempted = true;
      const uploaded = await storage.upload(path, bytes, { contentType: 'application/pdf' });
      if (uploaded.error) throw new Error('Could not store the synthetic MK evidence fixture');
    }
    await db.transaction(async tx => {
      await tx.insert(user).values({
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
      await tx.insert(agentClients).values({
        id: linkId,
        tenantId,
        agentId: agent.id,
        memberId: ownerId,
        status: 'active',
      });
      await tx.insert(claims).values({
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
      await tx.insert(claimDocuments).values({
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
    });

    return await prove(document, downloadBytes, async () => {
      await db.update(agentClients).set({ status: 'inactive' }).where(eq(agentClients.id, linkId));
    });
  };
  const cleanup = async () => {
    const [database, object] = await Promise.allSettled([
      db.transaction(async tx => {
        await tx.delete(auditLog).where(eq(auditLog.entityId, docId));
        await tx.delete(claimDocuments).where(eq(claimDocuments.id, docId));
        await tx.delete(claims).where(eq(claims.id, claimId));
        await tx.delete(agentClients).where(eq(agentClients.id, linkId));
        await tx.delete(user).where(eq(user.id, ownerId));
      }),
      Promise.resolve().then(() => (storage && uploadAttempted ? storage.remove([path]) : null)),
    ]);
    const objectFailed = object.status === 'rejected' || !!object.value?.error;
    const databaseFailed = database.status === 'rejected';
    if (objectFailed || databaseFailed) {
      throw new Error(
        `MK evidence cleanup failed (database=${databaseFailed}, object=${objectFailed})`
      );
    }
  };
  return withDisposableCleanup(run, cleanup, 'MK office evidence proof and teardown both failed');
}

export async function withMkOfficeDocument<T>(
  origin: string,
  realStorage: boolean,
  prove: (document: OfficeDocument, bytes: Buffer, deactivate: () => Promise<void>) => Promise<T>
): Promise<T> {
  const ownerUrl = requireOfficeDatabase(origin);
  const storageOrigin = realStorage ? requireOfficeStorageOrigin() : null;
  return withDisposableClient(ownerUrl, { applicationName: 'wp16_office_fixture' }, client =>
    withOfficeRows(drizzle(client), storageOrigin, prove)
  );
}
