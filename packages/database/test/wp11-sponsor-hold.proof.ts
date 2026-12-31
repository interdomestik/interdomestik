import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Sql, TransactionSql } from 'postgres';
import { migrateJournalThrough } from './journal-prefix.support';
import { readRuntimeAcl, runtime } from './runtime-grants-fixture';
import { insert, row, seedSponsorScope, serial } from './sponsor-test-fixture';
import { restricted } from './wp11-notification-deliveries-rls.fixture';
import { outcomeJournal } from './wp11-delivery-outcomes-rls.fixture';

const beforeTag = '0134_wp13c_privacy_copy';
const tag = '0135_wp11_sponsor_mail_outcomes';
const migration = readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), 'utf8');
const at = '2026-06-01T00:00:00Z';
const later = '2099-06-01T00:00:00Z';
const cases = [
  ['fresh', 'sponsor_notice', 'queued', 0, null, null, null, false],
  ['queued_attempt', 'sponsor_notice', 'queued', 1, null, null, null, true],
  ['queued_error', 'sponsor_notice', 'queued', 0, null, null, 'send_failed', true],
  ['queued_lease', 'sponsor_notice', 'queued', 0, at, null, null, true],
  ['claimed_past', 'activation', 'claimed', 1, at, null, null, true],
  ['claimed_live', 'sponsor_notice', 'claimed', 2, later, null, null, true],
  ['failed', 'renewal_notice', 'failed', 8, null, at, 'send_exception', true],
  ['sent', 'sponsor_notice', 'sent', 1, null, at, null, false],
  ['activation_ack', 'activation', 'sent', 1, null, at, null, true],
  ['ordinary_skip', 'renewal_notice', 'skipped', 2, at, at, 'entry_revoked', false],
  ['activation_skip', 'activation', 'skipped', 1, null, at, 'email_suppressed', false],
  ['activation_leased_skip', 'activation', 'skipped', 1, at, at, 'entry_revoked', true],
  ['activation_reclaimed_skip', 'activation', 'skipped', 2, null, at, 'email_suppressed', true],
] as const;

async function seed(admin: Sql, tenant: string) {
  const scope = await seedSponsorScope(admin, tenant);
  await serial(
    cases,
    async ([name, kind, state, attempts, lease_until, terminal_at, last_error_code]) => {
      const id = `${tenant}-${name}`;
      await insert(admin, 'sponsor_mail_outbox', {
        ...row(scope, 'sponsor_mail_outbox'),
        id,
        idempotency_key: id,
        kind,
        state,
        attempts,
        lease_until,
        terminal_at,
        last_error_code,
      });
    }
  );
}

const readRows = (sql: Sql | TransactionSql) => sql<
  { id: string; terminal: string | null; fields: Record<string, unknown> }[]
>`
  select id, terminal_at::text as terminal, to_jsonb(o) - 'terminal_at' as fields
  from public.sponsor_mail_outbox o order by id collate "C"`;

const readPolicies = (admin: Sql) => admin`
  select policyname, permissive, roles, cmd, qual, with_check from pg_policies
  where schemaname = 'public' and tablename = 'sponsor_mail_outbox' order by policyname`;

async function accessCatalog(admin: Sql) {
  const table = await admin`select relowner, relrowsecurity, relforcerowsecurity, relacl
    from pg_class where oid = 'public.sponsor_mail_outbox'::regclass`;
  const columns = await admin`select attname,attacl from pg_attribute
    where attrelid = 'public.sponsor_mail_outbox'::regclass and attnum > 0 order by attnum`;
  const provisioner = await admin`select proowner,proacl,proconfig,pg_get_functiondef(oid) as body
    from pg_proc where oid = 'public.interdomestik_apply_runtime_grants(name)'::regprocedure`;
  return {
    table: [...table],
    columns: [...columns],
    provisioner: [...provisioner],
    policies: [...(await readPolicies(admin))],
    runtime: await readRuntimeAcl(admin, runtime),
  };
}

export async function proveSponsorHold(owner: Sql, admin: Sql) {
  await migrateJournalThrough(owner, outcomeJournal, beforeTag);
  const [role] =
    await owner`select rolsuper, rolbypassrls from pg_roles where rolname = current_user`;
  assert.deepEqual(role, { rolsuper: false, rolbypassrls: false });
  const empty = await readRows(admin);
  const rollback = new Error('rollback WP-11 hold proof');
  await assert.rejects(
    owner.begin(async tx => {
      await tx.unsafe(migration);
      throw rollback;
    }),
    rollback
  );
  assert.deepEqual(await readRows(admin), empty);

  const tenants = ['sponsor-hold-home', 'sponsor-hold-foreign'] as const;
  await serial(tenants, tenant => seed(admin, tenant));
  const before = await readRows(admin);
  const rights = await accessCatalog(admin);
  await assert.rejects(
    owner.begin(async tx => {
      await tx.unsafe(migration);
      throw rollback;
    }),
    rollback
  );
  assert.deepEqual(await readRows(admin), before);
  assert.deepEqual(await accessCatalog(admin), rights);

  await assert.rejects(
    owner.begin(async tx => {
      await tx`create policy sponsor_hold_refusal_proof on public.sponsor_mail_outbox
      as restrictive for select to public using (false)`;
      await tx.unsafe(migration);
    }),
    /unexpected policy posture/u
  );
  assert.deepEqual(await readRows(admin), before);
  assert.deepEqual(await accessCatalog(admin), rights);
  await assert.rejects(
    admin.begin(async tx => {
      await tx.unsafe(migration);
    }),
    /requires the current table owner/u
  );
  await migrateJournalThrough(owner, outcomeJournal, tag);
  const after = await readRows(admin);
  assert.deepEqual(await accessCatalog(admin), rights);
  assert.deepEqual(
    after.map(row => row.id),
    before.map(row => row.id)
  );
  const cutovers = new Set<string>();
  for (const tenant of tenants) {
    for (const [name, , , , , , , held] of cases) {
      const id = `${tenant}-${name}`;
      const original = before.find(row => row.id === id);
      const migrated = after.find(row => row.id === id);
      assert.ok(original && migrated, id);
      if (!held) {
        assert.deepEqual(migrated, original, id);
        continue;
      }
      assert.deepEqual(
        migrated.fields,
        { ...original.fields, state: 'unconfirmed', lease_until: null },
        id
      );
      assert.ok(migrated.terminal, id);
      if (original.terminal) assert.equal(migrated.terminal, original.terminal, id);
      else cutovers.add(migrated.terminal);
    }
  }
  assert.equal(cutovers.size, 1);
  const checks = await admin`select conname, convalidated from pg_constraint
    where conrelid = 'public.sponsor_mail_outbox'::regclass
      and conname in ('sponsor_mail_outbox_terminal_check','sponsor_mail_outbox_dispatching_check')
    order by conname`;
  assert.deepEqual(
    [...checks],
    [
      { conname: 'sponsor_mail_outbox_dispatching_check', convalidated: true },
      { conname: 'sponsor_mail_outbox_terminal_check', convalidated: true },
    ]
  );
  const tenant = tenants[0];
  const other = `${tenants[1]}-fresh`;
  const fresh = `${tenant}-fresh`;
  await restricted(admin, tenant, async tx => {
    assert.deepEqual(
      [...(await tx`select id from sponsor_mail_outbox where id in (${fresh}, ${other})`)],
      [{ id: fresh }]
    );
    assert.equal(
      (
        await tx`update sponsor_mail_outbox set last_error_code = 'facts_unavailable'
      where id = ${other} returning id`
      ).length,
      0
    );
  });
  await assert.rejects(
    restricted(admin, tenant, async tx => {
      await tx`update sponsor_mail_outbox set state = 'dispatching', lease_until = null where id = ${fresh}`;
    }),
    { code: '23514', constraint_name: 'sponsor_mail_outbox_dispatching_check' }
  );
  await assert.rejects(
    restricted(admin, tenant, async tx => {
      await tx`update sponsor_mail_outbox set state = 'unconfirmed', terminal_at = null where id = ${fresh}`;
    }),
    { code: '23514', constraint_name: 'sponsor_mail_outbox_terminal_check' }
  );
}
