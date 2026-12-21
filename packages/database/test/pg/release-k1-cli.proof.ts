import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import { withDisposableClient } from '../../src/disposable-client';
import type { MigrationExecutionSql } from '../../src/migration-execution-contracts';
import { inReleaseTransaction } from '../../src/release-journal-ledger';
import { queryK1PolicyAndPrivilegeShape } from '../../src/release-k1-catalog';
import { k1Anchor, k1Routines } from '../../src/release-k1-pins';
import { sha256 } from '../../src/release-migrations';
import { inspectReleaseRuntimeAcl } from '../../src/release-runtime-acl';
import { inspectReleaseRuntime } from '../../src/release-runtime-posture';
import { runSequentially } from '../in-order';
import { ids } from '../k1-role-writer.fixture';
import { withReleaseInspection } from '../release-inspection.test-support';
import { createRuntimeLogin } from './release-foreign-owner-cluster.fixture';
import {
  type candidate,
  codes,
  type Fixture,
  repin,
  runtime,
  to0113,
} from './release-foreign-owner.fixture';
import {
  proveInheritedBinding,
  proveOptIn,
  provePolicyLiteral,
  provePredecessorBinding,
  proveProtectedChildren,
  proveSecondBranch,
  proveTenantPolicy,
  proveWrongPolicyAudience,
} from './release-k1-drift.proof';
import { proveArmedInspection, proveCompatibleRevert } from './release-k1-reentry.proof';
import { assertLedger, assertRefusal } from './release-migration-fixture';
import { RollbackAclProbe } from './release-migration-runtime-grants-boundaries.proof';
import type { ScratchClient } from './scratch-database';
import { proveImportExpand, proveImportReentry } from './wp18-migration.proof';

const mismatch = 'K1_BINDING_MISMATCH';
const divergent = 'K1_EXPAND_SCHEMA_DIVERGENT';
const armed = sha256(JSON.stringify([true, ids.pilot, ids.branch]));
const throughK1 = k1Anchor.idx + 1;

async function runtimePin(sql: MigrationExecutionSql) {
  await sql`SET LOCAL search_path = pg_catalog, pg_temp`;
  const posture = await inspectReleaseRuntime(sql);
  const acl = await inspectReleaseRuntimeAcl(sql);
  return sha256(JSON.stringify({ posture, acl }));
}

// The fixture owner is randomized. Measure its exact ACL pair in a rolled-back transaction.
// The only committed 0126 application is the CLI's, with both release attestations required.
async function measureAcl(t: TestContext, fixture: Fixture, idx = k1Anchor.idx) {
  let pins: { baseline: string; final: string } | undefined;
  await fixture.withOwner(owner =>
    withReleaseInspection(owner, sql =>
      assert.rejects(
        inReleaseTransaction(sql, async tx => {
          const baseline = await runtimePin(tx);
          await tx`SET LOCAL search_path = public, pg_temp`;
          await runSequentially(fixture.journal.migrations[idx].sql, async statement => {
            await tx.unsafe(statement);
          });
          pins = { baseline, final: await runtimePin(tx) };
          const [catalog] = await queryK1PolicyAndPrivilegeShape(tx);
          t.diagnostic(`K1 PG17.12 ${idx} catalog ${JSON.stringify(catalog)}`);
          throw new RollbackAclProbe();
        }),
        RollbackAclProbe
      )
    )
  );
  assert.ok(pins);
  assert.notEqual(pins.baseline, pins.final);
  return pins;
}

async function assertRestricted(url: URL) {
  await withDisposableClient(url.href, { applicationName: 'k1_release_runtime' }, async sql => {
    const [role] = await sql`SELECT current_user AS name, session_user AS login,
      NOT (rolsuper OR rolbypassrls) AS restricted FROM pg_roles WHERE rolname = current_user`;
    assert.deepEqual(role, { name: runtime, login: runtime, restricted: true });
    const tables = [
      'pilot_role_binding',
      'pilot_role_receipts',
      'pilot_role_delegations',
      'pilot_role_roster_approvals',
    ];
    await runSequentially(tables, async table => {
      await assert.rejects(sql`SELECT * FROM public.${sql(table)} LIMIT 1`, { code: '42501' });
      const [access] =
        await sql`SELECT has_any_column_privilege(current_user, ${'public.' + table}, 'SELECT') AS allowed`;
      assert.equal(access.allowed, false);
    });
    await runSequentially(k1Routines, async ({ signature }) => {
      const [access] =
        await sql`SELECT has_function_privilege(current_user, ${signature}, 'EXECUTE') AS allowed`;
      assert.equal(access.allowed, false, signature);
    });
    const denied = { code: '42501', message: /permission denied for function k1_/u };
    await assert.rejects(
      sql`SELECT public.k1_pilot_role_mutation(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`,
      denied
    );
    await assert.rejects(
      sql`SELECT public.k1_pilot_role_receipt(NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL,NULL)`,
      denied
    );
    await assert.rejects(
      sql`SELECT public.k1_provision_roster_member(NULL,NULL,NULL,NULL,NULL,NULL)`,
      denied
    );
  });
}

async function proveDrift(fixture: Fixture) {
  const routine = 'public.k1_pilot_role_mutation(text,text,text,uuid,text,text,text,text,uuid)';
  const changes = [
    [
      `ALTER FUNCTION ${routine} SET lock_timeout TO '0'`,
      `ALTER FUNCTION ${routine} SET lock_timeout TO '2s'`,
      codes.definition,
    ],
    [
      `GRANT EXECUTE ON FUNCTION ${routine} TO PUBLIC`,
      `REVOKE EXECUTE ON FUNCTION ${routine} FROM PUBLIC`,
      codes.owner,
    ],
    [
      'ALTER TABLE public.user_roles DISABLE TRIGGER k1_grants_legacy_close',
      'ALTER TABLE public.user_roles ENABLE ALWAYS TRIGGER k1_grants_legacy_close',
      divergent,
    ],
    [
      'ALTER POLICY k1_binding_release_read ON public.pilot_role_binding USING (false)',
      'ALTER POLICY k1_binding_release_read ON public.pilot_role_binding USING (true)',
      divergent,
    ],
    [
      'CREATE POLICY hide_binding ON public.pilot_role_binding AS RESTRICTIVE FOR SELECT USING (false)',
      'DROP POLICY hide_binding ON public.pilot_role_binding',
      divergent,
    ],
    [
      `GRANT SELECT (tenant_id) ON public.pilot_role_binding TO ${runtime}`,
      `REVOKE SELECT (tenant_id) ON public.pilot_role_binding FROM ${runtime}`,
      divergent,
    ],
    [
      'REVOKE INSERT ON public.pilot_role_receipts FROM interdomestik_k1_role_owner',
      'GRANT INSERT ON public.pilot_role_receipts TO interdomestik_k1_role_owner',
      divergent,
    ],
  ];
  await runSequentially(changes, async ([change, restore, refusal]) => {
    await fixture.withOwner(owner => owner.unsafe(change));
    assertRefusal(await fixture.run('expand'), refusal);
    await fixture.withOwner(owner => owner.unsafe(restore));
    assert.equal((await fixture.expand()).finalCount, fixture.journal.entries.length);
  });
}

async function seedBranch(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    await owner`INSERT INTO public.tenants (id, name, legal_name, country_code)
      VALUES (${ids.pilot}, 'K1 Pilot', 'K1 Pilot', 'MK')`;
    await owner`INSERT INTO public.branches (id, tenant_id, name, slug)
      VALUES (${ids.branch}, ${ids.pilot}, 'Pilot', 'k1-pilot')`;
  });
}

async function arm(fixture: Fixture) {
  await fixture.withOwner(async owner => {
    await owner`INSERT INTO public.pilot_role_binding VALUES (true, ${ids.pilot}, ${ids.branch})`;
    await owner`INSERT INTO public.pilot_role_receipts (tenant_id, actor_id, operation_key, request_digest)
      VALUES (${ids.pilot}, ${ids.admin}, gen_random_uuid(), ${sha256('retained')})`;
  });
}

export async function proveK1Release(
  t: TestContext,
  client: ScratchClient,
  fixture: Fixture,
  journal: ReturnType<typeof candidate>,
  environment: 'stock' | 'supabaseShaped'
) {
  const original = await to0113(client, fixture);
  journal.writeJournal(journal.entries.slice(0, k1Anchor.idx));
  repin(fixture, journal.dir);
  assert.equal((await fixture.expand()).finalCount, k1Anchor.idx);
  await assertLedger(client, fixture.journal, k1Anchor.idx);
  await t.test('0125 refuses an existing populated binding without a pin', () =>
    provePredecessorBinding(fixture)
  );
  await client.end({ timeout: 5 });

  journal.writeJournal(journal.entries.slice(0, throughK1));
  const runtimeUrl = await fixture.withOwner(async owner => {
    const url = await createRuntimeLogin(owner);
    await owner`SELECT public.interdomestik_apply_runtime_grants(${runtime}::name)`;
    return url;
  });
  const runtimeGrantsAclSha256 = { [k1Anchor.tag]: await measureAcl(t, fixture) };
  const configure = (k1BindingSha256?: string) => {
    repin(fixture, journal.dir);
    writeFileSync(
      fixture.files('config.json'),
      JSON.stringify({
        ...JSON.parse(readFileSync(fixture.files('config.json'), 'utf8')),
        runtimeGrantsAclSha256,
        k1BindingSha256,
      })
    );
  };
  configure(armed);
  assertRefusal(await fixture.run('expand'), mismatch);
  await fixture.withOwner(owner => assertLedger(owner, fixture.journal, k1Anchor.idx));
  configure();
  assert.equal((await fixture.expand()).finalCount, throughK1);
  assert.equal((await fixture.expand()).finalCount, throughK1);
  await proveImportExpand(t, fixture, journal, {
    supabaseShaped: environment === 'supabaseShaped',
    measureAcl: idx => measureAcl(t, fixture, idx),
    runtimeGrantsAclSha256,
    configure,
  });
  assert.equal((await fixture.expand()).finalCount, fixture.journal.entries.length);
  configure(armed);
  assertRefusal(await fixture.run('expand'), mismatch);
  await seedBranch(fixture);
  await t.test('0126 refuses a pinned row inherited from a child of the empty binding', () =>
    proveInheritedBinding(fixture)
  );
  await arm(fixture);
  await assertRestricted(runtimeUrl);

  const wrongPins = [
    undefined,
    sha256(JSON.stringify([true, ids.other, ids.branch])),
    sha256(JSON.stringify([true, ids.pilot, ids.foreignBranch])),
    sha256(JSON.stringify([false, ids.pilot, ids.branch])),
  ];
  await runSequentially(wrongPins, async pin => {
    configure(pin);
    assertRefusal(await fixture.run('expand'), mismatch);
  });

  configure(armed);
  await t.test(
    `${environment} accepts the unmodified armed catalog at count ${fixture.journal.entries.length}`,
    async () => {
      assert.equal((await fixture.expand()).finalCount, fixture.journal.entries.length);
    }
  );
  await t.test(
    `${environment} refuses 'staff' to 'public.staff' in membership_import_lists_select`,
    () => provePolicyLiteral(fixture)
  );
  await t.test('armed re-entry refuses a restrictive non-K1 tenant policy', () =>
    proveTenantPolicy(fixture)
  );
  await proveImportReentry(t, fixture, armed, environment === 'supabaseShaped');
  if (environment === 'supabaseShaped') {
    await t.test('Supabase-shaped 0036 policies cannot switch to the stock PUBLIC audience', () =>
      proveWrongPolicyAudience(fixture)
    );
    return;
  }
  await t.test('armed re-entry refuses empty children on all other protected tables', () =>
    proveProtectedChildren(fixture)
  );
  await proveDrift(fixture);
  await fixture.withOwner(
    owner => owner`UPDATE public.tenants SET is_active = false WHERE id = ${ids.pilot}`
  );
  assertRefusal(await fixture.run('expand'), mismatch);
  await fixture.withOwner(
    owner => owner`UPDATE public.tenants SET is_active = true WHERE id = ${ids.pilot}`
  );

  await t.test('armed re-entry refuses a second active branch', () => proveSecondBranch(fixture));
  await t.test('armed re-entry refuses multi-branch opt-in', () => proveOptIn(fixture));
  await t.test('contract and recover inspect the armed binding before rejecting a stale plan', () =>
    proveArmedInspection(fixture, original.RELEASE_PHASE_MANIFEST, armed, configure)
  );
  await t.test('armed revert verifies two independently pinned candidate trees', () =>
    proveCompatibleRevert(t, fixture, armed)
  );
  await assertRestricted(runtimeUrl);
}
