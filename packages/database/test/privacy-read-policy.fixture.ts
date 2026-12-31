import type postgres from 'postgres';
import { privacyOwner } from '../src/release-privacy-owner-pins';

type Policy = {
  name: string;
  cmd: string;
  permissive: string;
  roles: string[];
  qual: string | null;
  with_check: string | null;
};

export function readPublicPolicies(admin: postgres.Sql, table: string) {
  return admin<Policy[]>`
    select policyname as name, cmd, permissive, roles::text[] as roles, qual, with_check
    from pg_policies where schemaname = 'public' and tablename = ${table}
    order by policyname::text collate "C"
  `;
}

// The 0131 tenant-bound pair, as rendered in the SQL-managed object registry.
export const privacyOwnerTenantReadPolicies = [
  { name: 'privacy_owner_only', permissive: 'RESTRICTIVE' },
  { name: 'privacy_owner_read', permissive: 'PERMISSIVE' },
].map(policy => ({
  ...policy,
  cmd: 'SELECT',
  roles: [privacyOwner],
  qual: "(tenant_id = ( SELECT current_setting('privacy.tenant'::text, true) AS current_setting))",
  with_check: null,
}));

// PostgreSQL renders the scoped 0134 USING predicate identically for both lock policies, as in the
// SQL-managed object registry. `listed` is the rule for the rows of the request that may be locked.
export function privacyOwnerLockPolicies(table: string, listed = 's.own') {
  return [
    { name: 'privacy_owner_lock', permissive: 'PERMISSIVE' },
    { name: 'privacy_owner_lock_only', permissive: 'RESTRICTIVE' },
  ].map(policy => ({
    ...policy,
    cmd: 'UPDATE',
    roles: [privacyOwner],
    qual: `((EXISTS ( SELECT\n   FROM privacy_scope_rows s\n  WHERE ((s.tenant_id = ( SELECT current_setting('privacy.tenant'::text, true) AS current_setting)) AND (s.request_id = ( SELECT current_setting('privacy.request'::text, true) AS current_setting)) AND (s.table_name = '${table}'::text) AND (s.row_key = ARRAY[${table}.id]) AND ${listed}))) AND (tenant_id = ( SELECT current_setting('privacy.tenant'::text, true) AS current_setting)))`,
    with_check: 'false',
  }));
}
