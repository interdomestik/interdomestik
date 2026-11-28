export async function grantE2eRuntimePrivileges(tx, role) {
  await tx`select public.interdomestik_apply_runtime_grants(${role})`;
}
