import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { withTenantAuthority } from '@interdomestik/database/tenant-authority-context';
import type { ClaimsSession } from '../claims/types';
import {
  readAssignedAttentionInputs,
  resolveAssignedAttentionReader,
} from './assigned-claim-attention';
import { deriveStaffQueueCaseAttention } from './derive-staff-queue-page';

export async function readStaffCaseQueueAttention(
  session: ClaimsSession,
  authority: TenantAuthority,
  claimId: string,
  now = new Date()
) {
  const reader = resolveAssignedAttentionReader(session, authority);
  if (!reader) return undefined;

  return withTenantAuthority(authority, async tx => {
    const { requests, followUps } = await readAssignedAttentionInputs(
      tx,
      reader,
      session,
      authority,
      [claimId],
      now
    );
    const request = requests.find(row => row.claimId === claimId);
    const followUp = followUps.find(row => row.claimId === claimId);
    return deriveStaffQueueCaseAttention(
      { id: claimId, title: null, claimNumber: null },
      { request, ...followUp },
      now
    ).attention;
  });
}
