import type { ScratchClient } from './scratch-database';

export async function checkSeedScratchRoles(admin: ScratchClient): Promise<boolean> {
  const [{ server_version_num }] = await admin`show server_version_num`;
  const pg17 = /^17\d{4}$/u.test(server_version_num);
  if (!pg17) return false;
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
