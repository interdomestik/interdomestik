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

test('every replacement is registered and later migrations grant through that body', () => {
  const registered = [];
  for (const { idx, tag } of journal.entries) {
    if (idx < 116) continue;
    if (checkRuntimeGrantInventory(migration(tag), tag)) registered.push(tag);
  }
  assert.deepEqual(registered, [...runtimeGrantsMigrationTags]);
});

const registeredRuntimeGrantsTag = '0116_wp15_runtime_grants';

test('the grant inventory rejects the runtime role in every grantee position', () => {
  const granteeLists = [
    'interdomestik_runtime_rls, reader, writer',
    'reader, INTERDOMESTIK_RUNTIME_RLS, writer',
    'reader, writer, interdomestik_runtime_rls',
    '"interdomestik_runtime_rls", reader, writer',
    '"reader, writer", /* next role */ "interdomestik_runtime_rls", analyst',
    'reader, writer, "interdomestik_runtime_rls"',
  ];
  for (const grantees of granteeLists) {
    assert.throws(
      () => checkRuntimeGrantInventory(`GRANT SELECT ON public.referrals TO ${grantees};`, '0117'),
      { message: '0117: direct grant to interdomestik_runtime_rls' },
      grantees
    );
  }
});

test('the grant inventory rejects fixed EXECUTE grants and ignores diagnostic text', () => {
  const grantees = [
    'interdomestik_runtime_rls, reader',
    `"O'Reilly, analyst", "interdomestik_runtime_rls", writer`,
    'reader, writer, interdomestik_runtime_rls',
  ];
  for (const roles of grantees) {
    const command = `GRANT SELECT ON public.referrals TO ${roles}`;
    const sql = `DO $$ BEGIN EXECUTE '${command.replaceAll("'", "''")}'; END; $$;`;
    assert.throws(() => checkRuntimeGrantInventory(sql, '0117'), {
      message: '0117: direct grant to interdomestik_runtime_rls',
    });
  }

  const diagnostic = `DO $$ BEGIN
    RAISE NOTICE 'EXECUTE ''GRANT SELECT ON public.referrals TO interdomestik_runtime_rls''';
    -- EXECUTE 'GRANT SELECT ON public.referrals TO interdomestik_runtime_rls';
    /* EXECUTE 'GRANT SELECT ON public.referrals TO interdomestik_runtime_rls'; */
    EXECUTE 'SELECT ''GRANT SELECT ON public.referrals TO interdomestik_runtime_rls''';
    EXECUTE 'GRANT SELECT ON public.referrals TO reader, "INTERDOMESTIK_RUNTIME_RLS", writer';
  END; $$;`;
  assert.equal(checkRuntimeGrantInventory(diagnostic, '0117'), false);
});

test('the grant inventory rejects a stray grant alongside a registered replacement', () => {
  const sql = `${migration(registeredRuntimeGrantsTag)}\nGRANT SELECT ON public.referrals TO reader, "interdomestik_runtime_rls";`;
  assert.throws(() => checkRuntimeGrantInventory(sql, registeredRuntimeGrantsTag), {
    message: `${registeredRuntimeGrantsTag}: direct grant to interdomestik_runtime_rls`,
  });
});

test('the grant inventory accepts unrelated grantees and a registered reapplication', () => {
  const unrelated =
    'GRANT SELECT ON public.referrals TO reader, "INTERDOMESTIK_RUNTIME_RLS", writer;';
  assert.equal(checkRuntimeGrantInventory(unrelated, '0117'), false);
  const valid = `${migration(registeredRuntimeGrantsTag)}\n${unrelated}`;
  assert.equal(checkRuntimeGrantInventory(valid, registeredRuntimeGrantsTag), true);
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
