import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type { Sql, TransactionSql } from 'postgres';
import { runSequentially } from './in-order';
import { readRuntimeAcl } from './runtime-grants-fixture';
import { restricted, runtimeRole } from './wp11-notification-deliveries-rls.fixture';

export const home = 'outcome-home';
export const foreign = 'outcome-foreign';
export const outcomesHoldTag = '0133_wp11_delivery_outcomes';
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

type LegacyRow = { id: string; terminal_at: Date | null; fields: Record<string, unknown> };

const readLegacyRows = (tx: TransactionSql) =>
  tx<LegacyRow[]>`
    select id, terminal_at, to_jsonb(d) - 'terminal_at' as fields
    from public.notification_deliveries d order by id collate "C"`;

const legacyRows = (admin: Sql, tenant: string) => restricted(admin, tenant, readLegacyRows);

function assertHold(
  tenant: string,
  before: readonly LegacyRow[],
  after: readonly LegacyRow[],
  scenario = '0133 migration hold'
) {
  const scope = `${scenario}, ${tenant}`;
  const expectedIds = cases.map(kind => `${tenant}-${kind}`);
  assert.deepEqual(
    before.map(row => row.id),
    expectedIds,
    `${scope}: rows before hold`
  );
  assert.deepEqual(
    after.map(row => row.id),
    expectedIds,
    `${scope}: rows after hold`
  );
  for (const [index, kind] of cases.entries()) {
    const label = `${scope}, ${kind}`;
    const prior = before[index];
    const result = after[index];
    assert.ok(prior && result, label);
    if (!heldCases.has(kind)) {
      assert.deepEqual(result, prior, label);
      continue;
    }
    assert.ok(result.terminal_at, label);
    if (prior.terminal_at) assert.deepEqual(result.terminal_at, prior.terminal_at, label);
    assert.deepEqual(
      result.fields,
      {
        ...prior.fields,
        state: 'failed',
        lease_until: null,
        last_error_code: 'acceptance_unknown',
        last_error_detail: null,
      },
      label
    );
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

const restrictiveAuditPolicy =
  'create policy wp11_test_restrict on public.audit_log as restrictive for select to public using (false)';

async function proveHoldRefusals(admin: Sql, ownerRole: string, hold: string) {
  const restore = new Error('roll back injected fixture drift');
  const failures = [
    {
      name: 'notification_deliveries ownership drift',
      setup: ['alter table public.notification_deliveries owner to current_user'],
      error: /WP-11 hold requires current_user to own/u,
    },
    {
      name: 'audit_log ownership drift',
      setup: ['alter table public.audit_log owner to current_user'],
      error: /WP-11 hold requires current_user to own/u,
    },
    {
      name: 'restrictive notification_deliveries policy',
      setup: [
        'create policy wp11_test_restrict on public.notification_deliveries as restrictive for update to public using (false)',
      ],
      error: /WP-11 hold cannot cover all tenants with restrictive policy wp11_test_restrict/u,
    },
    {
      name: 'restrictive audit_log policy with forced RLS',
      setup: ['alter table public.audit_log force row level security', restrictiveAuditPolicy],
      error: /WP-11 hold cannot cover all tenants with restrictive policy wp11_test_restrict/u,
    },
    {
      name: 'preexisting wp11_hold_audit_read policy',
      setup: [
        'create policy wp11_hold_audit_read on public.audit_log for select to current_user using (false)',
      ],
      error: /policy "wp11_hold_audit_read".*already exists/u,
      preexisting: [{ polname: 'wp11_hold_audit_read' }],
    },
  ];
  await runSequentially(failures, async ({ name, setup, error, preexisting }) => {
    await assert.rejects(
      admin.begin(async tx => {
        await runSequentially(setup, async sql => {
          await tx.unsafe(sql);
        });
        await tx`set local role ${tx(ownerRole)}`;
        await tx`set local row_security = off`;
        await assert.rejects(
          tx.savepoint(async step => {
            await step.unsafe(hold);
          }),
          error,
          name
        );
        assert.deepEqual([...(await temporaryPolicies(tx))], preexisting ?? [], name);
        throw restore;
      }),
      caught => caught === restore,
      name
    );
  });
}

async function proveHoldWithUnforcedAuditPolicy(
  admin: Sql,
  ownerRole: string,
  hold: string,
  [beforeHome, beforeForeign]: [readonly LegacyRow[], readonly LegacyRow[]]
) {
  const name = 'restrictive audit_log policy without forced RLS';
  const restore = new Error('roll back hold with unforced audit policy');
  await assert.rejects(
    admin.begin(async tx => {
      await tx.unsafe(restrictiveAuditPolicy);
      await tx`set local role ${tx(ownerRole)}`;
      await tx`set local row_security = off`;
      await tx.unsafe(hold);
      await tx`reset role`;
      const after = await readLegacyRows(tx);
      assertHold(
        home,
        beforeHome,
        after.filter(row => row.fields.tenant_id === home),
        name
      );
      assertHold(
        foreign,
        beforeForeign,
        after.filter(row => row.fields.tenant_id === foreign),
        name
      );
      throw restore;
    }),
    caught => caught === restore,
    name
  );
}

export async function proveLegacyHold(admin: Sql, owner: Sql, journal: string, bypasses: boolean) {
  const [role] = await owner`select rolsuper or rolbypassrls as bypasses
    from pg_roles where rolname = current_user`;
  assert.equal(role?.bypasses, bypasses);
  const { entries }: { entries: { tag: string }[] } = JSON.parse(
    readFileSync(join(journal, 'meta', '_journal.json'), 'utf8')
  );
  const index = entries.findIndex(entry => entry.tag === outcomesHoldTag);
  const migration = readMigrationFiles({ migrationsFolder: journal })[index];
  assert.ok(migration, `${outcomesHoldTag} is journaled`);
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
  if (!bypasses) {
    const [ownerRole] = await owner<{ name: string }[]>`select current_user as name`;
    assert.ok(ownerRole, 'plain PostgreSQL owner role');
    const hold = migration.sql.find(statement => statement.includes('DO $hold$'));
    assert.ok(hold, '0133 hold statement');
    await proveHoldRefusals(admin, ownerRole.name, hold);
    await proveHoldWithUnforcedAuditPolicy(admin, ownerRole.name, hold, [
      beforeHome,
      beforeForeign,
    ]);
  }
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
