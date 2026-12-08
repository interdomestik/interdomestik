import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import postgres from 'postgres';
import {
  assertFulfilmentAndEvidenceBoundary,
  assertOpenRequestProjection,
  withSessionAuthority,
} from './claim-information-request-fulfilment.proof';
import {
  assertPendingMemberTurn,
  assertSubmittedMemberTurn,
  selectMemberTurn,
} from './claim-information-request-member-turn.proof';
import { assertRequestTenantIsolation } from './claim-information-request-rls.proof';
import { grantInformationRequestNotificationPrivileges } from './information-request-notification-grants';
import {
  applyRlsTestConnectionEnv,
  grantInboundDocumentPathCheck,
  quoteIdentifier,
  quoteSqlLiteral,
  TEST_DB_PASSWORD,
  TEST_DB_ROLE,
} from './rls-test-connection';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';

test('S4 real request command, concurrency, projection and tenant RLS', async t => {
  if (!process.env.DATABASE_URL) {
    assert.notEqual(
      process.env.REQUIRE_RLS_INTEGRATION,
      '1',
      'S4 requires a database for mandatory RLS proof'
    );
    return t.skip('DATABASE_URL required');
  }
  const admin = postgres(process.env.DATABASE_URL, { max: 1 });
  const ids = Array.from({ length: 4 }, () => `s4_${randomUUID()}`);
  const [staff, member, otherMember, otherStaff] = ids;
  const claimIds = Array.from({ length: 4 }, () => `s4_${randomUUID()}`);
  const [claimId, otherClaim, foreignClaim, nextOwnClaim] = claimIds;
  let restore: ReturnType<typeof applyRlsTestConnectionEnv> | undefined;
  let rls: postgres.Sql | undefined;
  let revokeNotificationGrants: (() => Promise<void>) | undefined;
  try {
    await admin`select pg_advisory_lock(hashtextextended('ui03a1_rls_test_role', 0))`;
    await admin.unsafe(
      `do $$ begin create role ${quoteIdentifier(TEST_DB_ROLE)} login password ${quoteSqlLiteral(TEST_DB_PASSWORD)}; exception when duplicate_object or unique_violation then alter role ${quoteIdentifier(TEST_DB_ROLE)} with login password ${quoteSqlLiteral(TEST_DB_PASSWORD)}; end $$;`
    );
    await admin.unsafe(`grant usage on schema public to ${quoteIdentifier(TEST_DB_ROLE)}`);
    await admin.unsafe(
      `grant select, insert, update, delete on "claim_information_requests", "claim_information_request_evidence", "claim_documents", "audit_log", "claim" to ${quoteIdentifier(TEST_DB_ROLE)}`
    );
    await admin.unsafe(grantInboundDocumentPathCheck);
    revokeNotificationGrants = await grantInformationRequestNotificationPrivileges(text =>
      admin.unsafe(text)
    );
    await admin`insert into "user" (id, tenant_id, name, email, "emailVerified", role, "createdAt", "updatedAt")
      select value, 'tenant_ks', 'S4 fixture', value || '@example.test', true, 'staff', now(), now() from unnest(${ids}::text[]) as value`;
    // The claim owners are real member accounts, so the request notice proves member delivery.
    await admin`update "user" set role = 'member' where id in (${member}, ${otherMember})`;
    for (const [id, tenantId, owner] of [
      [claimId, 'tenant_ks', member],
      [otherClaim, 'tenant_ks', otherMember],
      [foreignClaim, 'tenant_mk', member],
      [nextOwnClaim, 'tenant_ks', member],
    ]) {
      await admin`insert into "claim" (id, tenant_id, access_tenant_id, "userId", "staffId", title, category, "companyName", case_lifecycle_state, recovery_lifecycle_state)
        values (${id}, ${tenantId}, ${tenantId}, ${owner}, ${staff}, 'S4 fixture', 'vehicle', 'Fixture insurer', 'verification', 'not_started')`;
    }
    restore = applyRlsTestConnectionEnv(process.env.DATABASE_URL);
    const url = new URL(process.env.DATABASE_URL);
    url.username = TEST_DB_ROLE;
    url.password = TEST_DB_PASSWORD;
    rls = postgres(url.toString(), { max: 1 });
    const requests = await import('../../domain-claims/src/claims/information-requests');
    const evidence = await import('../../domain-claims/src/claims/information-request-evidence');
    const fulfilment = await import('../../domain-claims/src/claims/fulfil-information-request');
    const createInformationRequest = withSessionAuthority(requests.createInformationRequest);
    const getInformationRequests = withSessionAuthority(requests.getInformationRequests);
    const acknowledgeInformationRequestEvidence = withSessionAuthority(
      evidence.acknowledgeInformationRequestEvidence
    );
    const fulfilInformationRequest = withSessionAuthority(fulfilment.fulfilInformationRequest);
    const { persistClaimDocumentMetadata } =
      await import('../../../apps/web/src/features/claims/upload/server/claim-document-write');
    const actor = (id: string, role = 'staff', tenantId = 'tenant_ks') => ({
      user: { id, role, tenantId },
    });
    const input = {
      claimId,
      correlationId: randomUUID(),
      requestedInformation: 'Repair estimate',
      explanationForMember: 'Needed for assessment.',
      dueAt: '2000-01-01T00:00:00.000Z',
    };
    assert.equal(await selectMemberTurn(member), null, 'no request means no member turn');
    const before = await admin`select * from "claim" where id = ${claimId}`;
    const [one, two] = await Promise.all([
      createInformationRequest(actor(staff), input),
      createInformationRequest(actor(staff), input),
    ]);
    assert.equal(one.success, true);
    assert.deepEqual(two, one);
    assert.equal(one.success && typeof one.requestId, 'string');
    const requestId = one.success ? one.requestId : assert.fail('request creation failed');
    assert.deepEqual(
      [
        ...(await admin`select tenant_id, user_id, action_url from notifications
        where type = 'document_requested' and user_id = any(${ids}::text[])`),
      ],
      [{ tenant_id: 'tenant_ks', user_id: member, action_url: `/member/claims/${claimId}` }],
      'only the claim member is notified, once, in the claim tenant, despite the concurrent retry'
    );
    assert.equal(
      (await admin`select id from claim_information_requests where claim_id = ${claimId}`).length,
      1
    );
    assert.deepEqual(
      await admin`select * from "claim" where id = ${claimId}`,
      before,
      'request must not mutate claim lifecycle, assignment or timers'
    );
    assert.deepEqual(
      await createInformationRequest(actor(staff), { ...input, requestedInformation: 'Changed' }),
      { success: false, error: 'conflict' }
    );
    assert.deepEqual(
      await createInformationRequest(actor(staff), { ...input, claimId: otherClaim }),
      { success: false, error: 'conflict' }
    );
    for (const denied of [
      actor(otherStaff),
      actor(member, 'member'),
      actor(staff, 'agent'),
      actor(staff, 'branch_manager'),
      actor(staff, 'staff', 'tenant_mk'),
    ]) {
      assert.deepEqual(
        await createInformationRequest(denied, { ...input, correlationId: randomUUID() }),
        { success: false, error: 'access_denied' }
      );
    }
    assert.deepEqual(
      await createInformationRequest(actor(staff), {
        ...input,
        claimId: foreignClaim,
        correlationId: randomUUID(),
      }),
      { success: false, error: 'access_denied' }
    );
    const visible = await getInformationRequests(actor(member, 'member'), claimId);
    assert.deepEqual(await getInformationRequests(actor(member, 'user'), claimId), visible);
    assertOpenRequestProjection(visible, input.dueAt);
    const nextRequests = await assertPendingMemberTurn(
      admin,
      { ...input, requestId },
      { nextOwnClaim, otherClaim, foreignClaim, staff, member, otherMember }
    );
    const fulfilInput = { claimId, requestId, documentId: `s4_${randomUUID()}`, reviewed: true };
    assert.deepEqual(await fulfilInformationRequest(actor(staff), fulfilInput), {
      success: false,
      error: 'conflict',
    });
    assert.deepEqual(await getInformationRequests(actor(otherMember, 'member'), claimId), []);
    assert.deepEqual(await getInformationRequests(actor(otherStaff), claimId), []);
    assert.deepEqual(
      await getInformationRequests(actor(member, 'member', 'tenant_mk'), claimId),
      []
    );
    await assertRequestTenantIsolation(rls, claimId, foreignClaim, staff);
    const documentId = `s4_${randomUUID()}`;
    await persistClaimDocumentMetadata({
      category: 'evidence',
      claimId,
      fileId: documentId,
      fileSize: 1024,
      informationRequestId: requestId,
      logPrefix: '[S4 RLS proof]',
      mimeType: 'application/pdf',
      originalName: 'estimate.pdf',
      resolvedBucket: 'claim-evidence',
      storagePath: `pii/tenants/tenant_ks/claims/${claimId}/${documentId}.pdf`,
      tenantId: 'tenant_ks',
      userId: member,
      authority: mintTestTenantAuthority('tenant_ks', {
        userId: member,
        role: 'member',
        purpose: 'session',
      }),
    });
    assert.equal(
      (
        await admin`select document_id from claim_information_request_evidence where request_id = ${requestId} and document_id = ${documentId}`
      ).length,
      1,
      'the application upload path persists request evidence through the RLS tenant boundary'
    );
    assert.deepEqual(
      [
        ...(await admin`select tenant_id, user_id, action_url from notifications
        where type = 'information_request_answered' and user_id = any(${ids}::text[])`),
      ],
      [{ tenant_id: 'tenant_ks', user_id: staff, action_url: `/staff/claims/${claimId}` }],
      'only the assigned staff member is notified of the answer, in the claim tenant'
    );

    const submitted = await getInformationRequests(actor(member, 'member'), claimId);
    assert.equal(submitted[0]?.progress, 'submitted');
    await assertSubmittedMemberTurn(admin, member, nextRequests);
    assert.deepEqual(
      await fulfilInformationRequest(actor(staff), { ...fulfilInput, documentId }),
      { success: false, error: 'conflict' },
      'receipt acknowledgement must precede fulfilment'
    );
    assert.deepEqual(submitted[0]?.evidence, [
      {
        documentId,
        documentName: 'estimate.pdf',
        submittedAt: submitted[0]?.evidence[0]?.submittedAt,
        acknowledgedAt: null,
      },
    ]);
    assert.deepEqual(
      await acknowledgeInformationRequestEvidence(actor(otherStaff), {
        claimId,
        requestId,
        documentId,
      }),
      { success: false, error: 'access_denied' }
    );
    const acknowledgement = await acknowledgeInformationRequestEvidence(actor(staff), {
      claimId,
      requestId,
      documentId,
    });
    assert.equal(acknowledgement.success, true);
    assert.deepEqual(
      await acknowledgeInformationRequestEvidence(actor(staff), {
        claimId,
        requestId,
        documentId,
      }),
      acknowledgement,
      'acknowledgement retry returns the durable first timestamp'
    );
    assert.equal(
      (
        await admin`select id from audit_log where action = 'claim_information_request.evidence_acknowledged' and entity_id = ${requestId}`
      ).length,
      1,
      'only the first acknowledgement writes an audit event'
    );
    const acknowledged = await getInformationRequests(actor(member, 'member'), claimId);
    assert.equal(acknowledged[0]?.progress, 'acknowledged');
    assert.equal(
      await selectMemberTurn(member),
      null,
      'acknowledged evidence still needs no member action'
    );
    assert.equal(
      acknowledged[0]?.evidence[0]?.acknowledgedAt,
      acknowledgement.success ? acknowledgement.acknowledgedAt : null
    );
    await assertFulfilmentAndEvidenceBoundary({
      admin,
      rls,
      actor,
      before,
      claimId,
      documentId,
      fulfilInput,
      member,
      otherStaff,
      requestId,
      staff,
    });
    assert.equal(await selectMemberTurn(member), null, 'fulfilled requests stay off the dashboard');
    await admin`update "claim" set case_lifecycle_state = 'resolved', recovery_lifecycle_state = 'resolved' where id = ${claimId}`;
    assert.deepEqual(
      await createInformationRequest(actor(staff), input),
      one,
      'retry survives a later state change'
    );
    assert.deepEqual(
      await createInformationRequest(actor(staff), { ...input, correlationId: randomUUID() }),
      { success: false, error: 'invalid_state' }
    );
  } finally {
    try {
      await admin.begin(async tx => {
        await tx`delete from audit_log where entity_id in (select id::text from claim_information_requests where claim_id = any(${claimIds}::text[]))`;
        await tx`delete from claim_information_requests where claim_id = any(${claimIds}::text[])`;
        await tx`delete from claim_information_request_evidence where claim_id = any(${claimIds}::text[])`;
        await tx`delete from claim_documents where claim_id = any(${claimIds}::text[])`;
        await tx`delete from "claim" where id = any(${claimIds}::text[])`;
        await tx`delete from "user" where id = any(${ids}::text[])`;
      });
      assert.equal(
        (
          await admin`select id from claim_information_requests where claim_id = any(${claimIds}::text[])`
        ).length,
        0
      );
    } finally {
      await revokeNotificationGrants?.();
      await rls?.end({ timeout: 5 });
      const clients = globalThis as {
        queryClientAdmin?: postgres.Sql;
        queryClientRls?: postgres.Sql;
      };
      await clients.queryClientRls?.end({ timeout: 5 });
      if (clients.queryClientAdmin !== clients.queryClientRls)
        await clients.queryClientAdmin?.end({ timeout: 5 });
      restore?.restore();
      await admin`select pg_advisory_unlock(hashtextextended('ui03a1_rls_test_role', 0))`;
      await admin.end({ timeout: 5 });
    }
  }
});
