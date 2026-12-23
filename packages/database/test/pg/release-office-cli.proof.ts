import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import type { TestContext } from 'node:test';
import type { MigrationExecutionSql } from '../../src/migration-execution-contracts';
import { inReleaseTransaction } from '../../src/release-journal-ledger';
import { queryK1PolicyAndPrivilegeShape } from '../../src/release-k1-catalog';
import { k1Anchor, wp18Anchor } from '../../src/release-k1-pins';
import { sha256 } from '../../src/release-migrations';
import { officeOwnerAnchor, officeOwnerRoutines } from '../../src/release-office-owner-pins';
import { inspectReleaseRuntimeAcl } from '../../src/release-runtime-acl';
import { inspectReleaseRuntime } from '../../src/release-runtime-posture';
import { runSequentially } from '../in-order';
import { withReleaseInspection } from '../release-inspection.test-support';
import { createRuntimeLogin } from './release-foreign-owner-cluster.fixture';
import {
  repin,
  runtime,
  type candidate,
  type Fixture,
  to0113,
} from './release-foreign-owner.fixture';
import { RollbackAclProbe } from './release-migration-runtime-grants-boundaries.proof';
import type { ScratchClient } from './scratch-database';

const fenceIdx = officeOwnerAnchor.idx - 1;

async function runtimePin(sql: MigrationExecutionSql) {
  await sql`SET LOCAL search_path = pg_catalog, pg_temp`;
  return sha256(
    JSON.stringify({
      posture: await inspectReleaseRuntime(sql),
      acl: await inspectReleaseRuntimeAcl(sql),
    })
  );
}

// Measure a runtime-grants boundary's ACL pair in a rolled-back transaction (as the K1 proof does).
async function measureAcl(fixture: Fixture, idx: number) {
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
          throw new RollbackAclProbe();
        }),
        RollbackAclProbe
      )
    )
  );
  assert.ok(pins);
  return pins;
}

// The release fixture's owner is the superuser that installs btree_gist. Inside a rolled-back
// transaction, hand every object it owns to a NOSUPERUSER CREATEROLE BYPASSRLS NOINHERIT principal
// (the runbook's migration login) and act as it, so 0129 runs without any superuser path. Like
// the runtime-grants fixture, the principal holds only ADMIN on the pre-existing K1 command owner.
async function becomeRestrictedOwner(tx: MigrationExecutionSql, k1Admin: boolean) {
  const principal = `office_restricted_${randomBytes(6).toString('hex')}`;
  const superuser = async () =>
    (await tx`SELECT rolsuper AS superuser FROM pg_roles WHERE rolname = current_user`)[0]
      ?.superuser;
  assert.equal(await superuser(), true, 'the fixture owner starts as the superuser');
  await tx.unsafe(`CREATE ROLE ${principal} NOLOGIN NOSUPERUSER CREATEROLE BYPASSRLS NOINHERIT`);
  if (k1Admin) {
    await tx.unsafe(`GRANT interdomestik_k1_role_owner TO ${principal}
      WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`);
  }
  await tx.unsafe(`REASSIGN OWNED BY CURRENT_USER TO ${principal}`);
  await tx.unsafe(`SET LOCAL ROLE ${principal}`);
  assert.equal(await superuser(), false, 'the release owner must not be a superuser');
}

const apply0129 = async (fixture: Fixture, tx: MigrationExecutionSql) => {
  await tx`SET LOCAL search_path = public, pg_temp`;
  await runSequentially(fixture.journal.migrations[officeOwnerAnchor.idx].sql, async statement => {
    await tx.unsafe(statement);
  });
};

/**
 * Round-2 blockers 2 and 5 under a restricted (non-superuser) release owner: apply 0129 in a
 * rolled-back transaction, then check that the migration principal keeps EXECUTE on the journal
 * helper and that removing a Billing grant on a K1 relation changes the measured K1 privilege
 * shape. Negative control: without ADMIN on the existing K1 owner the same 0129 refuses (42501).
 */
async function proveRestrictedOffice(fixture: Fixture) {
  await fixture.withOwner(owner =>
    withReleaseInspection(owner, async sql => {
      await assert.rejects(
        inReleaseTransaction(sql, async tx => {
          await becomeRestrictedOwner(tx, false);
          await apply0129(fixture, tx);
        }),
        { code: '42501', message: /permission denied to grant role "interdomestik_k1_role_owner"/u }
      );
      await assert.rejects(
        inReleaseTransaction(sql, async tx => {
          await becomeRestrictedOwner(tx, true);
          await apply0129(fixture, tx);
          const [helper] = await tx`SELECT has_function_privilege(current_user,
            'public.office_journal_list_is_office(text,text,text)', 'EXECUTE') AS allowed,
            (SELECT count(*)::int FROM pg_proc p WHERE p.proowner =
              'interdomestik_office_billing_owner'::regrole) AS owned`;
          assert.deepEqual({ ...helper }, { allowed: true, owned: officeOwnerRoutines.length });
          const [shape] = await queryK1PolicyAndPrivilegeShape(tx);
          await tx`REVOKE INSERT (decision_digest) ON public.pilot_role_roster_approvals
            FROM interdomestik_office_billing_owner`;
          const [revoked] = await queryK1PolicyAndPrivilegeShape(tx);
          assert.notEqual(revoked?.privileges, shape?.privileges);
          throw new RollbackAclProbe();
        }),
        RollbackAclProbe
      );
    })
  );
}

// The release CLI requires a closed target: no other client backend on the database. Negative
// control first: with the scratch client still open the CLI's posture inspection refuses.
async function closeTarget(client: ScratchClient, fixture: Fixture) {
  const inspect = () =>
    fixture.withOwner(owner => withReleaseInspection(owner, inspectReleaseRuntime));
  await assert.rejects(inspect(), /Release runtime posture rejected/u);
  await client.end({ timeout: 5 });
  assert.equal((await inspect()).targetIdle, true);
}

/**
 * The release CLI from 0113 through 0126, 0128 and 0129. The last expansion accepts the PG17.12
 * pins measured on Z620 (BEN #188): Billing's 15 routines, the 0129 K1 routines, roster body and
 * shape.
 */
export async function proveOfficeRelease(
  t: TestContext,
  client: ScratchClient,
  fixture: Fixture,
  journal: ReturnType<typeof candidate>
) {
  await to0113(client, fixture);
  const config = () => JSON.parse(readFileSync(fixture.files('config.json'), 'utf8'));
  const expandThrough = async (count: number, runtimeGrantsAclSha256: object) => {
    journal.writeJournal(journal.entries.slice(0, count));
    repin(fixture, journal.dir);
    writeFileSync(
      fixture.files('config.json'),
      JSON.stringify({ ...config(), runtimeGrantsAclSha256 })
    );
    return (await fixture.expand()).finalCount;
  };
  assert.equal(await expandThrough(k1Anchor.idx, {}), k1Anchor.idx);
  // As in the K1 proof: the runtime login exists and is provisioned before the ACL boundaries.
  await fixture.withOwner(async owner => {
    await createRuntimeLogin(owner);
    await owner`SELECT public.interdomestik_apply_runtime_grants(${runtime}::name)`;
  });
  await closeTarget(client, fixture);
  const k1Acl = { [k1Anchor.tag]: await measureAcl(fixture, k1Anchor.idx) };
  assert.equal(await expandThrough(k1Anchor.idx + 1, k1Acl), k1Anchor.idx + 1);
  const wp18Acl = { ...k1Acl, [wp18Anchor.tag]: await measureAcl(fixture, wp18Anchor.idx) };
  assert.equal(await expandThrough(wp18Anchor.idx + 1, wp18Acl), wp18Anchor.idx + 1);
  const fenceTag = journal.entries[fenceIdx].tag;
  const acl = { ...wp18Acl, [fenceTag]: await measureAcl(fixture, fenceIdx) };
  assert.equal(await expandThrough(fenceIdx + 1, acl), fenceIdx + 1);
  await t.test('0129 keeps the restricted owner able to run the journal helper', () =>
    proveRestrictedOffice(fixture)
  );
  await t.test('the release CLI expands 0129 with the measured Z620 pins', async () => {
    const { idx, tag } = officeOwnerAnchor;
    const officeAcl = { ...acl, [tag]: await measureAcl(fixture, idx) };
    assert.equal(await expandThrough(idx + 1, officeAcl), idx + 1);
    // The enclosing release fixture drops its scratch database before removing these roles.
    await fixture.withOwner(async owner => {
      const rows = await owner`SELECT polname FROM pg_policy
        WHERE polrelid='public.membership_prior_paid_list_revisions'::regclass
        AND polname IN ('wp18_revision_read','wp18_revision_approve')
        AND ${runtime}::regrole = ANY(polroles) AND current_user::regrole = ANY(polroles)
        AND cardinality(polroles) = 2`;
      assert.equal(rows.length, 2);
    });
  });
}
