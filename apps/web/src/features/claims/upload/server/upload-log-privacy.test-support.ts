import Module from 'node:module';
import { allocateStoragePath } from '@interdomestik/domain-documents/storage';
import { recordUpload } from '@interdomestik/domain-documents/upload';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, vi } from 'vitest';
import { logAllowedDocumentAccess } from '@/app/api/documents/_core';
import { createSignedUploadCore } from '@/app/api/uploads/_core';
import { logAuditEvent } from '@/lib/audit';
import { createClaimUploadIntentToken } from './claim-upload-intent';
import { validateConfirmedClaimUpload } from './confirmed-claim-upload-validation';
import { validateInitialClaimEvidenceUpload } from './initial-claim-evidence-validation';
import * as initialIntent from './initial-claim-upload';
import { createSignedUploadUrl } from './shared-upload';
import { buildEvidenceStoragePath } from './storage-path';

const mocks = vi.hoisted(() => ({
  append: vi.fn(),
  audit: vi.fn(),
  authorize: vi.fn(),
  breadcrumb: vi.fn(),
  findClaim: vi.fn(),
  list: vi.fn(),
  sign: vi.fn(),
  values: vi.fn(),
}));

vi.mock('@interdomestik/database', async importOriginal => ({
  ...(await importOriginal<typeof import('@interdomestik/database')>()),
  appendCaseGrantDocumentAudit: mocks.append,
}));
vi.mock('@interdomestik/database/tenant-authority-context', () => ({
  withTenantAuthority: (_authority: unknown, work: (tx: unknown) => unknown) =>
    work({
      query: { claims: { findFirst: mocks.findClaim } },
      insert: () => ({ values: mocks.values }),
    }),
}));
vi.mock('@/lib/storage/service-role', () => ({
  createTenantSignedUploadUrl: mocks.sign,
  listTenantObjectsForSingleFile: mocks.list,
  usesDeterministicE2EStorage: () => false,
}));
vi.mock('@/lib/tenant-authority.server', () => ({ authorizeSessionTenant: mocks.authorize }));
vi.mock('@/lib/audit.core', () => ({ logAuditEvent: mocks.audit }));
vi.mock('./claim-upload-cutover', () => ({ isClaimUploadPaused: () => Promise.resolve(false) }));
vi.mock('./claim-document-replay', () => ({
  hasPersistedClaimDocument: () => Promise.resolve(false),
}));
vi.mock('nanoid', () => ({ nanoid: () => 'evidenceAbc0123456789' }));

const fileName = 'Arta Demi 070 123 456.pdf';
const entityId = 'Arta_Demi_070123456';
const mimeType = 'application/pdf';
const rawType = `${mimeType}; name=${fileName}`;
const path = `uploads/${entityId}/${fileName}`;
const token = 'TOKEN_070123456';
const address = `https://storage.example/signed/object?token=${token}`;
const providerMessage = `request failed: ${path} ${address} ${token} ${rawType}`;
const providerError = Object.assign(new Error(providerMessage), { name: 'ArtaDemi', code: token });
const caseId = 'C12345678901234567890';
const uuid = '7ca276d7-63a4-479b-a2a5-46f6568ab474';
const nanoid = 'evidenceAbc0123456789';
const session = { user: { id: 'member-1', role: 'member' } };
const tenantId = 'tenant_home';
const authority = mintTestTenantAuthority(tenantId, { userId: session.user.id, role: 'member' });
const bucket = 'claim-evidence';
const fileSize = 1024;
const common = { actorId: session.user.id, authority, bucket, fileSize, tenantId };
const signer = { ...common, claimId: caseId, fileName, mimeType, logPrefix: '[member/claims]' };

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('CLAIM_UPLOAD_INTENT_SECRET', 'test-only-upload-intent-secret-123456');
  mocks.findClaim.mockResolvedValue({ id: caseId, tenantId, userId: session.user.id });
  const requireModule = Module.prototype.require;
  vi.spyOn(Module.prototype, 'require').mockImplementation(function (this: Module, id: string) {
    return id === '@sentry/nextjs'
      ? { addBreadcrumb: mocks.breadcrumb }
      : requireModule.call(this, id);
  });
  mocks.authorize.mockResolvedValue({ session, authority });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

function signLegacy(claimId?: string, userId = session.user.id) {
  return createSignedUploadCore({
    authority,
    session: { user: { ...session.user, id: userId } },
    bucket,
    input: { fileName, fileSize, fileType: rawType, claimId },
  });
}

function runSharedSigner(claimId: string) {
  const args = { ...signer, claimId, readClaimId: claimId };
  return createSignedUploadUrl(args);
}

function confirmInitial() {
  const storagePath = buildEvidenceStoragePath({
    ...common,
    shape: 'initial',
    fileId: nanoid,
    fileName,
  });
  const uploadIntentToken = initialIntent.createInitialClaimUploadIntentToken({
    ...common,
    fileId: nanoid,
    mimeType,
    storagePath,
  });
  return validateInitialClaimEvidenceUpload({
    ...common,
    expectedBucket: bucket,
    file: {
      id: nanoid,
      name: fileName,
      type: mimeType,
      size: fileSize,
      path: storagePath,
      bucket,
      classification: 'pii',
      category: 'evidence',
      uploadIntentToken,
    },
  });
}

function confirmAssigned() {
  const storagePath = buildEvidenceStoragePath({ ...signer, shape: 'assigned', fileId: uuid });
  const fields = { ...signer, fileId: uuid, storagePath };
  return validateConfirmedClaimUpload({
    ...signer,
    readClaimId: caseId,
    confirmation: {
      ...fields,
      originalName: fileName,
      uploadIntentToken: createClaimUploadIntentToken(fields),
    },
  });
}

function accessDocument() {
  const audit = {
    action: 'document.view',
    actorRole: 'member',
    entityType: 'claim_document' as const,
    entityId,
    metadata: { path },
  };
  return logAllowedDocumentAccess({
    access: {
      ok: true,
      tenantId: 'tenant_other',
      storageFamily: 'claims',
      audit,
      document: {
        id: entityId,
        claimId: caseId,
        bucket,
        filePath: path,
        uploadedBy: null,
        name: fileName,
        fileType: rawType,
        fileSize,
      },
    },
    headers: new Headers(),
    logAuditEvent,
    session,
  });
}

function failLegacyIntent() {
  vi.spyOn(initialIntent, 'createInitialClaimUploadIntentToken').mockImplementationOnce(() => {
    throw providerError;
  });
  return signLegacy();
}

function failAuditFallback() {
  mocks.audit.mockRejectedValue(providerError);
  return logAuditEvent({
    authority,
    action: 'document.view',
    entityType: 'claim_document',
    entityId,
  });
}

function recordDocument(rawEntityId: string) {
  const entity = { entityType: 'claim' as const, entityId: rawEntityId, fileName };
  return recordUpload({
    ...entity,
    authority,
    allocation: allocateStoragePath({ ...entity, tenantId }),
    mimeType: rawType,
    fileSize,
    uploadedBy: entityId,
  });
}

export {
  failLegacyIntent,
  failAuditFallback,
  recordDocument,
  mocks,
  fileName,
  entityId,
  mimeType,
  rawType,
  path,
  token,
  address,
  providerMessage,
  providerError,
  caseId,
  uuid,
  nanoid,
  bucket,
  fileSize,
  signLegacy,
  runSharedSigner,
  confirmInitial,
  confirmAssigned,
  accessDocument,
};
