import assert from 'node:assert/strict';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids, inLockOrder, roleCommand } from './k1-role-writer.fixture';
import { issuances, issued } from './office-issuer-late-lock.fixture';
import type { LateLockLogins } from './office-late-lock-logins.fixture';
import { attestOperators, issueScope, office } from './office-registration.fixture';

type Overrides = NonNullable<Parameters<typeof issueScope>[2]>;
const missing = 'Office operator provenance missing';
const recorderRefused = 'Office recorder provenance refused';
const converterRefused = 'Office converter provenance refused';

/** The converter's user lock comes after this one in the issuer's "C" order. */
const holdVerifier = (tx: postgres.TransactionSql) =>
  tx`SELECT id FROM "user" WHERE id = ${office.verifier} FOR UPDATE`;

/** A role change that wins the wait is no later than the issuance time. */
async function proveRoleRace({ admin, observer, issuer, k1 }: LateLockLogins) {
  const { scope } = await inLockOrder(
    observer,
    observer,
    holdVerifier,
    () => issueScope(admin, issuer, { email: 'issue.raced.role@example.invalid' }),
    async () => {
      const change = { target: office.converter, role: 'agent' };
      assert.equal(await roleCommand(k1, change), true);
      assert.equal(await roleCommand(k1, { ...change, operation: 'revoke' }), true);
    }
  );
  const [timing] = await admin`SELECT v.version, v.changed_at <= s.valid_from AS covered,
      g.updated_at = s.valid_from AS registered,
      (SELECT count(*)::int FROM membership_import_assignments a
        WHERE a.source_key = s.source_key AND a.valid_from = s.valid_from) AS assigned
    FROM office_registration_scopes s
    JOIN office_registrations g ON g.scope_id = s.id
    JOIN office_operator_role_versions v ON (v.tenant_id, v.user_id) = (s.tenant_id, s.converter_id)
    WHERE s.id = ${scope}::uuid`;
  assert.deepEqual({ ...timing }, { version: 2, covered: true, registered: true, assigned: 2 });
}

/** An entity deactivated while issuance waits on its row is refused whole. */
async function proveEntityRace({ admin, observer, issuer }: LateLockLogins) {
  const before = await issuances(admin);
  let holding: postgres.TransactionSql | undefined;
  try {
    await assert.rejects(
      inLockOrder(
        observer,
        observer,
        tx => {
          holding = tx;
          return tx`SELECT id FROM legal_entities WHERE id = ${office.entity} AND is_active FOR UPDATE`;
        },
        () => issueScope(admin, issuer, { email: 'issue.raced.entity@example.invalid' }),
        async () => {
          assert.ok(holding);
          await holding`UPDATE legal_entities SET is_active = false WHERE id = ${office.entity}`;
        }
      ),
      { code: 'PO103', message: 'Office tenant or entity refused' }
    );
    assert.deepEqual(await issuances(admin), before);
  } finally {
    await admin`UPDATE legal_entities SET is_active = true WHERE id = ${office.entity}`;
  }
}

/**
 * The entity is already share-locked while issuance still waits on a named user. A foreign key's key
 * share would admit this probe, and with it a deactivation.
 */
async function proveEntityHeld({ admin, observer, issuer }: LateLockLogins) {
  const before = await issuances(admin);
  await inLockOrder(
    observer,
    observer,
    holdVerifier,
    () => issueScope(admin, issuer, { email: 'issue.held.entity@example.invalid' }),
    () =>
      assert.rejects(
        admin`SELECT id FROM legal_entities WHERE id = ${office.entity} FOR NO KEY UPDATE NOWAIT`,
        { code: '55P03' }
      )
  );
  assert.deepEqual(await issuances(admin), issued(before, 1));
}

export async function proveIssuanceRaces(t: TestContext, logins: LateLockLogins) {
  await t.test('a K1 change that wins the wait precedes the issuance time', () =>
    proveRoleRace(logins)
  );
  await t.test('an entity deactivated during the wait is refused', () => proveEntityRace(logins));
  await t.test('the entity stays locked while issuance waits on a user', () =>
    proveEntityHeld(logins)
  );
}

/** Every operator but the distinct case verifier, whose missing provenance is proved first. */
export const withoutVerifier = [
  office.recorder,
  office.reviewer,
  office.decider,
  office.converter,
] as const;

/** Refused operator sets write nothing and reserve no mailbox: the corrected set uses the same. */
export async function proveIssuerProvenance(t: TestContext, { admin, issuer, k1 }: LateLockLogins) {
  const refused = async (
    name: string,
    message: string,
    overrides: Overrides,
    correct: () => Promise<unknown> = () => Promise.resolve()
  ) => {
    await t.test(name, async () => {
      const email = `issue.${name.replaceAll(' ', '.')}@example.invalid`;
      const before = await issuances(admin);
      try {
        await assert.rejects(issueScope(admin, issuer, { ...overrides, email }), {
          code: 'PO103',
          message,
        });
        assert.deepEqual(await issuances(admin), before);
      } finally {
        await correct();
      }
      await issueScope(admin, issuer, { email });
      assert.deepEqual(await issuances(admin), issued(before, 1));
    });
  };
  await refused('verifier without provenance', missing, {}, () =>
    attestOperators(issuer, [office.verifier])
  );
  await refused('converter without provenance', missing, { converter: office.colleague });

  // Real K1 staff grants: the clerk's from the decider, the member's from the other administrator.
  assert.equal(await roleCommand(k1, { target: ids.clerk, role: 'staff' }), true);
  const second = { actor: ids.admin2, session: ids.adminSession2 };
  assert.equal(await roleCommand(k1, { ...second, target: ids.member, role: 'staff' }), true);
  await refused('recorder granted by the verifier', recorderRefused, { recorder: ids.member });
  await refused('converter granted by the decider', converterRefused, { converter: ids.clerk });
  await refused('converter granted by the verifier', converterRefused, { converter: ids.member });
  await refused('converter granted by the reviewer', converterRefused, {
    converter: ids.member,
    reviewer: ids.admin2,
    verifier: ids.admin,
  });

  // A clock that stepped back leaves a role version later than the issuance time.
  await runSequentially(['converter', 'verifier'] as const, async capacity => {
    const moveVersion = (by: string) => admin`UPDATE office_operator_role_versions
      SET changed_at = clock_timestamp() + ${by}::interval WHERE user_id = ${office[capacity]}`;
    await moveVersion('1 hour');
    await refused(
      `${capacity} version after the issuance clock`,
      'Office operator provenance postdates issuance',
      {},
      () => moveVersion('-1 second')
    );
  });
}
