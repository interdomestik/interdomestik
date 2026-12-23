import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import { withK1Login } from './k1-role-writer.fixture';
import {
  approveIdentityClass,
  attestOperators,
  officeCast,
  seedOffice,
  withOfficeLogin,
  type OfficeCast,
} from './office-registration.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

export type LateLockLogins = Readonly<{
  admin: postgres.Sql;
  /** Superuser connections of its own: one holds a lock while the other watches the wait. */
  observer: postgres.Sql;
  issuer: postgres.Sql;
  call: postgres.Sql;
  k1: postgres.Sql;
  approver: postgres.Sql;
  cast: OfficeCast;
}>;

type Restricted = Pick<LateLockLogins, 'issuer' | 'call' | 'k1' | 'approver'>;

const withRestrictedLogins = (
  admin: postgres.Sql,
  url: URL,
  run: (logins: Restricted) => Promise<void>
) =>
  withOfficeLogin(admin, url, 'scope_issuer', issuer =>
    withOfficeLogin(admin, url, 'call', call =>
      withK1Login(admin, url, 'role_call', k1 =>
        withK1Login(admin, url, 'approval', approver => run({ issuer, call, k1, approver }))
      )
    )
  );

/** A seeded scratch database, its attested operators and one restricted login per capability. */
export async function withLateLockLogins(
  t: TestContext,
  prefix: string,
  run: (logins: LateLockLogins) => Promise<void>,
  attested?: readonly string[]
) {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    prefix,
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const cast = officeCast(await seedOffice(admin));
      await approveIdentityClass(admin);
      await withRestrictedLogins(admin, url, restricted =>
        withDisposableClient(
          url.href,
          { applicationName: 'office_late_lock_observer', max: 2 },
          async observer => {
            await attestOperators(restricted.issuer, attested);
            await run({ admin, observer, cast, ...restricted });
          }
        )
      );
    },
    { loopbackOnly: true }
  );
}
