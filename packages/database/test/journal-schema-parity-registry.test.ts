import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { loadSqlManagedObjects } from '../../../scripts/ci/sql-managed-objects.mjs';
import { wp18RevisionAudience, wp18RuntimeDependencies } from '../src/release-k1-catalog';
import { sha256 } from '../src/release-migration-journal';
import { factKey } from './journal-schema-parity.catalog';
import {
  type DrizzleSnapshot,
  structuralFacts,
  twinStatements,
} from './journal-schema-parity.declared';
import {
  ABSENT,
  compareWithExpectedModel,
  type Registry,
  isSqlManagedFact,
} from './journal-schema-parity.support';

// CHK-12, fourth part: what the registry may never admit, and the view namespace. Pure; the
// comparison rules themselves are journal-schema-parity.test.ts.
const here = path.dirname(fileURLToPath(import.meta.url));
const registry: Registry = loadSqlManagedObjects();
const snapshot = JSON.parse(
  readFileSync(path.resolve(here, '../drizzle/meta/0100_snapshot.json'), 'utf8')
) as DrizzleSnapshot;

const key = (kind: string, ...parts: unknown[]) => factKey(kind, parts);
const SQL_INDEX = key('index', 'public', 'claim_messages', 'idx_claim_messages_tenant_id');
const UNIQUE_INDEX = 'agent_commissions_tenant_subscription_type_uq';

test('a registry entry can never admit an absent object', () => {
  const entry = registry.objects.find(object => object.key === SQL_INDEX);
  assert.ok(entry, 'the SQL-only index is a registry entry');
  const built = new Map(registry.objects.map(object => [object.key, object.value]));
  built.delete(SQL_INDEX);
  const none = new Map<string, string>();
  const missing = compareWithExpectedModel(none, registry, built, { drift: [] });
  assert.deepEqual(missing, [
    { key: SQL_INDEX, problem: 'registry-missing', expected: entry.value },
  ]);
  // Rewriting only the registry value to the absence marker must not make the absence pass.
  const rewritten = {
    objects: registry.objects.map(object =>
      object.key === SQL_INDEX ? { ...object, value: ABSENT } : object
    ),
  };
  assert.deepEqual(compareWithExpectedModel(none, rewritten, built, { drift: [] }), [
    { key: SQL_INDEX, problem: 'registry-absent', expected: ABSENT },
  ]);
  // Built anyway, it is unexplained as well.
  const present = new Map([...built, [SQL_INDEX, entry.value]]);
  assert.deepEqual(
    compareWithExpectedModel(none, rewritten, present, { drift: [] }).map(d => d.problem),
    ['registry-absent', 'unexplained']
  );
});

test('the registry can never expect a disabled constraint or an unusable index', () => {
  for (const [abnormal, value] of [
    [key('constraint-enforcement', 'public', 'crm_routing_rules', 'fk'), 'D'],
    [key('invalid-index', 'public', 'agent_commissions', UNIQUE_INDEX), 'invalid'],
    [key('a-later-kind', 'public', 'claim'), 'x'],
  ]) {
    const admitted = { objects: [{ key: abnormal, value, migration: 'x' }] };
    const built = new Map([[abnormal, value]]);
    assert.deepEqual(compareWithExpectedModel(new Map(), admitted, built, { drift: [] }), [
      { key: abnormal, problem: 'registry-forbidden', actual: value },
      { key: abnormal, problem: 'unexplained', actual: value },
    ]);
  }
});

test('the registry file holds no absence and only the reviewed kinds', () => {
  for (const entry of registry.objects) {
    assert.notEqual(entry.value, ABSENT, entry.key);
    assert.ok(isSqlManagedFact(entry.key), entry.key);
  }
});

test('a view outside public is refused, not compared as the public view', () => {
  const views = snapshot.views ?? {};
  const [name, view] =
    Object.entries(views).find(([, v]) => v.name === 'tenant_entity_boundaries') ?? [];
  assert.ok(name && view, 'the snapshot declares the view');
  assert.equal(
    structuralFacts(snapshot).get(key('relation', 'public', 'tenant_entity_boundaries')),
    'view'
  );
  const moved = { ...snapshot, views: { ...views, [name]: { ...view, schema: 'drizzle' } } };
  assert.throws(() => structuralFacts(moved), /the parity model does not cover: view drizzle\./u);
  assert.throws(() => twinStatements(moved), /the parity model does not cover: view drizzle\./u);
});

test('the B1 SQL registry requires the exact prior-paid revision primary key', () => {
  const primaryKey = key('pk', 'public', 'membership_prior_paid_list_revisions');
  const expected =
    'membership_prior_paid_list_revision_pk ["tenant_id","legal_entity_id","list_id","revision"]';
  const selected = {
    objects: registry.objects.filter(entry => entry.key === primaryKey),
  };
  assert.deepEqual(selected.objects, [
    { key: primaryKey, value: expected, migration: '0120_wp07_prior_paid_list_revisions' },
  ]);
  assert.deepEqual(
    compareWithExpectedModel(new Map(), selected, new Map([[primaryKey, expected]]), { drift: [] }),
    []
  );
  assert.deepEqual(compareWithExpectedModel(new Map(), selected, new Map(), { drift: [] }), [
    { key: primaryKey, problem: 'registry-missing', expected },
  ]);
  const wrong = 'membership_prior_paid_list_revision_pk ["tenant_id","list_id","revision"]';
  assert.deepEqual(
    compareWithExpectedModel(new Map(), selected, new Map([[primaryKey, wrong]]), { drift: [] }),
    [{ key: primaryKey, problem: 'changed', expected, actual: wrong }]
  );
});

test('the B1 exact primary-key registration cannot admit unrelated primary keys', () => {
  const unrelated = key('pk', 'public', 'membership_periods');
  const value = 'membership_periods_pkey ["id"]';
  assert.equal(isSqlManagedFact(unrelated), false);
  const proposed = {
    objects: [{ key: unrelated, value, migration: '0120_wp07_prior_paid_list_revisions' }],
  };
  assert.deepEqual(
    compareWithExpectedModel(new Map(), proposed, new Map([[unrelated, value]]), { drift: [] }),
    [
      { key: unrelated, problem: 'registry-forbidden', actual: value },
      { key: unrelated, problem: 'unexplained', actual: value },
    ]
  );
});

test('A1 reset and recovery use the reviewed WP18 audience and dependency SQL', () => {
  assert.equal(
    sha256(wp18RevisionAudience),
    '12f96577c438a1f2310b6b547eed13cd7237cea1ebee56d738d1f9200f673ffc'
  );
  assert.equal(
    sha256(wp18RuntimeDependencies),
    'e7d5ed31632e990b4fa084fa39be4aa6ceba1a6a8f9f652366bb8d1139f69afb'
  );
});

test('0129 confines the four PUBLIC policy overlaps to the Billing owner in SQL and parity', () => {
  const tag = '0129_office_registration';
  const migration = readFileSync(path.resolve(here, '../drizzle', tag + '.sql'), 'utf8').replace(
    /\s+/gu,
    ' '
  );
  const owner = 'interdomestik_office_billing_owner';
  for (const [table, policy, command] of [
    ['membership_import_lists', 'office_list_only', 'all'],
    ['membership_import_rows', 'office_row_only', 'all'],
    ['membership_import_assignments', 'office_assignment_only', 'all'],
    ['audit_log', 'office_audit_only', 'insert'],
  ]) {
    const header = `CREATE POLICY ${policy} ON public.${table} AS RESTRICTIVE FOR ${command.toUpperCase()} TO ${owner}`;
    const clause = migration.split(header)[1]?.split(';')[0];
    assert.ok(clause, header);
    const entry = registry.objects.find(
      item => item.key === key('policy', 'public', table, policy)
    );
    assert.ok(entry, policy);
    assert.equal(entry.migration, tag, policy);
    const prefix = `restrictive for ${command} to ["${owner}"] using `;
    assert.ok(entry.value.startsWith(prefix), policy);
    const [using, check] = entry.value.slice(prefix.length).split(' check ');
    if (command === 'all') {
      const [read, write] = clause.split(' WITH CHECK ');
      assert.equal(read, ' USING ' + write);
      assert.equal(using, check);
      assert.ok(using.includes("source_key ~~ 'office:%'::text"));
    } else {
      const actions = [
        'submit',
        'verify_proof',
        'reject',
        'approve_and_fulfill',
        'suspend',
        'scope_issued',
        'scope_revoked',
        'operator_baseline',
      ].map(action => `'office_registration.${action}'`);
      assert.equal(
        clause,
        ` WITH CHECK (entity_type = 'office_registration' AND action IN ( ${actions.join(', ')} ))`
      );
      assert.equal(using, '-');
      assert.deepEqual(check.match(/'office_registration[.][a-z_]+'/gu), actions);
    }
  }
});

test('0129 restricts Billing to pilot reads and locks on all three identity tables', () => {
  const migration = '0129_office_registration';
  const file = path.resolve(here, '../drizzle', migration + '.sql');
  const sql = readFileSync(file, 'utf8').replace(/\s+/gu, ' ');
  const owner = 'interdomestik_office_billing_owner';
  const clause =
    'USING (tenant_id IN (SELECT tenant_id FROM public.pilot_role_binding)) WITH CHECK (false);';
  const using = '(tenant_id IN ( SELECT pilot_role_binding.tenant_id\n   FROM pilot_role_binding))';
  for (const [table, policy] of [
    ['branches', 'office_branch_only'],
    ['legal_entities', 'office_entity_only'],
    ['user', 'office_user_only'],
  ]) {
    const relation = table === 'user' ? '"user"' : table;
    const header = `CREATE POLICY ${policy} ON public.${relation} AS RESTRICTIVE FOR ALL TO ${owner}`;
    assert.ok(sql.includes(`${header} ${clause}`), header);
    const policyKey = key('policy', 'public', table, policy);
    const value = `restrictive for all to ["${owner}"] using ${using} check false`;
    assert.deepEqual(
      registry.objects.filter(entry => entry.key === policyKey),
      [{ key: policyKey, value, migration }]
    );
  }
});

test('0129 checks ownership before locking and reads the target and ACLs under the lock', () => {
  const tag = '0129_office_registration';
  const migration = readFileSync(path.resolve(here, '../drizzle', tag + '.sql'), 'utf8');
  const acquire = migration.split('$lock$')[1];
  assert.match(
    acquire,
    /p\.proowner = current_user::regrole[^]*RAISE EXCEPTION 'Runtime grants must be applied by the migration owner';[^]*current_setting\('lock_timeout'\)::interval NOT BETWEEN interval '1 ms' AND interval '5 s'/u
  );
  assert.doesNotMatch(acquire, /\b(?:pg_policy|pg_settings|pg_roles)\b/iu);
  assert.match(
    acquire,
    /pg_advisory_xact_lock\(930802\);\s+LOCK TABLE public\.membership_prior_paid_list_revisions IN ACCESS SHARE MODE;/u
  );
  assert.ok(
    migration.includes(
      "entry_anchor constant text := '  IF current_setting(''server_version_num'')"
    )
  );
  assert.ok(migration.includes('body := replace(body, entry_anchor, acquire || entry_anchor)'));
  assert.ok(migration.includes('body := replace(body, exit_anchor, exit_anchor || update_roles'));
  assert.match(migration, /IF previous_roles IS DISTINCT FROM expected THEN[^]*?ALTER POLICY/u);
});

test('0132 owns the current runtime provisioner and scopes its changes to the outer grant block', () => {
  const tag = '0132_wp12_recipient_proof';
  const migration = readFileSync(path.resolve(here, '../drizzle', tag + '.sql'), 'utf8');
  const runtime = migration.split('$runtime$')[1];
  assert.match(runtime, /declarations := left\(definition, grant_offset - 1\)/u);
  assert.match(runtime, /substring\(definition FROM grant_offset \+ length\(grant_anchor\)\)/u);
  const entry = registry.objects.find(
    item =>
      item.key === key('function', 'public', 'interdomestik_apply_runtime_grants(target name)')
  );
  assert.equal(entry?.migration, tag);
});

test('0129 preserves all ten office tenant references outside the declaration snapshot', () => {
  const tag = '0129_office_registration';
  const migration = readFileSync(path.resolve(here, '../drizzle', tag + '.sql'), 'utf8');
  const [generated, custom] = migration.split('-- Staff-intake PR 3 (custom SQL)');
  const declared = structuralFacts(
    JSON.parse(readFileSync(path.resolve(here, '../drizzle/meta/0129_snapshot.json'), 'utf8'))
  );
  const references = [
    ['office_operator_role_versions', 'user_id', 'user'],
    ['office_registration_scopes', 'branch_id', 'branches'],
    ['office_registration_scopes', 'legal_entity_id', 'legal_entities'],
    ...['recorder', 'proof_reviewer', 'decider', 'case_verifier', 'converter'].map(actor => [
      'office_registration_scopes',
      actor + '_id',
      'user',
    ]),
    ['office_registrations', 'member_user_id', 'user'],
    ['office_registrations', 'period_id', 'membership_periods'],
  ];
  const entries = registry.objects.filter(e => e.migration === tag && e.key.startsWith('fk '));
  assert.equal(entries.length, references.length);
  for (const [table, column, target] of references) {
    const fk = key('fk', 'public', table, ['tenant_id', column], 'public', target, [
      'tenant_id',
      'id',
    ]);
    const definition = `FOREIGN KEY ("tenant_id","${column}") REFERENCES "public"."${target}"("tenant_id","id") ON DELETE no action ON UPDATE no action;`;
    assert.equal(declared.has(fk), false);
    assert.ok(!generated.includes(definition));
    assert.ok(
      custom
        .split('\n')
        .some(line => line.startsWith(`ALTER TABLE "${table}" `) && line.includes(definition)),
      fk
    );
    const entry = entries.find(e => e.key === fk);
    assert.equal(entry?.value, 'delete=no action update=no action match=s');
    assert.ok(entry);
    assert.equal(
      compareWithExpectedModel(new Map(), { objects: [entry] }, new Map(), { drift: [] })[0]
        ?.problem,
      'registry-missing'
    );
  }
  assert.equal(
    [...declared.keys()].filter(k => k.startsWith('fk ["public","office_registr')).length,
    2
  );
});
