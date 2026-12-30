import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { assertNoReceipt } from './privacy-request-approval.proofs';
import { finishClearedCommand } from './privacy-request-challenge.proofs';
import { reviewDigestOf } from './privacy-request-digest.proofs';
import { add, openAndReview, withPrivacyBench, type Bench } from './privacy-request.fixture';
import { agent, branch, neighbour, staff, subject, tenant } from './privacy-rights-persons.fixture';

const office = randomUUID();
const editStamps = [
  ['office_registrations', 'updated_at', 'id', office],
  ['member_leads', 'updated_at', 'id', `${subject.user}-lead`],
  ['crm_leads', 'updated_at', 'id', `${subject.user}-crm`],
  ['free_start_drafts', 'updated_at', 'owner_user_id', subject.user],
  ['claim', 'updatedAt', 'id', subject.case],
  ['lead_payment_attempts', 'updated_at', 'id', `${subject.user}-cash`],
] as const;

async function seedOfficeRegistration({ admin }: Bench) {
  const scope = randomUUID();
  await admin`insert into legal_entities (id, tenant_id, legal_name, country_code, is_active)
    values ('privacy-test-entity', ${tenant}, 'Synthetic entity', 'MK', true)`;
  await add(
    admin,
    [
      'office_registration_scopes',
      {
        id: scope,
        tenant_id: tenant,
        branch_id: branch,
        legal_entity_id: 'privacy-test-entity',
        source_key: `office:${scope}`,
        case_id: randomUUID(),
        mailbox_commitment: 'a'.repeat(64),
        release_ref: `test:${randomUUID()}`,
        owner_ref: `test:${randomUUID()}`,
        recorder_id: staff,
        proof_reviewer_id: agent,
        decider_id: neighbour.user,
        case_verifier_id: agent,
        converter_id: subject.user,
        recorder_version: 1,
        proof_reviewer_version: 1,
        decider_version: 1,
        valid_from: '2026-12-01T00:00:00Z',
        valid_until: '2027-01-01T00:00:00Z',
      },
    ],
    [
      'office_registrations',
      {
        id: office,
        tenant_id: tenant,
        scope_id: scope,
        state: 'pending',
        revision: 1,
        list_id: 'synthetic-list',
        row_id: 'synthetic-row',
        member_name: subject.name,
        member_email: subject.email,
        updated_at: '2026-12-01T00:00:00Z',
      },
    ]
  );
}

async function changeStamp(
  admin: postgres.Sql,
  [table, stamp, key, value]: (typeof editStamps)[number]
) {
  const [changed] = await admin<{ changed: boolean }[]>`
    update ${admin(table)} as target
    set ${admin(stamp)} = coalesce(previous.stamp, '2026-12-01 00:00:00') + interval '1 day'
    from (select ${admin(stamp)} as stamp from ${admin(table)}
      where ${admin(key)} = ${value} and tenant_id = ${tenant}) previous
    where target.${admin(key)} = ${value} and target.tenant_id = ${tenant}
    returning target.${admin(stamp)} is distinct from previous.stamp as changed`;
  assert.equal(changed?.changed, true, `${table}.${stamp} must actually change`);
}

async function refusesEdit(
  bench: Bench,
  stamp: (typeof editStamps)[number],
  step: 'approve' | 'export'
) {
  const { number, lines } = await openAndReview(bench, { cases: [subject.case] });
  const request = {
    number,
    email: subject.email,
    user: subject.user,
    tenant,
    reviewDigest: reviewDigestOf(lines),
  };
  if (step === 'export') {
    assert.deepEqual(await finishClearedCommand(bench, 'approve', request), { ok: true, rows: [] });
  }
  await changeStamp(bench.admin, stamp);
  assert.deepEqual(await finishClearedCommand(bench, step, request), {
    ok: false,
    code: 'P1318',
    message: 'RESULT_CHANGED',
  });
  await assertNoReceipt(bench.admin, number);
}

export async function provesEditStamps(t: TestContext) {
  await withPrivacyBench(t, 'privacy_edit_stamps', async bench => {
    await seedOfficeRegistration(bench);
    await runSequentially(editStamps, stamp =>
      runSequentially(['approve', 'export'] as const, step =>
        t.test(`${stamp[0]}.${stamp[1]} alone before ${step}`, () =>
          refusesEdit(bench, stamp, step)
        )
      )
    );
  });
}
