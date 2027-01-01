import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Sql, TransactionSql } from 'postgres';
import { SPONSOR_MAIL_KINDS } from '../src/schema';
import { migrateJournalThrough } from './journal-prefix.support';
import { readRuntimeAcl, runtime } from './runtime-grants-fixture';
import { insert, row, seedSponsorScope, serial, type Scope } from './sponsor-test-fixture';
import { restricted } from './wp11-notification-deliveries-rls.fixture';
import { outcomeJournal } from './wp11-delivery-outcomes-rls.fixture';

const beforeTag = '0134_wp13c_privacy_copy';
const tag = '0135_wp11_sponsor_mail_outcomes';
const migration = readFileSync(new URL(`../drizzle/${tag}.sql`, import.meta.url), 'utf8');
const at = '2026-06-01T00:00:00Z';
const later = '2099-06-01T00:00:00Z';
type Kind = (typeof SPONSOR_MAIL_KINDS)[number];
type LegacyOutcome = readonly [
  string,
  string,
  number,
  string | null,
  string | null,
  string | null,
  boolean,
];
const codes = ['send_failed', 'send_exception', 'facts_unavailable'] as const;
const firstAgeSkipHeld = new Set<Kind>([
  'foreign_account',
  'not_eligible',
  'renewal_notice',
  'membership_end_offer',
  'opt_out_confirmation',
]);
const skipChecks = {
  sponsor_notice: [
    'entry_unbound',
    'entry_ineligible',
    'interval_missing',
    'entry_ended',
    'before_start',
  ],
  handover_confirmed: ['entry_unbound', 'entry_ineligible', 'interval_missing', 'entry_ended'],
  handover_pending: ['entry_unbound', 'dispatch_period_unknown', 'handover_not_live'],
  activation: [
    'entry_unbound',
    'entry_ineligible',
    'interval_missing',
    'entry_ended',
    'before_start',
    'credential_exists',
  ],
  foreign_account: ['entry_opted_out', 'term_ineffective'],
  not_eligible: ['entry_opted_out', 'term_ineffective'],
  renewal_notice: ['entry_revoked', 'successor_exists'],
  membership_end_offer: [
    'user_missing',
    'coverage_remains',
    'subscription_covers',
    'coverage_not_ended',
  ],
  opt_out_confirmation: [],
} satisfies Record<Kind, readonly string[]>;

function legacyOutcomes(kind: Kind): LegacyOutcome[] {
  const activation = kind === 'activation';
  const checks = kind === 'membership_end_offer' ? [] : ['entry_missing'];
  const skipReasons = ['recipient_missing', ...checks, ...skipChecks[kind]];
  return [
    ['fresh', 'queued', 0, null, null, null, false],
    ['queued_attempt', 'queued', 1, null, null, null, true],
    ['queued_error', 'queued', 0, null, null, 'send_failed', true],
    ['queued_lease', 'queued', 0, at, null, null, true],
    ['first_facts_unavailable', 'queued', 1, null, null, 'facts_unavailable', true],
    ['claimed_past', 'claimed', 1, at, null, null, true],
    ['claimed_live', 'claimed', 1, later, null, null, true],
    ['claimed_reclaimed', 'claimed', 2, later, null, 'send_exception', true],
    ['first_sent', 'sent', 1, null, at, null, activation],
    ['retried_sent', 'sent', 2, null, at, null, activation],
    ['leased_skip', 'skipped', 1, at, at, null, true],
    ['never_attempted_skip', 'skipped', 0, null, at, null, false],
    ...codes.flatMap((code): LegacyOutcome[] => [
      [`queued_${code}`, 'queued', 7, null, null, code, true],
      [`failed_${code}`, 'failed', 8, null, at, code, true],
    ]),
    ...skipReasons.flatMap((code): LegacyOutcome[] => [
      [`first_${code}`, 'skipped', 1, null, at, code, false],
      [`retried_${code}`, 'skipped', 2, null, at, code, true],
    ]),
    ['first_aged_mail', 'skipped', 1, null, at, 'aged_mail', firstAgeSkipHeld.has(kind)],
    ['first_email_suppressed', 'skipped', 1, null, at, 'email_suppressed', !activation],
    ['retried_aged_mail', 'skipped', 2, null, at, 'aged_mail', true],
    ['retried_email_suppressed', 'skipped', 2, null, at, 'email_suppressed', true],
  ];
}

const cases = SPONSOR_MAIL_KINDS.flatMap(kind =>
  legacyOutcomes(kind).map(outcome => ({ kind, outcome }))
);
const caseId = (tenant: string, kind: Kind, name: string) => `${tenant}-${kind}-${name}`;
async function seedCase(admin: Sql, scope: Scope, kind: Kind, outcome: LegacyOutcome) {
  const [name, state, attempts, lease_until, terminal_at, last_error_code] = outcome;
  const id = caseId(scope.tenant, kind, name);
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

async function proveAttemptsMutations(owner: Sql, admin: Sql, scope: Scope) {
  const arm = ' OR attempts > 1';
  assert.equal(migration.split(arm).length, 3, 'one attempts arm per predicate');
  const withoutArmAt = (index: number) =>
    migration.slice(0, index) + migration.slice(index + arm.length);
  const withoutHold = withoutArmAt(migration.indexOf(arm));
  const withoutPolicy = withoutArmAt(migration.lastIndexOf(arm));
  const mutations = [
    ['activation', 'email_suppressed'],
    ['renewal_notice', 'entry_revoked'],
  ] as const;
  await serial(mutations, async ([kind, code]) => {
    const id = caseId(scope.tenant, kind, 'mutation');
    await seedCase(admin, scope, kind, ['mutation', 'skipped', 2, null, at, code, true]);
    await assert.rejects(
      owner.begin(async tx => {
        await tx.unsafe(withoutHold);
        await tx`select set_config('app.current_access_tenant_id', ${scope.tenant}, true)`;
        const [actual] = await tx`select state from sponsor_mail_outbox where id = ${id}`;
        assert.equal(actual?.state, 'unconfirmed', `missing hold: ${id}`);
        throw new Error(`mutation survived: ${id}`);
      }),
      {
        code: 'ERR_ASSERTION',
        message: /^missing hold:/u,
        actual: 'skipped',
        expected: 'unconfirmed',
      }
    );
    await assert.rejects(
      owner.begin(tx => tx.unsafe(withoutPolicy)),
      /sponsor hold count mismatch/u
    );
    await admin`delete from sponsor_mail_outbox where id = ${id}`;
  });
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
  const home = await seedSponsorScope(admin, tenants[0]);
  await proveAttemptsMutations(owner, admin, home);
  const foreign = await seedSponsorScope(admin, tenants[1]);
  await serial([home, foreign], scope =>
    serial(cases, ({ kind, outcome }) => seedCase(admin, scope, kind, outcome))
  );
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
    for (const { kind, outcome } of cases) {
      const id = caseId(tenant, kind, outcome[0]);
      const held = outcome[6];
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
  const other = caseId(tenants[1], 'sponsor_notice', 'fresh');
  const fresh = caseId(tenant, 'sponsor_notice', 'fresh');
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
