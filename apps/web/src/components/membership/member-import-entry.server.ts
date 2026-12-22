import 'server-only';

import { releaseClass } from '@/lib/runtime-environment';
import type { Role } from '@interdomestik/shared-auth';

/**
 * Whether a portal may link to its member import screen. The screens answer 404 outside the
 * synthetic runtime, so the link follows the same check. It admits nobody: page and actions decide.
 */
export async function hasMemberImportEntry(
  role: string | null | undefined,
  admitted: Role
): Promise<boolean> {
  // Every other release class ends here and never loads the import portal into its layout.
  if (role !== admitted || releaseClass() !== 'local-e2e') return false;
  const { isSyntheticImportRuntime } =
    await import('@/actions/member-import/synthetic-context.server');
  return isSyntheticImportRuntime();
}
