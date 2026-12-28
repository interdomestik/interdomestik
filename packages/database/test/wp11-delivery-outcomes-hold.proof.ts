import assert from 'node:assert/strict';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { Sql, TransactionSql } from 'postgres';
import { runSequentially } from './in-order';
import { readRuntimeAcl } from './runtime-grants-fixture';
import { restricted, runtimeRole } from './wp11-notification-deliveries-rls.fixture';

export const home = 'outcome-home';
export const foreign = 'outcome-foreign';
const cases = ['claimed', 'failed', 'fresh', 'redriven', 'sent', 'touched'] as const;
const heldCases = new Set(['claimed', 'failed', 'redriven', 'touched']);

async function seedLegacyRows(admin: Sql, tenant: string) {
  const user = `${tenant}-user`;
  const email = `${user}@example.test`;
  const claim = `${tenant}-claim`;
  const delivery = (key: (typeof cases)[number]) => `${tenant}-${key}`;
  await admin`insert into tenants (id,name,legal_name,country_code)
    values (${tenant},${tenant},${tenant},'MK')`;
  await admin`insert into "user" (id, tenant_id, name, email, "emailVerified", "createdAt", "updatedAt")
    values (${user}, ${tenant}, 'Test user', ${email}, false, now(), now())`;
  await admin`insert into claim (id, tenant_id, "userId", title, category, "companyName", case_lifecycle_state)
    values (${claim}, ${tenant}, ${user}, 'Test claim', 'vehicle', 'Test company', 'submitted')`;
  await admin`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, facts,
      state, attempts, lease_until, terminal_at, last_error_code, last_error_detail, sent_at)
    values
      (${delivery('claimed')}, ${tenant}, 'claimed', 'claim_submitted', 'email', ${user},
        ${claim}, '{}', 'claimed', 1, now(), null, null, null, null),
      (${delivery('failed')}, ${tenant}, 'failed', 'claim_submitted', 'email', ${user},
        ${claim}, '{}', 'failed', 1, null, now(), 'smtp_rejected', 'old detail', null),
      (${delivery('fresh')}, ${tenant}, 'fresh', 'claim_submitted', 'email', ${user},
        ${claim}, '{}', 'queued', 0, null, null, null, null, null),
      (${delivery('redriven')}, ${tenant}, 'redriven', 'claim_submitted', 'email', ${user},
        ${claim}, '{}', 'queued', 0, null, null, null, null, null),
      (${delivery('sent')}, ${tenant}, 'sent', 'claim_submitted', 'email', ${user},
        ${claim}, '{}', 'sent', 1, null, now(), null, null, now()),
      (${delivery('touched')}, ${tenant}, 'touched', 'claim_submitted', 'email', ${user},
        ${claim}, '{}', 'queued', 1, null, null, null, null, null)`;
  await admin`insert into audit_log (id, tenant_id, action, entity_type, entity_id)
    values (${`${tenant}-redrive-audit`}, ${tenant}, 'notification.delivery_redriven',
      'notification_delivery', ${delivery('redriven')})`;
}

const legacyRows = (admin: Sql, tenant: string) =>
  restricted(
    admin,
    tenant,
    tx =>
      tx<{ id: string; terminal_at: Date | null; fields: Record<string, unknown> }[]>`
      select id, terminal_at, to_jsonb(d) - 'terminal_at' as fields
      from public.notification_deliveries d order by id collate "C"`
  );

function assertHold(
  tenant: string,
  before: Awaited<ReturnType<typeof legacyRows>>,
  after: typeof before
) {
  const expectedIds = cases.map(kind => `${tenant}-${kind}`);
  assert.deepEqual(
    before.map(row => row.id),
    expectedIds
  );
  assert.deepEqual(
    after.map(row => row.id),
    expectedIds
  );
  for (const [index, kind] of cases.entries()) {
    const prior = before[index];
    const result = after[index];
    assert.ok(prior && result);
    if (!heldCases.has(kind)) {
      assert.deepEqual(result, prior);
      continue;
    }
    assert.ok(result.terminal_at);
    if (prior.terminal_at) assert.deepEqual(result.terminal_at, prior.terminal_at);
    assert.deepEqual(result.fields, {
      ...prior.fields,
      state: 'failed',
      lease_until: null,
      last_error_code: 'acceptance_unknown',
      last_error_detail: null,
    });
  }
}

const temporaryPolicies = (sql: Sql | TransactionSql) => sql<{ polname: string }[]>`
  select polname from pg_policy
  where polname in ('wp11_hold_delivery_read', 'wp11_hold_delivery_write',
    'wp11_hold_audit_read', 'privacy_outcomes_map_install')
  order by polname`;

async function runtimeRights(admin: Sql) {
  const { relations, routines } = await readRuntimeAcl(admin, runtimeRole);
  return {
    relations: relations
      .filter(row => row.relation !== 'notification_delivery_outcomes')
      .map(({ relation, forcedRls, effectiveTable, columns }) => ({
        relation,
        forcedRls,
        effectiveTable,
        columns: columns.map(({ name, effective }) => ({ name, effective })),
      })),
    routines: routines
      .filter(row => row.routine !== 'public.guard_notification_delivery_outcome()')
      .map(({ routine, effectiveExecute, effectiveGrantOption }) => ({
        routine,
        effectiveExecute,
        effectiveGrantOption,
      })),
  };
}

async function proveHoldRefusals(admin: Sql, owner: Sql, statements: string[]) {
  const [role] = await owner<{ name: string }[]>`select current_user as name`;
  assert.ok(role);
  const hold = statements.find(statement => statement.includes('DO $hold$'));
  assert.ok(hold);
  const restore = new Error('roll back injected fixture drift');
  const failures = [
    {
      sql: 'alter table public.notification_deliveries owner to current_user',
      error: /WP-11 hold requires current_user to own/u,
    },
    {
      sql: 'alter table public.audit_log owner to current_user',
      error: /WP-11 hold requires current_user to own/u,
    },
    {
      sql: 'create policy wp11_test_restrict on public.notification_deliveries as restrictive for update to public using (false)',
      error: /WP-11 hold cannot cover all tenants with restrictive policy wp11_test_restrict/u,
    },
    {
      sql: 'create policy wp11_test_restrict on public.audit_log as restrictive for select to public using (false)',
      error: /WP-11 hold cannot cover all tenants with restrictive policy wp11_test_restrict/u,
    },
    {
      sql: 'create policy wp11_hold_audit_read on public.audit_log for select to current_user using (false)',
      error: /policy "wp11_hold_audit_read".*already exists/u,
      preexisting: [{ polname: 'wp11_hold_audit_read' }],
    },
  ];
  await runSequentially(failures, async ({ sql, error, preexisting }) => {
    await assert.rejects(
      admin.begin(async tx => {
        await tx.unsafe(sql);
        await tx`set local role ${tx(role.name)}`;
        await tx`set local row_security = off`;
        await assert.rejects(
          tx.savepoint(async step => {
            await step.unsafe(hold);
          }),
          error
        );
        assert.deepEqual([...(await temporaryPolicies(tx))], preexisting ?? []);
        throw restore;
      }),
      caught => caught === restore
    );
  });
}

export async function proveLegacyHold(admin: Sql, owner: Sql, journal: string, bypasses: boolean) {
  const [role] = await owner`select rolsuper or rolbypassrls as bypasses
    from pg_roles where rolname = current_user`;
  assert.equal(role?.bypasses, bypasses);
  const migration = readMigrationFiles({ migrationsFolder: journal }).at(-1);
  assert.ok(migration);
  assert.match(migration.sql[0] ?? '', /CREATE TABLE "notification_delivery_outcomes"/u);
  await runSequentially([home, foreign], tenant => seedLegacyRows(admin, tenant));
  const homeFreshDeliveryId = `${home}-fresh`;
  await admin`insert into audit_log (id, tenant_id, action, entity_type, entity_id)
    values ('wrong-tenant-redrive-audit', ${foreign}, 'notification.delivery_redriven',
      'notification_delivery', ${homeFreshDeliveryId})`;
  const readRows = () => Promise.all([legacyRows(admin, home), legacyRows(admin, foreign)]);
  const [beforeHome, beforeForeign] = await readRows();
  const beforeRights = await runtimeRights(admin);
  assert.deepEqual([...(await temporaryPolicies(admin))], []);
  if (!bypasses) await proveHoldRefusals(admin, owner, migration.sql);
  assert.deepEqual(await readRows(), [beforeHome, beforeForeign]);

  await owner.begin(async tx => {
    await tx`set local row_security = off`;
    await runSequentially(migration.sql, async statement => {
      await tx.unsafe(statement);
    });
    const [setting] = await tx`show row_security`;
    assert.equal(setting?.row_security, 'off');
  });
  assert.deepEqual(await runtimeRights(admin), beforeRights);
  assert.deepEqual([...(await temporaryPolicies(admin))], []);
  const [afterHome, afterForeign] = await readRows();
  assertHold(home, beforeHome, afterHome);
  assertHold(foreign, beforeForeign, afterForeign);
}
