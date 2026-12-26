import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { mintTestTenantAuthority } from '../src/testing/tenant-authority';
import { importDomain } from './claim-correspondence-domain.fixture';
import { seedRecipient } from './wp11-verified-recipient-rls.fixture';

const reportingStart = '2026-11-20T00:00:00.000Z';
const arrived = '2026-11-20T15:01:00Z'; // Friday, 16:01 in Skopje.
const deadline = '2026-11-23T15:00:00Z';
const lateAnswer = '2026-11-23T15:00:01Z';

async function seedRequests(
  admin: postgres.Sql,
  tenant: string,
  answers: { claim: string; message: string | null; handoff: string | null }
) {
  const member = `${tenant}-member`;
  const actor = `${tenant}-admin`;
  const claim = `${tenant}-claim`;
  const message = `${tenant}-message`;
  const reply = `${tenant}-reply`;
  const followUp = `${tenant}-follow-up`;
  const handoff = `${tenant}-handoff`;
  await seedRecipient(admin, tenant, member, { preference: false });
  await seedRecipient(admin, tenant, actor, { roleName: 'tenant_admin', preference: false });
  await admin`insert into claim (id, tenant_id, "userId", title, category, "companyName",
      case_lifecycle_state, recovery_lifecycle_state)
    values (${claim}, ${tenant}, ${member}, 'SLA claim', 'vehicle', 'Fixture', 'submitted', 'not_started')`;
  await admin`insert into claim_messages (id, tenant_id, claim_id, sender_id, content)
    values (${message}, ${tenant}, ${claim}, ${member}, 'SLA member message'),
           (${reply}, ${tenant}, ${claim}, ${actor}, 'SLA public reply'),
           (${followUp}, ${tenant}, ${claim}, ${actor}, 'SLA follow-up')`;
  await admin`insert into claim_response_requests
      (id, tenant_id, claim_id, kind, source_message_id, requested_at, answered_at, answer_kind, answer_message_id)
    values (${claim}, ${tenant}, ${claim}, 'claim_submitted', null, ${arrived}, ${answers.claim},
            'public_staff_message', ${reply}),
           (${message}, ${tenant}, ${claim}, 'member_message', ${message}, ${arrived}, ${answers.message},
            ${answers.message ? 'public_staff_message' : null}, ${answers.message ? followUp : null})`;
  await admin`insert into support_handoffs
      (id, tenant_id, member_id, subject, message, urgency, trust_risk, created_at)
    values (${handoff}, ${tenant}, ${member}, 'Help Now', 'SLA help request', 'normal', 'low', ${arrived})`;
  if (answers.handoff) {
    await admin`insert into support_handoff_first_responses (handoff_id, tenant_id, first_public_response_at)
      values (${handoff}, ${tenant}, ${answers.handoff})`;
  }
  return mintTestTenantAuthority(tenant, {
    userId: actor,
    role: 'tenant_admin',
    purpose: 'session',
  });
}

export async function proveServiceLevelReport(
  t: TestContext,
  admin: postgres.Sql,
  login: postgres.Sql
) {
  const home = await seedRequests(admin, 'wp11-sla-home', {
    claim: deadline,
    message: lateAnswer,
    handoff: null,
  });
  const away = await seedRequests(admin, 'wp11-sla-away', {
    claim: lateAnswer,
    message: null,
    handoff: deadline,
  });
  const [posture] = await login`select current_user as role, session_user as login,
      rolsuper, rolbypassrls,
      row_security_active('public.claim_response_requests'::regclass) as requests,
      row_security_active('public.support_handoffs'::regclass) as handoffs,
      row_security_active('public.support_handoff_first_responses'::regclass) as responses
    from pg_roles where rolname = current_user`;
  assert.deepEqual(posture, {
    role: 'interdomestik_runtime_rls',
    login: 'interdomestik_runtime_rls',
    rolsuper: false,
    rolbypassrls: false,
    requests: true,
    handoffs: true,
    responses: true,
  });
  const onTime = { beforeReportingStart: 0, onTime: 1, late: 0, unanswered: 0 };
  const late = { beforeReportingStart: 0, onTime: 0, late: 1, unanswered: 0 };
  const unanswered = { beforeReportingStart: 0, onTime: 0, late: 0, unanswered: 1 };
  const previous = process.env.SERVICE_LEVEL_REPORTING_START;
  process.env.SERVICE_LEVEL_REPORTING_START = reportingStart;
  try {
    const { getServiceLevelReport } = await importDomain<
      typeof import('../../domain-claims/src/claims/service-level-report')
    >('/claims/service-level-report');
    const begin = t.mock.method(login, 'begin');
    assert.deepEqual(await getServiceLevelReport(home), {
      ok: true,
      reportingStart,
      claims: onTime,
      memberMessages: late,
      supportHandoffs: unanswered,
    });
    assert.equal(begin.mock.callCount(), 1);
    assert.deepEqual(await getServiceLevelReport(away), {
      ok: true,
      reportingStart,
      claims: late,
      memberMessages: unanswered,
      supportHandoffs: onTime,
    });
    assert.equal(begin.mock.callCount(), 2);

    // Old submissions can have an answer timestamp from a status change alone.
    await admin`update claim_response_requests
      set answer_kind = 'member_visible_status_change', answer_message_id = null
      where tenant_id = 'wp11-sla-home' and kind = 'claim_submitted'`;
    assert.deepEqual(await getServiceLevelReport(home), {
      ok: true,
      reportingStart,
      claims: unanswered,
      memberMessages: late,
      supportHandoffs: unanswered,
    });
    assert.equal(begin.mock.callCount(), 3);
  } finally {
    if (previous === undefined) delete process.env.SERVICE_LEVEL_REPORTING_START;
    else process.env.SERVICE_LEVEL_REPORTING_START = previous;
  }
}
