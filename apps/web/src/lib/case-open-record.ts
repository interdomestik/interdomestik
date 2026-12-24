import 'server-only';

import { writeAuditEvent } from '@/lib/audit.core';
import { extractSubject, recordRefusal } from '@/lib/safe-action.refusal';
import { authorizeSessionTenant } from '@/lib/tenant-authority.server';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';

export const CASE_OPENED = 'case.opened';
const CASE_OPEN = 'case.open';

type CaseSurface = 'staff' | 'admin';

/**
 * Records that a person opened a case (trigger (a) of DIRECTION 6.4): who, which case, when and on
 * which page; never case content. Call it after the authorized read and before the case is shown.
 * It throws when the record cannot be written, so no case is shown without one.
 */
export async function recordCaseOpened(
  authority: TenantAuthority,
  opened: { claimId: string; surface: CaseSurface }
): Promise<void> {
  const { principal } = readTenantAuthority(authority);
  if (!principal) throw new Error('A case opening needs a person');
  const outcome = await writeAuditEvent({
    authority,
    actorId: principal.userId,
    actorRole: principal.role,
    action: CASE_OPENED,
    entityType: 'claim',
    entityId: opened.claimId,
    metadata: { surface: opened.surface },
  });
  if (!outcome.ok) {
    // The database error can hold parameters: only its place is named here.
    throw new Error('The case opening could not be recorded');
  }
}

/**
 * Records that the signed-in person asked for a case that is not theirs to see or does not exist.
 * The page answers "not found" either way; a failed record is reported by `recordRefusal`.
 */
export async function recordCaseOpenRefused(claimId: string): Promise<void> {
  let authorized: Awaited<ReturnType<typeof authorizeSessionTenant>>;
  try {
    authorized = await authorizeSessionTenant();
  } catch (error) {
    // Without a tenant there is no audit log to write to.
    if ((error as { name?: unknown } | null)?.name !== 'MissingTenantError') throw error;
    return;
  }
  if (!authorized) return;
  const { authority, session } = authorized;
  const actorId = session.user.id;
  await recordRefusal(
    {
      operation: CASE_OPEN,
      basis: 'role',
      code: 'NOT_FOUND',
      subject: extractSubject(
        { type: 'claim', from: 'claimId' },
        { claimId },
        { form: false, actorId }
      ),
    },
    { authority, actorId, actorRole: session.user.role ?? null }
  );
}
