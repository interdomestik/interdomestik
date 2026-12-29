import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import type { Sql, TransactionSql } from 'postgres';
import { runSequentially } from './in-order';

function documentedCount(path: string) {
  const doc = readFileSync(new URL(path, import.meta.url), 'utf8');
  const match =
    /\x60\x60\x60sql\n(select\n {2}\(select count\(\*\) from public\.notification_deliveries d[\s\S]+?)\n\x60\x60\x60/u.exec(
      doc
    );
  assert.ok(match?.[1]);
  return match[1];
}

async function seedAuthorizedRenewal(tx: TransactionSql, tenant: string, member: string) {
  const token = randomUUID();
  await tx`insert into subscriptions (id, tenant_id, user_id, plan_id)
    values (${member}, ${tenant}, ${member}, 'standard')`;
  const [notice] = await tx`insert into membership_renewal_notices
    (tenant_id, member_user_id, subscription_id, period_end)
    values (${tenant}, ${member}, ${member}, current_date + 30) returning id`;
  await tx`update membership_renewal_notices set state='claimed', attempts=1,
    lease_token=${token}, lease_until=statement_timestamp()+interval '10 minutes' where id=${notice.id}`;
  await tx`update membership_renewal_notices set authorized_at=statement_timestamp(),
    transport_deadline=statement_timestamp()+interval '1 minute', finish_lease=${token} where id=${notice.id}`;
  await tx`update membership_renewal_notices set last_error_code='resend_pre_acceptance',
    finish_lease=${token} where id=${notice.id}`;
}

async function seedCutoverRows(tx: TransactionSql, tenant: string) {
  const member = tenant + '-member';
  const claim = tenant + '-claim';
  await tx`insert into tenants (id, name, legal_name, country_code)
    values (${tenant}, ${tenant}, ${tenant}, 'MK')`;
  await tx`insert into "user" (id, tenant_id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${member}, ${tenant}, 'Test user', ${member + '@example.test'}, false, now(), now())`;
  await tx`insert into claim (id, tenant_id, "userId", title, category, "companyName", case_lifecycle_state)
    values (${claim}, ${tenant}, ${member}, 'Test claim', 'vehicle', 'Test company', 'submitted')`;
  await tx`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, facts, state, attempts)
    values (${tenant}, ${tenant}, ${tenant}, 'claim_submitted', 'email', ${member}, ${claim}, '{}', 'queued', 1)`;
  await seedAuthorizedRenewal(tx, tenant, member);
}

export async function proveCutoverCount(admin: Sql) {
  const count = documentedCount('../runtime-grants-continuation.md');
  assert.equal(count, documentedCount('../MODULE.md'));
  const rollback = new Error('restore the clean cutover fixture');
  await assert.rejects(
    admin.begin(async tx => {
      const [role] = await tx`select rolsuper or rolbypassrls as all_tenants
      from pg_roles where rolname=current_user`;
      assert.equal(role.all_tenants, true);
      const expectCount = async (total: number) => {
        const [row] = await tx.unsafe(count);
        assert.deepEqual(Object.keys(row), [
          'claim_hold',
          'authorized_renewals',
          'queued_with_attempt',
        ]);
        assert.deepEqual(Object.values(row).map(Number), [total, total, total]);
      };
      await expectCount(0);
      await runSequentially(['cutover-a', 'cutover-b'], async tenant => {
        await seedCutoverRows(tx, tenant);
        await expectCount(tenant === 'cutover-a' ? 1 : 2);
      });
      throw rollback;
    }),
    error => error === rollback
  );
}
