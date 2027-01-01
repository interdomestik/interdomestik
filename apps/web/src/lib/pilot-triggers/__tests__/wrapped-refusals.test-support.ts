import { randomUUID } from 'node:crypto';
import { MissingTenantError } from '@interdomestik/shared-auth';
import { expect, vi, type MockedFunction } from 'vitest';

import {
  documentInput,
  insertDocument,
} from '../../../../../../packages/database/test/claim-correspondence.fixture';
import {
  mintPaymentPortTestIngress,
  runtimeRole,
} from '../../../../../../packages/database/test/exchange-rates.fixture';
import { addUser, auditRows, MK, sessionOf, type Admin } from './seed.test-support';

type Authorize = typeof import('@/lib/tenant-authority.server').authorizeSessionTenant;

function caller(id: string, role: string): Awaited<ReturnType<Authorize>> {
  return {
    session: { user: { id, role, tenantId: MK } },
    authority: sessionOf(id, MK, role),
  } as NonNullable<Awaited<ReturnType<Authorize>>>;
}

async function requestWithOneRow(
  admin: Admin,
  {
    actorId,
    operation,
    claimId,
    code,
    type = 'claim',
  }: {
    actorId: string;
    operation: string;
    claimId: string;
    code: string;
    type?: 'claim' | 'document';
  },
  request: () => Promise<unknown>,
  answer: unknown
) {
  const read = () => auditRows(admin, 'action.refused');
  const previous = new Set((await read()).map(row => row.id));
  expect(await request()).toEqual(answer);
  const added = (await read()).filter(row => !previous.has(row.id));
  expect(added).toEqual([
    expect.objectContaining({
      tenant_id: MK,
      actor_id: actorId,
      entity_id: operation,
      metadata: expect.objectContaining({ code, subject: { type, id: claimId } }),
    }),
  ]);
}

export async function proveWrappedRefusals(admin: Admin) {
  const { authorizeSessionTenant } = await import('@/lib/tenant-authority.server');
  const auth = vi.mocked(authorizeSessionTenant);
  const { unassignOwnerAction } =
    await import('@/features/admin/claims/actions/ops-assignment-action');
  const { createMemberSupportHandoff } = await import('@/actions/support-handoffs/create');
  const { updateDraftClaim } = await import('@/actions/claims.core');

  await addUser(admin, 'other-mk', MK, 'member');
  await addUser(admin, 'admin-mk', MK, 'tenant_admin');
  auth.mockResolvedValue(caller('other-mk', 'member'));
  await requestWithOneRow(
    admin,
    {
      actorId: 'other-mk',
      operation: 'adminClaims.unassignOwner',
      claimId: 'case-mk',
      code: 'FORBIDDEN',
    },
    () => unassignOwnerAction('case-mk', 'en'),
    { success: false, error: 'Unauthorized' }
  );

  auth.mockResolvedValue(caller('admin-mk', 'tenant_admin'));
  await requestWithOneRow(
    admin,
    {
      actorId: 'admin-mk',
      operation: 'adminClaims.unassignOwner',
      claimId: 'case-ks',
      code: 'NOT_FOUND',
    },
    () => unassignOwnerAction('case-ks', 'en'),
    { success: false, error: 'Claim not found or access denied' }
  );

  auth.mockResolvedValue(caller('other-mk', 'member'));
  const handoff = (claimId: string) =>
    createMemberSupportHandoff({
      claimId,
      writtenAs: 'other-mk',
      sourceClaimId: '',
      source: 'member_help',
      operationId: '0b8f2f8e-2f43-4c55-9a53-0a3c5a6d7e81',
      contactPreference: 'staff_reply',
      subject: 'Case help',
      message: 'Could you review this case?',
    });
  const deniedHandoff = {
    success: false,
    code: 'VALIDATION_ERROR',
    error: 'Claim not found or access denied',
  };
  for (const claimId of ['case-mk', 'case-ks', 'case-nowhere']) {
    await requestWithOneRow(
      admin,
      { actorId: 'other-mk', operation: 'supportHandoffs.createOwn', claimId, code: 'NOT_FOUND' },
      () => handoff(claimId),
      deniedHandoff
    );
  }

  await requestWithOneRow(
    admin,
    { actorId: 'other-mk', operation: 'claims.updateDraft', claimId: 'case-mk', code: 'NOT_FOUND' },
    () =>
      updateDraftClaim('case-mk', {
        title: 'Synthetic case',
        category: 'property',
        companyName: 'Synthetic insurer',
        description: 'Synthetic draft description',
        currency: 'EUR',
        files: [],
      }),
    { success: false, error: 'Access denied' }
  );

  await requestWithOneRow(
    admin,
    {
      actorId: 'other-mk',
      operation: 'supportHandoffs.createOwn',
      claimId: 'case-ks',
      code: 'NOT_FOUND',
    },
    () => handoff(' case-ks '),
    deniedHandoff
  );
  await proveRegisterDocumentRefusals(admin, auth);

  const before = await auditRows(admin, 'action.refused');
  await admin.unsafe(`revoke insert on audit_log from ${runtimeRole}`);
  try {
    await expect(handoff('case-ks')).resolves.toEqual(deniedHandoff);
    expect(await auditRows(admin, 'action.refused')).toEqual(before);
  } finally {
    await admin.unsafe(`grant insert on audit_log to ${runtimeRole}`);
  }

  auth.mockRejectedValueOnce(new MissingTenantError('Synthetic missing tenant'));
  const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  try {
    await expect(unassignOwnerAction('case-mk', 'en')).resolves.toEqual({
      success: false,
      error: 'Assignment failed. Please try again.',
    });
    expect(warn).toHaveBeenCalledExactlyOnceWith('[SafeAction] refused', {
      operation: 'adminClaims.unassignOwner',
      basis: 'role',
      code: 'MISSING_TENANT',
      subjectType: 'claim',
    });
    expect(await auditRows(admin, 'action.refused')).toEqual(before);
  } finally {
    warn.mockRestore();
  }
}

const input = {
  claimId: 'case-mk',
  correlationId: 'a6657b30-439c-418e-925e-6c45aadcf952',
  partyKind: 'insurer',
  partyOrganisation: 'Synthetic insurer',
  channel: 'email',
  occurredAt: '2026-01-02T12:30:00Z',
  body: 'Synthetic correspondence',
};

async function proveRegisterDocumentRefusals(admin: Admin, auth: MockedFunction<Authorize>) {
  const { recordInboundCorrespondence, recordOutboundCorrespondence } =
    await import('@/actions/staff-claims/correspondence');
  const { runCaseAccessWeeklyReview } = await import('../weekly-review');
  auth.mockResolvedValue(caller('staff-mk', 'staff'));
  await requestWithOneRow(
    admin,
    {
      actorId: 'staff-mk',
      operation: 'staffClaims.recordOutboundCorrespondence',
      claimId: 'document-ks',
      type: 'document',
      code: 'NOT_FOUND',
    },
    () =>
      recordOutboundCorrespondence({
        ...input,
        recoveryAuthorityId: 'a3c0bb31-24dc-4a13-b774-663a8d619767',
        representationAuthorityId: '2d9bf6dd-4a02-4a91-ad89-a6a2ecb6f44a',
        sharingAuthorityId: '814d5646-e663-4a58-8d57-64670e3dd465',
        sharedDocumentIds: ['document-ks', 'document-nowhere'],
        sharingCoveredByConsentConfirmed: true,
      }),
    { success: false, code: 'document_invalid', error: 'Request failed' }
  );
  await proveObservationDocumentRefusal(admin);
  await admin`insert into claim_inbound_pilot_cases (tenant_id, claim_id, paused)
    values (${MK}, 'case-mk', true)`;
  await requestWithOneRow(
    admin,
    {
      actorId: 'staff-mk',
      operation: 'staffClaims.recordInboundCorrespondence',
      claimId: input.claimId,
      code: 'FORBIDDEN',
    },
    () => recordInboundCorrespondence({ ...input, receivedDocumentIds: ['document-ks'] }),
    { success: false, code: 'NOT_FOUND', error: 'Not found' }
  );
  const report = await runCaseAccessWeeklyReview(
    mintPaymentPortTestIngress('cron'),
    new Date(Date.now() + 7 * 86_400_000)
  );
  // The two document refusals add to the five existing crossings.
  expect(report.ok).toBe(true);
  expect(report.tenants.find(row => row.tenantId === MK)?.crossTenant).toBe(7);
  auth.mockResolvedValue(caller('other-mk', 'member'));
}

async function proveObservationDocumentRefusal(admin: Admin) {
  const { recordCaseAuthority } = await import('@/actions/staff-claims/case-authorities');
  const { recordCorrespondenceObservation, recordOutboundCorrespondenceWithProof } =
    await import('@/actions/staff-claims/recipient-proof');
  const evidence = await insertDocument(
    admin,
    documentInput({ id: input.claimId, tenant: MK, user: 'owner-mk' })
  );
  const grant = {
    claimId: input.claimId,
    evidenceDocumentId: evidence.id,
    version: 'v1',
    grantedAt: input.occurredAt,
  };
  const recovery = await recordCaseAuthority({
    ...grant,
    correlationId: randomUUID(),
    kind: 'recovery_agreement',
  });
  const representation = await recordCaseAuthority({
    ...grant,
    correlationId: randomUUID(),
    kind: 'power_of_attorney',
    jurisdictionCountryCode: 'MK',
    jurisdictionAppropriateConfirmed: true,
  });
  if (!recovery.success || !recovery.data || !representation.success || !representation.data) {
    throw new Error('Expected fixture case authorities');
  }
  const dispatch = await recordOutboundCorrespondenceWithProof({
    ...input,
    correlationId: randomUUID(),
    recoveryAuthorityId: recovery.data.authorityId,
    representationAuthorityId: representation.data.authorityId,
    recipientProof: {
      destination: 'claims@example.test',
      addressSource: 'official_register',
      sourceReference: 'Directory',
    },
  });
  if (!dispatch.success || !dispatch.data) throw new Error('Expected fixture dispatch proof');
  const { correspondenceId } = dispatch.data;
  await requestWithOneRow(
    admin,
    {
      actorId: 'staff-mk',
      operation: 'staffClaims.recordCorrespondenceObservation',
      claimId: 'document-ks',
      type: 'document',
      code: 'NOT_FOUND',
    },
    () =>
      recordCorrespondenceObservation({
        claimId: input.claimId,
        correspondenceId,
        correlationId: randomUUID(),
        kind: 'delivered',
        eventAt: input.occurredAt,
        attestation: 'Synthetic receipt',
        evidence: { kind: 'document', documentId: 'document-ks' },
      }),
    { success: false, code: 'document_invalid', error: 'Request failed' }
  );
}
