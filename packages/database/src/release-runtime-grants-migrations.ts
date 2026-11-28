// Every migration that replaces and reapplies the complete grant list has its own ACL boundary.
export const runtimeGrantsMigrationTags: readonly string[] = Object.freeze([
  '0116_wp15_runtime_grants',
]);

export const unregisteredRuntimeGrantsBoundary = 'RUNTIME_GRANTS_BOUNDARY_UNREGISTERED';

export function assertKnownRuntimeGrantsPins(pins: Readonly<Record<string, unknown>> = {}) {
  if (Object.keys(pins).some(tag => !runtimeGrantsMigrationTags.includes(tag)))
    throw new Error(unregisteredRuntimeGrantsBoundary);
}
