import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readMigrationFiles } from 'drizzle-orm/migrator';
import type postgres from 'postgres';
import { privacyReadRightsAnchor, privacyRequestsAnchor } from '../src/release-privacy-owner-pins';
import { runSequentially } from './in-order';
import { migrateJournalThrough } from './journal-prefix.support';
import { seedPrivacyRights } from './privacy-rights.fixture';
import { quoteIdentifier } from './rls-test-connection';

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
