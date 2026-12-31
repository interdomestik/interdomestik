import assert from 'node:assert/strict';
import type postgres from 'postgres';

import {
  bindPrivacyInputs,
  confirmationArray,
  fixedPrivacyQuery,
  privacyCall,
} from './privacy-request-call.fixture';
import { digest, openAndReview, other, type Bench } from './privacy-request.fixture';
import { procedureBlock, subject, tenant } from './privacy-rights.fixture';
import { fenceRelation } from './runtime-grants.manifest';

const invalidDigest = '0'.repeat(64);

export const loginOf = async (sql: postgres.Sql) =>
  (await sql<{ login: string }[]>`select session_user::text as login`)[0].login;

export async function approvedRequestFixture(
  { admin, approver }: Bench,
  request: string,
  approvedBy?: string
) {
  const approverLogin = approvedBy ?? (await loginOf(approver));
  await admin`update public.privacy_requests set state = 'approved', approved_by = ${approverLogin},
    approved_scope_run = scope_run, approved_digest = ${invalidDigest}, approved_at = clock_timestamp(),
    expires_at = clock_timestamp() + interval '1 day' where id = ${request}`;
}

export async function rejectsOpenTransactions(bench: Bench) {
  const { admin, approver } = bench;
  const { number } = await openAndReview(bench);
  await privacyCall(approver, 'record', { request: number, generation: '1', found: '0' });
  await approvedRequestFixture(bench, number);
  const refusal = { code: 'P1304', message: 'OPEN_TRANSACTION' };
  await bench.commandConnection.approver(
    () => {},
    async sql => {
      await bindPrivacyInputs(sql, approvalInputs(number, digest(`${number}:${subject.email}`)));
      await assert.rejects(
        sql.begin(async tx => {
          await tx`select 1`;
          await tx.unsafe(fixedPrivacyQuery('approve')).simple();
        }),
        refusal
      );
    }
  );
  await bench.commandConnection.operator(
    () => {},
    async sql => {
      await bindPrivacyInputs(sql, { request: number });
      await assert.rejects(
        sql.begin(async tx => {
          await tx.savepoint(inner => inner.unsafe(fixedPrivacyQuery('export')).simple());
        }),
        refusal
      );
    }
  );
  const [stored] =
    await admin`select roles_checked_binding, export_audit_id from public.privacy_requests
    where id = ${number}`;
  assert.deepEqual(stored, { roles_checked_binding: null, export_audit_id: null });
}

export async function assertNoReceipt(admin: postgres.Sql, request: string) {
  const [row] =
    await admin`select exists (select 1 from public.audit_log where tenant_id = ${tenant}
    and action = 'privacy.export_executed' and metadata ->> 'request' = ${request}) as receipt`;
  assert.equal(row.receipt, false);
}

export async function rejectsTheSamePerson(bench: Bench) {
  const { admin, operator, approver } = bench;
  const { number } = await openAndReview(bench);
  const proof = digest(`${number}:${subject.email}`);
  const approverLogin = await loginOf(approver);
  await admin`update public.privacy_requests set opened_by = ${approverLogin} where id = ${number}`;
  await assert.rejects(approve(approver, number, proof), { message: 'SAME_LOGIN' });
  await approvedRequestFixture(bench, number, await loginOf(operator));
  await assert.rejects(copy(operator, number), { message: 'SAME_LOGIN' });
  await assertNoReceipt(admin, number);
}

export const approvalInputs = (
  number: string,
  proof: string,
  reviewDigest = invalidDigest,
  confirmations: string[] = []
) => ({
  request: number,
  proof,
  digest: reviewDigest,
  confirmations: confirmationArray(confirmations),
});

export type CopyPart = { n: number; part: string; records: unknown[] };
export const approve = (sql: postgres.Sql, number: string, proof: string) =>
  privacyCall(sql, 'approve', approvalInputs(number, proof));
export const copy = (sql: postgres.Sql, number: string) =>
  privacyCall<CopyPart>(sql, 'export', { request: number });

export async function rejectsUnapprovedLogins(bench: Bench) {
  const { admin, operator, approver } = bench;
  const { number } = await openAndReview(bench);
  const proof = digest(`${number}:${subject.email}`);
  await assert.rejects(approve(operator, number, proof), { code: '42501' });
  await assert.rejects(copy(approver, number), { code: '42501' });
  await assert.rejects(
    privacyCall(operator, 'recordChallenge', {
      request: number,
      generation: '1',
      found: '0',
      step: 'export',
      nonce: '00000000-0000-0000-0000-000000000001',
    }),
    { code: '42501' }
  );
  await assert.rejects(approver`select public.privacy_use_role_check(${number}, 1, 'approve')`, {
    code: '42501',
  });
  await assertNoReceipt(admin, number);
}

export async function ownerLocksStayScoped(bench: Bench) {
  const { number } = await openAndReview(bench);
  await bench.admin.begin(async tx => {
    await tx`set local role interdomestik_privacy_owner`;
    await tx`select set_config('privacy.request', ${number}, true),
      set_config('privacy.tenant', ${tenant}, true)`;
    const own = await tx`select id from public."user" where id = ${subject.user} for update`;
    const crossTenant = await tx`select id from public."user" where id = ${other.user} for update`;
    assert.equal(own.length, 1);
    assert.equal(crossTenant.length, 0);
    await assert.rejects(
      tx.savepoint(inner => inner`update public."user" set id = id where id = ${subject.user}`),
      { code: '42501' }
    );
  });
  await bench.admin.begin(async tx => {
    await tx`set local role interdomestik_privacy_lookup`;
    await tx`select set_config('privacy.request', ${number}, true),
      set_config('privacy.tenant', ${tenant}, true)`;
    const [{ id }] = await tx`select id from public.privacy_requests where id = ${number}`;
    assert.equal(id, number);
    await assert.rejects(
      tx.savepoint(inner => inner`select roles_checked_binding from public.privacy_requests`),
      {
        code: '42501',
      }
    );
    await assert.rejects(
      tx.savepoint(inner => inner`select digest from public.privacy_confirmations`),
      {
        code: '42501',
      }
    );
  });
}

export async function protectedGrantSourcesStayClosed({ admin }: Bench) {
  const [{ enforced }] = await admin<{ enforced: boolean }[]>`
    select exists (
      select 1 from pg_catalog.pg_constraint k
      join pg_catalog.pg_attribute a on a.attrelid = k.conrelid and a.attname = 'user_id'
      join pg_catalog.pg_attribute b on b.attrelid = k.confrelid and b.attname = 'id'
      where k.contype = 'f' and k.convalidated and not k.condeferrable
        and k.conrelid = 'public.user_roles'::regclass and k.confrelid = 'public."user"'::regclass
        and k.conkey = array[a.attnum] and k.confkey = array[b.attnum]
    ) as enforced`;
  assert.equal(enforced, true);

  const sources = admin`unnest(array['user_roles', 'pilot_role_binding', 'pilot_role_delegations',
      'pilot_role_receipts', 'pilot_role_roster_approvals', ${fenceRelation}::text,
      'claim_correspondence_dispatch_files', 'claim_correspondence_dispatch_proofs',
      'claim_correspondence_observations', 'claim_document_upload_times']) as sources(name)`;
  const [{ existing }] = await admin<{ existing: number }[]>`
    select count(distinct to_regclass('public.' || sources.name))::int as existing from ${sources}`;
  assert.equal(existing, 10, 'All ten protected grant sources must be distinct existing relations');

  const reads = await admin`select r.rolname, sources.name from pg_catalog.pg_roles r
    cross join ${sources}
    where r.rolname in ('interdomestik_privacy_owner', 'interdomestik_privacy_lookup',
      'interdomestik_privacy_approver', 'interdomestik_privacy_operator')
      and has_any_column_privilege(r.oid, to_regclass('public.' || sources.name), 'SELECT')`;
  assert.deepEqual([...reads], []);
  const writes = await admin`select r.rolname from pg_catalog.pg_roles r
    where r.rolname in ('interdomestik_k1_role_owner', 'interdomestik_privacy_owner')
      and has_column_privilege(r.oid, 'public.user_roles', 'role', 'UPDATE')`;
  assert.deepEqual([...writes], []);
}

export async function matchesTheFixedExportPartNames({ admin }: Bench) {
  const expected = [
    ...procedureBlock('export').matchAll(/\bselect (\d+)(?: as n)?, '([a-z_]+)'/gu),
  ].map(([_, n, part]) => ({ n: Number(n), part }));
  assert.equal(expected.length, 53);
  assert.deepEqual(
    expected.map(({ n }) => n),
    Array.from({ length: 53 }, (_, i) => i + 1)
  );
  const [{ definition }] = await admin<{ definition: string }[]>`
    select pg_get_functiondef('public.privacy_export(text)'::regprocedure) as definition`;
  for (const { part } of expected) {
    assert.ok(definition.includes(`'${part}'`), `Missing runbook part ${part}`);
  }
  for (const part of ['files', 'notices']) {
    assert.ok(definition.includes(`'${part}'`), `Missing supplementary part ${part}`);
  }
}
