// WP-13c slice 1 on a real database: which tables, columns and error fields the roles can see.
import assert from 'node:assert/strict';
import test from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { register } from './privacy-register.fixture';
import {
  changed,
  openAndReview,
  openText,
  requestOf,
  review,
  withPrivacyBench,
  type Bench,
} from './privacy-request.fixture';
import { privacyCall } from './privacy-request-call.fixture';

const closed = [
  'claim_correspondence_dispatch_files',
  'claim_correspondence_dispatch_proofs',
  'claim_correspondence_observations',
  'claim_document_upload_times',
  'claim_inbound_object_verifications',
  'claim_inbound_upload_decisions',
  // The sign-in block, by the name that the register gives it.
  ...Object.keys(register).filter(name => name.startsWith('member_sign_in')),
  'pilot_role_binding',
  'pilot_role_delegations',
  'pilot_role_receipts',
  'pilot_role_roster_approvals',
  'user_roles',
];

async function leavesClosedTablesClosed(bench: Bench) {
  const { lines } = await openAndReview(bench);
  const named = lines.filter(({ item }) => item === 'not_read');
  assert.deepEqual(
    named
      .filter(({ name }) => closed.includes(name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ name, n }) => [name, n]),
    [...closed].sort((a, b) => a.localeCompare(b)).map(name => [name, null])
  );
  const refs = await bench.admin<{ name: string }[]>`
    select distinct m.table_name as name from public.privacy_map m
    join pg_constraint k on k.conrelid = to_regclass(format('public.%I', m.table_name))
    where not m.readable and m.holds <> 'command' and k.contype = 'f'
      and k.confrelid = 'public."user"'::regclass order by 1`;
  assert.deepEqual(
    // PostgreSQL sorts names under the database collation. Compare both lists in the same order.
    named.map(({ name }) => name).sort((a, b) => a.localeCompare(b)),
    [...new Set([...closed, ...refs.map(row => row.name)])].sort((a, b) => a.localeCompare(b))
  );
  assert.ok(named.every(({ n, facts }) => n === null && facts === null));
  const reach = await bench.admin<{ relname: string }[]>`
    select c.relname from pg_class c cross join pg_roles r
    where left(r.rolname::text, 22) = 'interdomestik_privacy_' and c.relname in ${bench.admin(closed)}
      and c.relnamespace = 'public'::regnamespace
      and has_any_column_privilege(r.oid, c.oid, 'SELECT,INSERT,UPDATE,REFERENCES')`;
  assert.deepEqual([...reach], []);
}

async function errorsDoNotReturnStoredValues(bench: Bench) {
  const { admin, operator, approver } = bench;
  const { number } = await openAndReview(bench);
  const marker = 'synthetic-private-marker';
  const check = (work: Promise<unknown>) =>
    assert.rejects(work, (error: postgres.PostgresError) => {
      assert.equal(error.code, 'P1399');
      assert.equal(error.message.trim(), 'FAILED 22000');
      assert.equal(error.detail, undefined);
      assert.equal(error.hint, undefined);
      assert.equal(error.schema_name, undefined);
      assert.equal(error.table_name, undefined);
      assert.equal(error.column_name, undefined);
      assert.equal(error.type_name, undefined);
      assert.equal(error.constraint_name, undefined);
      assert.equal(error.internal_query, undefined);
      assert.ok(!error.where?.includes(marker));
      return true;
    });
  await changed(
    admin,
    `create function test_privacy_entry_error() returns trigger language plpgsql as $$
        begin
          raise exception using errcode = '22000', message = '${marker}', detail = '${marker}',
            hint = '${marker}', schema = '${marker}', table = '${marker}', column = '${marker}',
            datatype = '${marker}', constraint = '${marker}';
        end;
        $$;
      create trigger test_privacy_entry_error before insert or update on privacy_requests
        for each row execute function test_privacy_entry_error()`,
    'drop trigger test_privacy_entry_error on privacy_requests; drop function test_privacy_entry_error()',
    async () => {
      await check(operator.unsafe(openText(requestOf())));
      await check(review(operator, number));
      await check(
        privacyCall(approver, 'record', { request: number, generation: '1', found: '1' })
      );
    }
  );
}

async function grantsCoverOnlyReadingDependencies(bench: Bench) {
  const { admin } = bench;
  const owner = 'interdomestik_privacy_owner';
  const lookup = 'interdomestik_privacy_lookup';
  const removed: [string, string, string[]][] = [
    [owner, 'leads', ['id', 'tenant_id']],
    [owner, 'webhook_events', ['id', 'tenant_id']],
    [owner, 'case_scoped_access_grants', ['access_tenant_id']],
    [owner, 'claim_documents', ['access_tenant_id']],
    [owner, 'claim_escalation_agreements', ['access_tenant_id']],
    [owner, 'claim_recovery_no_fee_evidence', ['access_tenant_id']],
    [owner, 'claim_transition_evidence', ['access_tenant_id']],
    [owner, 'domain_events', ['access_tenant_id']],
    [owner, 'free_start_drafts', ['access_tenant_id']],
    [owner, 'membership_cash_hand_ins', ['legal_entity_id']],
    [owner, 'membership_payment_reconciliations', ['legal_entity_id']],
    [owner, 'membership_payment_settlements', ['legal_entity_id']],
    [owner, 'sponsor_contract_year_seats', ['legal_entity_id']],
    [owner, 'membership_import_lists', ['source_key', 'sponsor_id']],
    [owner, 'membership_import_rows', ['list_id']],
    [
      owner,
      'membership_office_cash_close_items',
      ['business_date', 'legal_entity_id', 'office_id'],
    ],
    [owner, 'membership_payments', ['office_id']],
    [owner, 'office_agent_contact_requests', ['office_branch_id']],
    [lookup, 'claim', ['id', 'tenant_id', 'access_tenant_id']],
    [lookup, 'claim_authorities', ['claim_id']],
    [lookup, 'claim_correspondence_documents', ['claim_id']],
    [lookup, 'claim_documents', ['access_tenant_id']],
    [owner, 'verification', ['value']],
    [owner, 'ai_runs', ['request_json']],
  ];
  await runSequentially(removed, async ([role, table, columns]) => {
    const reachable = await admin`select name from unnest(${columns}::text[]) as c(name)
      where has_column_privilege(${role}, ${'public.' + table}, name, 'SELECT')`;
    assert.deepEqual([...reachable], [], `${role} ${table}`);
  });
  const retained: [string, string, string[]][] = [
    [owner, 'claim', ['id', 'tenant_id', 'access_tenant_id']],
    [owner, 'lead_payment_attempts', ['id', 'tenant_id', 'lead_id', 'sale_id', 'verified_by']],
    [owner, 'membership_import_lists', ['id', 'tenant_id', 'legal_entity_id']],
    [owner, 'membership_import_rows', ['id', 'tenant_id', 'legal_entity_id']],
    [owner, 'membership_payments', ['id', 'tenant_id', 'legal_entity_id', 'channel']],
    [
      owner,
      'membership_office_cash_closes',
      ['office_id', 'legal_entity_id', 'business_date', 'tenant_id'],
    ],
    [lookup, 'verification', ['value']],
    [lookup, 'ai_runs', ['request_json']],
  ];
  await runSequentially(retained, async ([role, table, columns]) => {
    const deniedColumns = await admin`select name from unnest(${columns}::text[]) as c(name)
      where not has_column_privilege(${role}, ${'public.' + table}, name, 'SELECT')`;
    assert.deepEqual([...deniedColumns], [], `${role} ${table}`);
  });
  await openAndReview(bench);
}

async function mapNamesTheSaleLink({ admin }: Bench) {
  const gaps = () =>
    admin.begin(async tx => {
      await tx`set local role interdomestik_privacy_owner`;
      await tx`set local row_security = on`;
      return tx`select table_name, gap from public.privacy_map_gaps() order by 1, 2`;
    });
  assert.deepEqual([...(await gaps())], []);
  const entry = `where table_name = 'lead_payment_attempts'`;
  await changed(
    admin,
    `update privacy_map set text_columns = array_remove(text_columns, 'sale_id') ${entry}`,
    `update privacy_map set text_columns = array_append(text_columns, 'sale_id') ${entry}`,
    async () => {
      assert.deepEqual(
        [...(await gaps())],
        [{ table_name: 'lead_payment_attempts', gap: 'text column' }]
      );
    }
  );
}

async function reviewReadsTheSaleLink(bench: Bench) {
  const { admin, operator } = bench;
  const { number } = await openAndReview(bench);
  const right = 'select (sale_id) on public.lead_payment_attempts';
  await changed(
    admin,
    `revoke ${right} from interdomestik_privacy_owner`,
    `grant ${right} to interdomestik_privacy_owner`,
    async () => {
      await assert.rejects(review(operator, number), { code: 'P1399', message: /42501/u });
    }
  );
  assert.ok((await review(operator, number)).length > 0);
}

test('privacy roles see only the data they need', async t => {
  await withPrivacyBench(t, 'privacy_visibility', async bench => {
    const steps: [string, (bench: Bench) => Promise<void>][] = [
      ['65: closed tables stay closed and are named', leavesClosedTablesClosed],
      ['C: all entry errors sanitize the returned driver fields', errorsDoNotReturnStoredValues],
      [
        'D and 0131: the lookup role alone reads source values and policy subqueries retain their keys',
        grantsCoverOnlyReadingDependencies,
      ],
      ['0135: the map is complete and misses the sale link without its entry', mapNamesTheSaleLink],
      ['0135: the review needs the right to read the sale of a payment', reviewReadsTheSaleLink],
    ];
    await runSequentially(steps, async ([name, step]) => {
      await t.test(name, () => step(bench));
    });
  });
});
