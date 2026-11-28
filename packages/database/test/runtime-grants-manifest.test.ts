import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertTransactionalMigration } from '../src/release-migration-sql';
import { pendingRuntimeGrantsBoundaries } from '../src/release-runtime-grants-expand';
import {
  assertKnownRuntimeGrantsPins,
  runtimeGrantsMigrationTags,
} from '../src/release-runtime-grants-migrations';
import { checkRuntimeGrantInventory } from './runtime-grants-inventory.fixture';
import {
  compareCodeUnits,
  lockGuardRoutines,
  runtimeGrantRelations,
  runtimeGrantRoutines,
  sensitiveRuntimeRelations,
} from './runtime-grants.manifest';

const folder = new URL('../drizzle/', import.meta.url);
const journal: { entries: { tag: string; idx: number }[] } = JSON.parse(
  readFileSync(new URL('meta/_journal.json', folder), 'utf8')
);
const migration = (tag: string) => readFileSync(new URL(`${tag}.sql`, folder), 'utf8');

function createdRelations(sql: string) {
  const creation =
    /^CREATE (?:OR REPLACE )?(?:TABLE|VIEW|SEQUENCE) (?:IF NOT EXISTS )?(?:(?:"public"|public)\.)?"?(\w+)"?/iu;
  return sql.split(/\r\n|[\r\n\u2028\u2029]/u).flatMap(line => {
    const match = creation.exec(line.trimStart());
    return match ? [match[1]] : [];
  });
}

test('the integrated SQL and inventory describe the same complete runtime grants', () => {
  const sql = migration('0116_wp15_runtime_grants');
  for (const statement of sql.split('--> statement-breakpoint'))
    assertTransactionalMigration(statement);
  const list = sql.split('-- BEGIN RUNTIME GRANT LIST')[1].split('-- END RUNTIME GRANT LIST')[0];
  const granted = new Map<string, Record<string, string[] | '*'>>();
  for (const [, statement] of list.matchAll(/'(GRANT [^']+)'/gu)) {
    const [, operations, objects] =
      /^GRANT (.+?) ON (.+?) TO %I$/u.exec(statement.replaceAll(/\s+/gu, ' ')) ?? [];
    assert.ok(operations && objects, statement);
    for (const relation of objects.split(', ')) {
      const name = relation.replace(/^public\./u, '').replaceAll('"', '');
      const values = granted.get(name) ?? {};
      for (const [, operation, columns] of operations.matchAll(/([A-Z]+)(?: \(([^)]+)\))?/gu)) {
        assert.equal(values[operation], undefined, `${name} ${operation} appears twice`);
        values[operation] = columns ? columns.replaceAll('"', '').split(', ') : '*';
      }
      granted.set(name, values);
    }
  }
  assert.equal(granted.size, 105);
  const signatures = sql.match(/granted_routines constant regprocedure\[\] := ARRAY\[([^\]]+)\]/u);
  assert.ok(signatures);
  const routines = [...signatures[1].matchAll(/'([^']+)'/gu)].map(match => match[1]);
  assert.deepEqual(
    [...routines].sort(compareCodeUnits),
    [...runtimeGrantRoutines].sort(compareCodeUnits)
  );
  assert.deepEqual(
    granted,
    new Map([...runtimeGrantRelations].filter(([, grants]) => Object.keys(grants).length > 0))
  );
  const created = new Set(
    journal.entries.slice(0, 116).flatMap(entry => createdRelations(migration(entry.tag)))
  );
  assert.deepEqual(created, new Set(runtimeGrantRelations.keys()));
});

test('runtime relation FORCE RLS expectations match the journal', () => {
  const sql = migration('0116_wp15_runtime_grants');
  const list = sql.match(/forced_rls_relations constant text\[\] := ARRAY\[([^\]]+)\]/u);
  assert.ok(list);
  const expected = new Set<string>();
  for (const { tag } of journal.entries) {
    for (const [, name, undo] of migration(tag).matchAll(
      /\bALTER TABLE\s+(?:public\.)?"?(\w+)"?\s+(NO\s+)?FORCE ROW LEVEL SECURITY\b/giu
    )) {
      if (undo) expected.delete(name);
      else if (Object.keys(runtimeGrantRelations.get(name) ?? {}).length > 0) expected.add(name);
    }
    if (tag === '0116_wp15_runtime_grants') break;
  }
  assert.deepEqual(new Set([...list[1].matchAll(/'([^']+)'/gu)].map(match => match[1])), expected);
});

test('the lock-guard body pins match the reviewed journal definitions', () => {
  const sql = migration('0116_wp15_runtime_grants');
  for (const [tag, name] of [
    ['0099_acq3b_sponsor_seats', 'sponsor_reject_update_fn'],
    ['0101_wp07_exchange_rates', 'exchange_rate_reject_mutation_fn'],
  ]) {
    const body = migration(tag).split(`${name}()\n`)[1]?.split('$$')[1];
    assert.ok(body);
    const hash = createHash('sha256').update(body).digest('hex');
    assert.ok(sql.includes(`('public.${name}()', '${hash}')`));
  }
});

test('the release ACL evidence and final EXECUTE denial cover every 0114 ownership transfer', () => {
  const transfers = [
    ...migration('0114_wp12_1_inbound_documents').matchAll(
      /ALTER FUNCTION (public\.\w+\([^)]*\))\s+OWNER TO (interdomestik_wp12_\w+);/gu
    ),
  ];
  assert.equal(transfers.length, 7);
  assert.equal(new Set(transfers.map(([, , owner]) => owner)).size, 2);
  const protectedRoutines = transfers.map(([, signature]) => signature);
  const denial = migration('0116_wp15_runtime_grants').match(
    /unnest\(ARRAY\[([^\]]+)\]::regprocedure\[\] \|\| provision_function\) AS protected/u
  );
  assert.ok(denial);
  const signatures = (source: string) =>
    [...source.matchAll(/'(public\.[^']+\))'/gu)]
      .map(([, signature]) => signature)
      .sort(compareCodeUnits);
  assert.deepEqual(signatures(denial[1]), [...protectedRoutines].sort(compareCodeUnits));
  const evidence = readFileSync(new URL('../src/release-runtime-acl.ts', import.meta.url), 'utf8');
  assert.deepEqual(
    signatures(evidence),
    [
      ...runtimeGrantRoutines,
      ...protectedRoutines,
      ...lockGuardRoutines,
      'public.interdomestik_apply_runtime_grants(name)',
    ].sort(compareCodeUnits)
  );
});

const registeredRuntimeGrantsTag = '0116_wp15_runtime_grants';
const migrationPath = (tag: string) => `packages/database/drizzle/${tag}.sql`;
const registeredPath = migrationPath(registeredRuntimeGrantsTag);
const nextPath = migrationPath('0117_inventory_fixture');
const directGrant = `${nextPath}: direct grant to interdomestik_runtime_rls`;
const unsupportedExecute = `${nextPath}: EXECUTE requires one ordinary SQL string literal`;
const ordinary = (value: string) => `'${value.replaceAll("'", "''")}'`;
const wrapped = (command: string) => `DO $block$ BEGIN ${command}; END; $block$;`;
const runtimeGrant = 'GRANT SELECT ON public.referrals TO interdomestik_runtime_rls';

test('every journaled replacement is registered and post-0116 SQL passes the inventory', () => {
  const initial = journal.entries.findIndex(({ tag }) => tag === registeredRuntimeGrantsTag);
  assert.ok(initial >= 0);
  const registered = journal.entries
    .slice(initial)
    .filter(({ tag }) => checkRuntimeGrantInventory(migration(tag), migrationPath(tag)))
    .map(({ tag }) => tag);
  assert.deepEqual(registered, [...runtimeGrantsMigrationTags]);
});

const granteeLists = [
  'interdomestik_runtime_rls, reader, writer',
  'reader, INTERDOMESTIK_RUNTIME_RLS, writer',
  'reader, writer, interdomestik_runtime_rls',
  '"interdomestik_runtime_rls", reader, writer',
  `"O'Reilly, analyst", /* next role */ GROUP "interdomestik_runtime_rls", writer`,
  'reader, writer, "interdomestik_runtime_rls"',
];

test('the grant inventory rejects runtime grants in direct SQL and each EXECUTE literal form', () => {
  const operands = [
    ['ordinary', ordinary, directGrant],
    ['escape E', (sql: string) => `E${ordinary(sql)}`, unsupportedExecute],
    ['escape e', (sql: string) => `e${ordinary(sql)}`, unsupportedExecute],
    ['untagged dollar', (sql: string) => `$$${sql}$$`, unsupportedExecute],
    ['tagged dollar', (sql: string) => `$command$${sql}$command$`, unsupportedExecute],
  ] as const;
  for (const grantees of granteeLists) {
    const sql = `GRANT SELECT ON public.referrals TO ${grantees}`;
    assert.throws(() => checkRuntimeGrantInventory(`${sql};`, nextPath), { message: directGrant });
    for (const [label, operand, message] of operands) {
      assert.throws(
        () => checkRuntimeGrantInventory(wrapped(`EXECUTE ${operand(sql)}`), nextPath),
        { message },
        `${label}: ${grantees}`
      );
    }
  }
});

test('the grant inventory refuses unsupported EXECUTE expressions even without grant text', () => {
  for (const operand of [
    "E'SELECT 1'",
    "e'SELECT 1'",
    String.raw`E'\x47RANT SELECT ON public.referrals TO interdomestik_runtime_rls'`,
    String.raw`e'GRANT SELECT ON public.referrals TO \x69nterdomestik_runtime_rls'`,
    '$$SELECT 1$$',
    '$command$SELECT $value$1;$value$$command$',
    "'SELECT ' || '1'",
    "('SELECT 1')",
    "pg_catalog.format('SELECT %L', value)",
    'command_text',
    "'SELECT 1'::text",
    "'SELECT '\n'1'",
  ]) {
    assert.throws(
      () => checkRuntimeGrantInventory(wrapped(`EXECUTE ${operand}`), nextPath),
      { message: unsupportedExecute },
      operand
    );
  }
});

test('the grant inventory inspects nested executable bodies and rejects malformed boundaries', () => {
  const fixedSql = `SELECT 1; ${runtimeGrant};`;
  const command = `EXECUTE ${ordinary(fixedSql)};`;
  const body = `BEGIN ${command} END;`;
  for (const sql of [
    `DO LANGUAGE plpgsql ${ordinary(body)};`,
    `DO $outer$ BEGIN DO $inner$${body}$inner$; END; $outer$;`,
    `CREATE OR REPLACE FUNCTION f() RETURNS void LANGUAGE plpgsql AS $routine$${body}$routine$;`,
    `CREATE PROCEDURE p() AS $routine$${body}$routine$ LANGUAGE plpgsql;`,
    `DO $outer$ BEGIN RETURN QUERY EXECUTE ${ordinary(runtimeGrant)}; END; $outer$;`,
  ]) {
    assert.throws(() => checkRuntimeGrantInventory(sql, nextPath), { message: directGrant });
  }
  assert.throws(
    () =>
      checkRuntimeGrantInventory(
        `ALTER DEFAULT PRIVILEGES ${runtimeGrant.replace('public.referrals', 'TABLES')};`,
        nextPath
      ),
    { message: directGrant }
  );
  for (const sql of [
    "DO $outer$ BEGIN EXECUTE 'SELECT 1; END; $outer$;",
    "DO $outer$ BEGIN EXECUTE E'no close; END; $outer$;",
    'DO $outer$ BEGIN EXECUTE $inner$SELECT 1; END; $outer$;',
    'SELECT $outer$unterminated$OUTER$;',
    '/* outer /* inner */',
    `DO LANGUAGE plpgsql 'BEGIN NULL; END;'\n${ordinary(body)};`,
  ]) {
    assert.throws(
      () => checkRuntimeGrantInventory(sql, nextPath),
      /unterminated|unsupported DO/u,
      sql
    );
  }
  let nested = runtimeGrant;
  for (let index = 0; index < 8; index++)
    nested = `DO $d${index}$ BEGIN ${nested}; END; $d${index}$`;
  assert.throws(
    () => checkRuntimeGrantInventory(nested, nextPath),
    /nesting exceeds inventory limit/u
  );
});

test('the grant inventory leaves comments, diagnostic literals and static uses opaque', () => {
  const diagnostic = `DO $block$ BEGIN
    RAISE NOTICE 'EXECUTE ''${runtimeGrant}''';
    RAISE NOTICE $message$EXECUTE E'${runtimeGrant}';$message$;
    -- EXECUTE '${runtimeGrant}';
    /* outside /* EXECUTE format('something'); */ ${runtimeGrant}; */
    EXECUTE /* comment /* nested */ */ ${ordinary(`SELECT '${runtimeGrant};', $text$${runtimeGrant};$text$`)};
    EXECUTE 'GRANT SELECT ON public.referrals TO reader, "INTERDOMESTIK_RUNTIME_RLS", writer';
    INSERT INTO public.referrals VALUES (1) ON CONFLICT DO NOTHING;
  END; $block$;
  SELECT $command$EXECUTE '${runtimeGrant}';$command$;
  SELECT E'EXECUTE ${runtimeGrant};';
  GRANT EXECUTE ON FUNCTION f() TO reader;
  CREATE TRIGGER report AFTER INSERT ON a FOR EACH STATEMENT EXECUTE FUNCTION f();`;
  assert.equal(checkRuntimeGrantInventory(diagnostic, nextPath), false);
});

test('the grant inventory accepts only the exact registered historical provisioner', () => {
  const sql = migration(registeredRuntimeGrantsTag);
  assert.equal(checkRuntimeGrantInventory(sql, registeredPath), true);
  for (const addition of [runtimeGrant, wrapped(`EXECUTE ${ordinary(runtimeGrant)}`)]) {
    assert.throws(
      () => checkRuntimeGrantInventory(`${sql}\n${addition};`, registeredPath),
      /registered provisioner bytes changed/u
    );
  }
  assert.throws(() => checkRuntimeGrantInventory(sql, nextPath));
  assert.throws(
    () =>
      checkRuntimeGrantInventory(
        "SELECT public.interdomestik_apply_runtime_grants('interdomestik_runtime_rls');",
        nextPath
      ),
    /unregistered runtime grant provisioner/u
  );
});

test('the runner refuses unknown runtime-grants pins, calls and replacements', () => {
  const tag = '0117_unregistered_runtime_grants';
  const refusal = { message: 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED' };
  assert.throws(() => assertKnownRuntimeGrantsPins({ [tag]: {} }), refusal);
  for (const statement of [
    'select "public"."interdomestik_apply_runtime_grants"(\'interdomestik_runtime_rls\')',
    'CREATE OR REPLACE FUNCTION public.INTERDOMESTIK_APPLY_RUNTIME_GRANTS(target name) RETURNS void',
  ]) {
    assert.throws(
      () =>
        pendingRuntimeGrantsBoundaries(
          {
            entries: [{ tag, idx: 0, when: 1, hash: '' }],
            migrations: [{ sql: [statement], folderMillis: 1, hash: '' }],
          },
          { beforeCount: 0, expandCount: 1 }
        ),
      refusal
    );
  }
});

test('sensitive relation-wide grants each have a reviewed reason', () => {
  const pinned = [
    'ai_runs',
    'audit_log',
    'case_scoped_access_grants',
    'claim',
    'claim_authorities',
    'claim_case_fields',
    'claim_correspondence',
    'claim_correspondence_documents',
    'claim_correspondence_received_documents',
    'claim_correspondence_received_seals',
    'claim_document_ai_extraction_consents',
    'claim_documents',
    'claim_escalation_agreements',
    'claim_inbound_object_verifications',
    'claim_inbound_pilot_cases',
    'claim_inbound_upload_decisions',
    'claim_information_request_evidence',
    'claim_information_requests',
    'claim_messages',
    'claim_recovery_no_fee_evidence',
    'claim_response_requests',
    'claim_stage_history',
    'claim_tracking_tokens',
    'claim_transition_evidence',
    'commercial_action_idempotency',
    'crm_activities',
    'crm_deal_stage_history',
    'crm_deals',
    'crm_lead_ownership_history',
    'crm_lead_stage_history',
    'crm_leads',
    'crm_routing_assignments_audit',
    'crm_task_history',
    'crm_tasks',
    'document_access_log',
    'document_extractions',
    'documents',
    'domain_event_deliveries',
    'domain_events',
    'email_campaign_logs',
    'engagement_email_sends',
    'free_start_drafts',
    'lead_payment_attempts',
    'legal_acceptances',
    'legal_document_versions',
    'member_activities',
    'member_leads',
    'member_notes',
    'membership_cards',
    'notification_deliveries',
    'notification_preview_restrictions',
    'notifications',
    'nps_survey_responses',
    'nps_survey_tokens',
    'policies',
    'push_subscriptions',
    'referrals',
    'share_packs',
    'subscriptions',
    'support_handoff_first_responses',
    'support_handoffs',
    'user',
    'user_locale_preferences',
    'user_notification_preferences',
    'user_roles',
  ];
  assert.deepEqual(sensitiveRuntimeRelations, pinned);
  for (const relation of pinned) {
    const grants = runtimeGrantRelations.get(relation);
    assert.ok(grants?.SELECT === '*' || grants?.INSERT === '*', relation);
  }
});
