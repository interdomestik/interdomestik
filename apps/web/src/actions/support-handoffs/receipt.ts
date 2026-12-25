'use server';

import { requireAdmittedMember } from '@/lib/privacy/require-member-acceptance';
import { defineAction } from '@/lib/safe-action';
import { getMemberSupportHandoffReceiptOfDraft } from '@interdomestik/domain-claims/support-handoffs/receipt';
import { z } from 'zod';

/** After a lost answer: whether the office has the message of this draft, asked by its id only. */
export const getMemberSupportHandoffOfDraft = defineAction({
  name: 'supportHandoffs.readOwnDraft',
  basis: { kind: 'self' },
  subject: { type: 'self' },
  input: z.strictObject({ operationId: z.uuid() }),
  async handler({ operationId }) {
    const admission = await requireAdmittedMember();
    if (!admission.ok) return admission.failure;
    const { authority, session } = admission.authorized;
    const receipt = await getMemberSupportHandoffReceiptOfDraft(authority, operationId);
    // Whose messages were read: after a change of the account the answer is about someone else.
    return { readFor: session.user.id, receipt };
  },
});
