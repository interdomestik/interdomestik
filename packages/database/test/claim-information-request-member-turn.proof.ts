import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

import type { getMemberPendingInformationRequest } from '../../domain-claims/src/claims/member-pending-information-request';
import { mintTestTenantAuthority } from '../src/testing/tenant-authority';

type Request = NonNullable<Awaited<ReturnType<typeof getMemberPendingInformationRequest>>>;

async function readMemberTurn(
  tenantId: string,
  options: Parameters<typeof mintTestTenantAuthority>[1]
) {
  const { getMemberPendingInformationRequest: read } =
    await import('../../domain-claims/src/claims/member-pending-information-request');
  return read(mintTestTenantAuthority(tenantId, options));
}

export function selectMemberTurn(userId: string, role = 'member', tenantId = 'tenant_ks') {
  return readMemberTurn(tenantId, { userId, role, purpose: 'session' });
}

export async function assertPendingMemberTurn(
  admin: postgres.Sql,
  {
    claimId,
    requestId,
    requestedInformation,
    explanationForMember,
    dueAt,
  }: Omit<Request, 'waitingClaimIds'>,
  fixtures: {
    nextOwnClaim: string;
    otherClaim: string;
    foreignClaim: string;
    staff: string;
    member: string;
    otherMember: string;
  }
) {
  const { nextOwnClaim, otherClaim, foreignClaim, staff, member, otherMember } = fixtures;
  const expected: Request = {
    claimId,
    requestId,
    requestedInformation,
    explanationForMember,
    dueAt,
    // Both own cases that wait, once each; no case of another member or tenant.
    waitingClaimIds: [claimId, nextOwnClaim],
  };
  async function insertRequest(claimId: string, tenantId: string, dueAt: string) {
    const id = randomUUID();
    await admin`
      insert into claim_information_requests
        (id, claim_id, tenant_id, correlation_id, requested_information, explanation_for_member, due_at, responsible_staff_id, created_by_staff_id, sla_posture)
      values (${id}, ${claimId}, ${tenantId}, ${randomUUID()}, 'Another document', 'Another reason', ${dueAt}, ${staff}, ${staff}, 'incomplete')
    `;
    return id;
  }
  const [nextRequest, tiedRequest, otherRequest, foreignRequest] = await Promise.all([
    insertRequest(nextOwnClaim, 'tenant_ks', '2001-01-01T00:00:00.000Z'),
    insertRequest(nextOwnClaim, 'tenant_ks', '2001-01-01T00:00:00.000Z'),
    insertRequest(otherClaim, 'tenant_ks', '1995-01-01T00:00:00.000Z'),
    insertRequest(foreignClaim, 'tenant_mk', '1990-01-01T00:00:00.000Z'),
  ]);
  assert.deepEqual(
    await selectMemberTurn(member),
    expected,
    'earliest owned request wins even when overdue'
  );
  assert.deepEqual(await selectMemberTurn(member, 'user'), expected);
  assert.equal(
    await selectMemberTurn(member, 'agent'),
    null,
    'agents no longer see pending requests on formerly owned claims'
  );
  assert.equal((await selectMemberTurn(otherMember))?.requestId, otherRequest);
  assert.equal((await selectMemberTurn(member, 'member', 'tenant_mk'))?.requestId, foreignRequest);
  assert.equal(
    await selectMemberTurn(staff, 'agent'),
    null,
    'agents see no requests for assigned clients'
  );
  assert.equal(await selectMemberTurn(staff, 'staff'), null);
  assert.equal(
    await readMemberTurn('tenant_ks', {
      userId: member,
      role: 'member',
      purpose: 'session',
      accessTenantId: 'tenant_mk',
    }),
    null,
    'mismatched access tenant is refused'
  );
  assert.equal(await readMemberTurn('tenant_ks', { userId: member, role: 'member' }), null);
  assert.equal(await readMemberTurn('tenant_ks', { purpose: 'session' }), null);

  return [nextRequest, tiedRequest].sort((left, right) => left.localeCompare(right, 'en'));
}

export async function assertSubmittedMemberTurn(
  admin: postgres.Sql,
  member: string,
  nextRequests: string[]
) {
  assert.equal((await selectMemberTurn(member))?.requestId, nextRequests[0]);
  await admin`delete from claim_information_requests where id = any(${nextRequests}::uuid[])`;
  assert.equal(
    await selectMemberTurn(member),
    null,
    'submitted evidence moves the next action to the office'
  );
}
