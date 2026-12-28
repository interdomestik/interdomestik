import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type postgres from 'postgres';
import {
  checkReleaseOwnerPrefixes,
  observeReleasePublicSchema,
} from '../../src/release-foreign-owner-admissions';
import {
  queryPrivacyRights,
  verifyPrivacyOwnerRights,
} from '../../src/release-privacy-owner-admission';
import {
  deliveryOutcomesAnchor,
  privacyOwner,
  privacyReadRightsAnchor,
  privacyRequestsAnchor,
  recipientProofAnchor,
} from '../../src/release-privacy-owner-pins';
import { inReleaseTransaction, verifiedReleaseLedger } from '../../src/release-journal-ledger';
import { runSequentially } from '../in-order';
import { migrateJournalThrough } from '../journal-prefix.support';
import { seedPrivacyRights } from '../privacy-rights.fixture';
import { quoteIdentifier } from '../rls-test-connection';

export async function provePrivacyReadRelease(admin: postgres.Sql, folder: string) {
  const role = quoteIdentifier(`privacy_release_${randomUUID()}`);
  const migration = readMigrationFiles({ migrationsFolder: folder })[privacyReadRightsAnchor.idx];
  await migrateJournalThrough(admin, folder, privacyRequestsAnchor.tag);

  const rollback = new Error('roll back the release fixture');
  await runSequentially([false, true], async filled => {
    if (filled) await seedPrivacyRights(admin);
    await assert.rejects(
      admin.begin(async tx => {
        await tx.unsafe(`CREATE ROLE ${role} LOGIN NOSUPERUSER NOCREATEROLE NOBYPASSRLS`);
        await tx.unsafe(`GRANT USAGE, CREATE ON SCHEMA public TO ${role}`);
        const products = await tx<{ name: string }[]>`
        SELECT c.relname AS name FROM pg_catalog.pg_class c
        WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p')
          AND c.relname NOT IN ('privacy_requests', 'privacy_request_cases', 'privacy_scope_rows',
            'privacy_map', 'privacy_map_links')`;
        await runSequentially(products, async ({ name }) => {
          await tx.unsafe(`ALTER TABLE public.${quoteIdentifier(name)} OWNER TO ${role}`);
        });

        const applyRights = async (session: postgres.TransactionSql) => {
          await session.unsafe(`SET LOCAL SESSION AUTHORIZATION ${role}`);
          const [ordinary] = await session`
          SELECT NOT rolsuper AND NOT rolbypassrls AND current_user = session_user AS ok
          FROM pg_catalog.pg_roles WHERE rolname = current_user`;
          assert.equal(ordinary.ok, true);
          await assert.rejects(
            session.savepoint(inner => inner`SELECT * FROM public.privacy_map`),
            {
              code: '42501',
            }
          );
          await runSequentially(migration.sql, async statement => {
            await session.unsafe(statement);
          });
          await session`RESET SESSION AUTHORIZATION`;
        };

        if (filled) {
          await assert.rejects(
            tx.savepoint(async session => {
              await session`GRANT SELECT (value) ON public.verification TO interdomestik_privacy_owner`;
              await applyRights(session);
            }),
            { message: 'Privacy product column privileges rejected' }
          );
          await assert.rejects(
            tx.savepoint(async session => {
              await session.unsafe(`GRANT interdomestik_privacy_lookup TO ${role} WITH SET TRUE`);
              await applyRights(session);
            }),
            { message: 'Privacy read role posture rejected' }
          );
        }
        await applyRights(tx);
        throw rollback;
      }),
      rollback
    );
  });
}

const aclRejected = { message: 'PUBLIC_FOREIGN_OWNER_UNADMITTED' };
const roleRejected = { message: 'PUBLIC_FOREIGN_OWNER_ROLE_POSTURE' };
const policy = 'privacy_owner_only ON public.verification';
const drifts = [
  [`GRANT SELECT (value) ON public.verification TO ${privacyOwner}`, aclRejected],
  [`GRANT SELECT ON public.verification TO ${privacyOwner}`, aclRejected],
  [`REVOKE SELECT (id) ON public.verification FROM ${privacyOwner}`, aclRejected],
  [`GRANT SELECT (id) ON public.verification TO ${privacyOwner} WITH GRANT OPTION`, aclRejected],
  [`GRANT UPDATE (id) ON public.verification TO ${privacyOwner}`, aclRejected],
  [`DROP POLICY ${policy}`, aclRejected],
  [
    `DROP POLICY ${policy}; CREATE POLICY ${policy} AS PERMISSIVE FOR SELECT TO ${privacyOwner} USING (true)`,
    aclRejected,
  ],
  [
    `CREATE ROLE privacy_release_member NOLOGIN; GRANT ${privacyOwner} TO privacy_release_member WITH SET TRUE`,
    roleRejected,
  ],
  [`ALTER ROLE ${privacyOwner} LOGIN`, roleRejected],
] as const;

export async function provePrivacyRightsReentry(
  admin: postgres.Sql,
  folder: string,
  major: 16 | 17,
  shape: string,
  filled: boolean
) {
  await admin`ALTER SCHEMA public OWNER TO CURRENT_USER`;
  const migrations = readMigrationFiles({ migrationsFolder: folder });
  const admit = async (ledgerCount: number, drift?: string) => {
    const reserved = await admin.reserve();
    try {
      return await inReleaseTransaction(reserved, async tx => {
        await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
        if (drift) await tx.unsafe(drift);
        const [{ pid }] = await tx<{ pid: number }[]>`SELECT pg_catalog.pg_backend_pid() AS pid`;
        const identities = await observeReleasePublicSchema(tx, pid);
        const ledger = await verifiedReleaseLedger(tx, migrations);
        assert.equal(ledger.length, ledgerCount);
        checkReleaseOwnerPrefixes(identities, ledger.length);
        await verifyPrivacyOwnerRights(tx, ledger.length);
        if (drift) throw new Error('Release admitted privacy rights drift');
      });
    } finally {
      reserved.release();
    }
  };
  await migrateJournalThrough(admin, folder, privacyRequestsAnchor.tag);
  if (filled) await seedPrivacyRights(admin);

  const measure = async (ledger: number) => {
    const reserved = await admin.reserve();
    try {
      await inReleaseTransaction(reserved, async tx => {
        await tx`SET LOCAL search_path = pg_catalog, pg_temp`;
        const [observed] = await queryPrivacyRights(tx);
        assert.match(observed.rights, /^[0-9a-f]{32}$/u);
        console.log(
          `MEASURED privacy rights ${major} ${shape} ${filled} ${ledger} ${observed.rights}`
        );
      });
    } finally {
      reserved.release();
    }
  };

  await measure(131);
  // Collect both measurements even while an unmeasured 0130 pin refuses admission.
  const only0130 = admit(131).then(
    () => null,
    (error: unknown) => error
  );
  const refusal = await only0130;
  await migrateJournalThrough(admin, folder, privacyReadRightsAnchor.tag);
  await measure(132);
  if (refusal !== null) throw refusal;

  await admit(132);
  await runSequentially(drifts, async ([statement, fault]) => {
    await assert.rejects(admit(132, statement), fault, statement);
  });
  await admit(132);
  await migrateJournalThrough(admin, folder, recipientProofAnchor.tag);
  await admit(recipientProofAnchor.idx + 1);
  await migrateJournalThrough(admin, folder, deliveryOutcomesAnchor.tag);
  await measure(deliveryOutcomesAnchor.idx + 1);
  await admit(deliveryOutcomesAnchor.idx + 1);
}
