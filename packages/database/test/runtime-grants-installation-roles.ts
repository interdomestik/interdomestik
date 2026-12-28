// Cluster-wide capability roles that a migration temporarily joins (GRANT <role> TO CURRENT_USER)
// so it can transfer routine ownership. Roles outlive a disposable database, so a later fixture
// migration owner needs the ADMIN option the role's creator received: without it the repeated
// journal fails with SQLSTATE 42501 at that GRANT. The fixture grants ADMIN only (no INHERIT, no
// SET); the migration's own temporary SET membership and its revocation are unchanged.
export const installationCapabilityRoles = [
  'interdomestik_wp12_guard',
  'interdomestik_wp12_receipt_writer',
  'interdomestik_wp12_verifier',
  'interdomestik_wp08_cash_close',
  'interdomestik_k1_role_owner',
  'interdomestik_office_billing_owner',
  'interdomestik_privacy_owner',
  'interdomestik_privacy_lookup',
] as const;

// 0114 joins this role only on PostgreSQL 15, which the runtime-grants fixture never runs.
const pg15Only = new Set(['interdomestik_wp12_verifier_pg15']);
const joined = /GRANT\s+(interdomestik_[a-z0-9_]+)\s+TO\s+CURRENT_USER\b/giu;

export function rolesJoinedByMigrations(sqlTexts: readonly string[]) {
  const roles = new Set<string>();
  for (const text of sqlTexts) {
    for (const [, role] of text.matchAll(joined)) if (!pg15Only.has(role)) roles.add(role);
  }
  return [...roles].sort((left, right) => left.localeCompare(right));
}

export function missingInstallationAdmins(
  sqlTexts: readonly string[],
  provisioned: readonly string[] = installationCapabilityRoles
) {
  return rolesJoinedByMigrations(sqlTexts).filter(role => !provisioned.includes(role));
}
