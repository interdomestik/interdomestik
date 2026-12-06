import { RELEASE_PROOF_POSTGRES_VERSION } from '../../src/release-postgres-version';
import type { ScratchClient } from './scratch-database';

export async function checkSeedScratchRoles(admin: ScratchClient): Promise<true> {
  const [{ version }] = await admin<{ version: number }[]>`
    select pg_catalog.current_setting('server_version_num')::int as version
  `;
  if (version !== RELEASE_PROOF_POSTGRES_VERSION)
    throw new Error('Seed scratch requires PostgreSQL 17.12');
  const names = ['anon', 'authenticated', 'service_role'];
  const roles = await admin`select rolname, rolcanlogin, rolsuper, rolbypassrls
    from pg_catalog.pg_roles where rolname::text = any(${names}::text[])`;
  for (const name of names) {
    const role = roles.find(row => row.rolname === name);
    const bypass = name === 'service_role';
    if (role?.rolcanlogin === false && role.rolsuper === false && role.rolbypassrls === bypass)
      continue;
    throw new Error(`Missing or unsafe PostgreSQL 17 scratch API role ${name}`);
  }
  return true;
}
