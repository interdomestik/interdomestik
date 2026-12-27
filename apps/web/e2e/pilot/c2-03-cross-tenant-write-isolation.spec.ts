import {
  E2E_USERS,
  and,
  claimDocuments,
  claimMessages,
  claims,
  db,
  eq,
  user,
} from '@interdomestik/database';
import { claimStatusFromLifecycleFields } from '@interdomestik/database/claim-lifecycle';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { changeClaimStatus } from '@interdomestik/domain-claims/claims/change-status';
import type { ClaimStatus } from '@interdomestik/database/constants';
import { sendMessageDbCore } from '@interdomestik/domain-claims/claims/send-message';
import { expect, test } from '../fixtures/auth.fixture';
import { isAlActorHost, resolveActorHost } from './_host';

import { createSignedUploadCore } from '@/app/api/uploads/_core';

const ACTOR_ADMIN_EMAIL = process.env.C2_ACTOR_EMAIL ?? E2E_USERS.MK_ADMIN.email;
const ACTOR_ADMIN_TENANT_ID = process.env.C2_ACTOR_TENANT_ID ?? E2E_USERS.MK_ADMIN.tenantId;
const TARGET_TENANT_ID = process.env.C2_TARGET_TENANT_ID ?? E2E_USERS.KS_MEMBER.tenantId;

type SessionUser = {
  id: string;
  role: string | null;
  tenantId: string | null;
};

type AdminSession = {
  user: {
    id: string;
    role?: string | null;
    tenantId?: string | null;
  };
};

function pickAlternateStatus(currentStatus: string | null): ClaimStatus {
  const candidates: ClaimStatus[] = [
    'verification',
    'evaluation',
    'negotiation',
    'resolved',
    'rejected',
    'submitted',
  ];

  for (const candidate of candidates) {
    if (candidate !== currentStatus) {
      return candidate;
    }
  }

  return 'verification';
}

async function findKsClaimTarget() {
  const ksDocuments = await db.query.claimDocuments.findMany({
    where: eq(claimDocuments.tenantId, TARGET_TENANT_ID),
    columns: { id: true, claimId: true },
    orderBy: (table, { desc }) => [desc(table.createdAt), desc(table.id)],
    limit: 40,
  });

  if (ksDocuments.length === 0) {
    throw new Error('Expected seeded KS claim document to exist');
  }

  const claimIds = Array.from(new Set(ksDocuments.map(document => document.claimId)));

  const ksClaims = await db.query.claims.findMany({
    where: (table, { and: andInner, eq: eqInner, inArray: inArrayInner }) =>
      andInner(inArrayInner(table.id, claimIds), eqInner(table.tenantId, TARGET_TENANT_ID)),
    columns: { id: true, title: true, caseLifecycleState: true, recoveryLifecycleState: true },
  });

  const claimById = new Map(ksClaims.map(claim => [claim.id, claim]));

  for (const document of ksDocuments) {
    const claim = claimById.get(document.claimId);
    if (!claim) {
      continue;
    }

    return {
      caseLifecycleState: claim.caseLifecycleState,
      claimId: claim.id,
      documentId: document.id,
      recoveryLifecycleState: claim.recoveryLifecycleState,
    };
  }

  throw new Error('Expected seeded KS claim with document to exist');
}

test.describe.configure({ mode: 'serial' });

test('C2-03: cross-tenant write attempts are denied without mutation', async ({}, testInfo) => {
  const actorHost = resolveActorHost(testInfo);
  if (testInfo.project.name === 'gate-al-sq') {
    expect(isAlActorHost(actorHost)).toBe(true);
  }

  const target = await findKsClaimTarget();

  const mkAdmin = await db.query.user.findFirst({
    where: and(eq(user.email, ACTOR_ADMIN_EMAIL), eq(user.tenantId, ACTOR_ADMIN_TENANT_ID)),
    columns: { id: true, role: true, tenantId: true },
  });
  if (!mkAdmin?.id || mkAdmin.tenantId !== ACTOR_ADMIN_TENANT_ID) {
    throw new Error('Expected seeded actor admin user');
  }

  const actorSession = {
    user: {
      id: mkAdmin.id,
      role: mkAdmin.role,
      tenantId: mkAdmin.tenantId,
    },
  } satisfies { user: SessionUser };

  const originalStatus = claimStatusFromLifecycleFields(target);
  const attemptedStatus = pickAlternateStatus(originalStatus);

  await expect(
    changeClaimStatus(
      mintTestTenantAuthority(mkAdmin.tenantId, { userId: mkAdmin.id, role: mkAdmin.role }),
      { claimId: target.claimId, toStatus: attemptedStatus },
      { hostId: mkAdmin.tenantId, requestHeaders: new Headers({ 'x-forwarded-host': actorHost }) }
    )
  ).resolves.toEqual({ ok: false, code: 'not_found' });

  const persistedClaim = await db.query.claims.findFirst({
    where: and(eq(claims.id, target.claimId), eq(claims.tenantId, TARGET_TENANT_ID)),
    columns: { caseLifecycleState: true, recoveryLifecycleState: true },
  });
  expect(persistedClaim).toEqual({
    caseLifecycleState: target.caseLifecycleState,
    recoveryLifecycleState: target.recoveryLifecycleState,
  });
  expect(persistedClaim ? claimStatusFromLifecycleFields(persistedClaim) : null).toBe(
    originalStatus ?? null
  );

  const messageProbe = `C2-03 cross-tenant message probe ${Date.now()}`;
  const messageResult = await sendMessageDbCore({
    session: actorSession,
    authority: mintTestTenantAuthority(actorSession.user.tenantId, {
      userId: actorSession.user.id,
      role: actorSession.user.role,
    }),
    requestHeaders: new Headers({ 'x-forwarded-host': actorHost }),
    claimId: target.claimId,
    content: messageProbe,
    isInternal: false,
  });
  expect(messageResult.success).toBe(false);
  if (messageResult.success) {
    throw new Error('Expected cross-tenant message post to be denied');
  }
  expect(messageResult.error).toBe('Claim not found');

  const persistedProbeMessage = await db.query.claimMessages.findFirst({
    where: and(
      eq(claimMessages.claimId, target.claimId),
      eq(claimMessages.tenantId, TARGET_TENANT_ID),
      eq(claimMessages.content, messageProbe)
    ),
    columns: { id: true },
  });
  expect(persistedProbeMessage).toBeUndefined();

  const uploadProbeName = `c2-03-cross-tenant-upload-${Date.now()}.pdf`;
  const uploadResult = await createSignedUploadCore({
    session: actorSession as AdminSession,
    authority: mintTestTenantAuthority(actorSession.user.tenantId, {
      userId: actorSession.user.id,
      role: actorSession.user.role,
    }),
    input: {
      fileName: uploadProbeName,
      fileType: 'application/pdf',
      fileSize: 1024,
      claimId: target.claimId,
    },
    bucket: 'claim-evidence',
  });
  expect(uploadResult.ok).toBe(false);
  if (uploadResult.ok) {
    throw new Error('Expected cross-tenant upload-signing to be denied');
  }
  expect(uploadResult.status).toBe(404);
  expect(uploadResult.error).toBe('Claim not found');

  const persistedProbeDocument = await db.query.claimDocuments.findFirst({
    where: and(
      eq(claimDocuments.claimId, target.claimId),
      eq(claimDocuments.tenantId, TARGET_TENANT_ID),
      eq(claimDocuments.name, uploadProbeName)
    ),
    columns: { id: true },
  });
  expect(persistedProbeDocument).toBeUndefined();

  console.log('MARKER_C2_03_STATUS_WRITE_DENIED');
  console.log('MARKER_C2_03_MESSAGE_WRITE_DENIED');
  console.log('MARKER_C2_03_UPLOAD_WRITE_DENIED');
  console.log(`C2_03_ACTOR_HOST=${actorHost}`);
  console.log(`C2_03_TARGET_CLAIM_ID=${target.claimId}`);
  console.log(`C2_03_TARGET_DOCUMENT_ID=${target.documentId}`);
});
