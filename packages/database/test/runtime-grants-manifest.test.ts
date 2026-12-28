import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { assertTransactionalMigration } from '../src/release-migration-sql';
import { pendingRuntimeGrantsBoundaries } from '../src/release-runtime-grants-expand';
import { assertKnownRuntimeGrantsPins } from '../src/release-runtime-grants-migrations';
import { registerRuntimeGrantInventoryProofs } from './runtime-grants-inventory.fixture';
import {
  compareCodeUnits,
  fenceRoutines,
  lockGuardRoutines,
  recipientProofRelations,
  recipientProofRoutineAccess,
  runtimeGrantRelations,
  runtimeGrantRelationsAt0116,
  runtimeGrantRoutines,
  sensitiveRuntimeRelations,
  vehicleGuardRoutines,
} from './runtime-grants.manifest';
import { sortColumnAcls } from './runtime-grants-privacy-acl.fixture';

const folder = new URL('../drizzle/', import.meta.url);
const journal: { entries: { tag: string; idx: number }[] } = JSON.parse(
  readFileSync(new URL('meta/_journal.json', folder), 'utf8')
);
const migrationBytes = (tag: string) => readFileSync(new URL(`${tag}.sql`, folder));
const migration = (tag: string) => migrationBytes(tag).toString('utf8');

function createdRelations(sql: string) {
  const creation =
    /^CREATE (?:OR REPLACE )?(?:TABLE|VIEW|SEQUENCE) (?:IF NOT EXISTS )?(?:(?:"public"|public)\.)?"?(\w+)"?/iu;
  return sql.split(/\r\n|[\r\n\u2028\u2029]/u).flatMap(line => {
    const match = creation.exec(line.trimStart());
    return match ? [match[1]] : [];
  });
}

function provisionerGrants(list: string) {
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
  return granted;
}

test('the integrated SQL and inventory describe the same complete runtime grants', () => {
  const sql = migration('0116_wp15_runtime_grants');
  for (const statement of sql.split('--> statement-breakpoint'))
    assertTransactionalMigration(statement);
  const list = sql.split('-- BEGIN RUNTIME GRANT LIST')[1].split('-- END RUNTIME GRANT LIST')[0];
  const granted = provisionerGrants(list);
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
    new Map([...runtimeGrantRelationsAt0116].filter(([, grants]) => Object.keys(grants).length > 0))
  );
  const created = new Set(
    journal.entries.slice(0, 116).flatMap(entry => createdRelations(migration(entry.tag)))
  );
  assert.deepEqual(created, new Set(runtimeGrantRelations.keys()));
});

test('0132 documents the exact recipient proof tables and runtime grants', () => {
  const sql = migration('0132_wp12_recipient_proof');
  const tables = sql.match(/new_grants constant text := \$a\$([\s\S]+?)\$a\$/u);
  const routines = sql.match(/new_routines constant text := \$a\$([\s\S]+?)\$a\$/u);
  assert.ok(tables && routines);
  assert.deepEqual(new Set(createdRelations(sql)), new Set(recipientProofRelations.keys()));
  assert.deepEqual(
    provisionerGrants(tables[1]),
    new Map([...recipientProofRelations].filter(([, grants]) => Object.keys(grants).length > 0))
  );
  assert.deepEqual(
    [...routines[1].matchAll(/'(public\.[^']+)'/gu)]
      .map(([, signature]) => signature)
      .sort(compareCodeUnits),
    [...recipientProofRoutineAccess]
      .filter(([, execute]) => execute === 'Yes')
      .map(([signature]) => signature)
      .sort(compareCodeUnits)
  );
});

test('P0001 changes only the database-local key predicate in the provisioner', () => {
  const functionBody = (sql: string) =>
    sql.match(
      /CREATE OR REPLACE FUNCTION public\.interdomestik_apply_runtime_grants\(target name\)[\s\S]*?\$runtime_grants\$;/u
    )?.[0];
  const previous = functionBody(migration('0116_wp15_runtime_grants'));
  const p0001 = migration('0117_p0001_platform_jwt_exp');
  const replacement = functionBody(p0001);
  assert.ok(previous && replacement);
  assertTransactionalMigration(p0001);
  const exception = `
      AND NOT (s.setdatabase = database_row.oid
        AND split_part(entry.setting, '=', 1) COLLATE pg_catalog."C" = 'app.settings.jwt_exp')`;
  assert.ok(replacement.includes(exception));
  assert.equal(replacement.replace(exception, ''), previous);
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
      ...fenceRoutines,
      ...lockGuardRoutines,
      ...vehicleGuardRoutines,
      ...recipientProofRoutineAccess.keys(),
      'public.interdomestik_apply_runtime_grants(name)',
    ].sort(compareCodeUnits)
  );
});

registerRuntimeGrantInventoryProofs(journal.entries, migrationBytes);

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

test('column ACL comparison ignores entry order and detects grant changes', () => {
  const report = (acl: string) => sortColumnAcls({ columns: [{ name: 'id', acl, effective: [] }] });
  const owner = 'privacy_owner=r/migration_owner';
  const runtime = 'runtime=w/migration_owner';
  const lookup = String.raw`"\"privacy,lookup\"=r/migration_owner"`;
  const expected = report(`{${owner},${runtime},${lookup}}`);

  assert.deepEqual(report(`{${lookup},${owner},${runtime}}`), expected);
  assert.notDeepEqual(report(`{${owner},runtime=rw/migration_owner,${lookup}}`), expected);
  assert.notDeepEqual(report(`{${owner},${runtime}}`), expected);
  assert.notDeepEqual(report(`{${owner},${runtime},${lookup},extra=r/migration_owner}`), expected);
  assert.notDeepEqual(report(`{${owner},runtime=w/other_owner,${lookup}}`), expected);
});
