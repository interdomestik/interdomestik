import type { TenantTransaction } from '@interdomestik/database';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenant } from '@interdomestik/database/tenant-security';
import { isStaffOrHigher } from '@interdomestik/shared-auth';
import { sendClaimAssignedEmail } from '../email';
import { sendVerifiedEmail } from './notify-helpers';

/**
 * Staff-only notices are written only while the recipient's stored role is staff-side. Read inside
 * the insert transaction, so a demotion committed after an earlier lookup refuses the row.
 */
export async function isStaffRecipient(
  tx: TenantTransaction,
  tenantId: string,
  userId: string
): Promise<boolean> {
  const recipient = await tx.query.user.findFirst({
    where: (users, { eq }) => withTenant(tenantId, users.tenantId, eq(users.id, userId)),
    columns: { role: true },
  });
  return isStaffOrHigher(recipient?.role);
}

/** The claim title and id are mailed only to a recipient who is still staff when the mail is sent. */
export function sendStaffClaimAssignedEmail(
  staffUserId: string,
  authority: TenantAuthority,
  claim: { id: string; title: string },
  agentName: string
) {
  sendVerifiedEmail(
    staffUserId,
    authority,
    'claim assigned',
    verifiedEmail => sendClaimAssignedEmail(verifiedEmail, claim, agentName),
    recipient => isStaffOrHigher(recipient.role)
  );
}
