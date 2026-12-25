'use server';

import { memberGuarded } from '@/lib/privacy/require-member-acceptance';
import { defineAction } from '@/lib/safe-action';
import type { AuthorizedSession } from '@/lib/tenant-authority.server';
import { getMemberSupportHandoffReceiptOfDraft } from '@interdomestik/domain-claims/support-handoffs/receipt';
import { z } from 'zod';

function draftReceiptAction({ authority, session }: AuthorizedSession) {
  return defineAction({
    name: 'supportHandoffs.readOwnDraft',
    basis: { kind: 'self' },
    subject: { type: 'self' },
    input: z.strictObject({ operationId: z.uuid() }),
    async handler({ operationId }) {
      const receipt = await getMemberSupportHandoffReceiptOfDraft(authority, operationId);
      // Whose messages were read: after a change of the account the answer is about someone else.
      return { readFor: session.user.id, receipt };
    },
  });
}

const guardedReceipt = memberGuarded(async (authorized, input: { operationId: string }) =>
  draftReceiptAction(authorized)(input)
);

/** After a lost answer: whether the office has the message of this draft, asked by its id only. */
export async function getMemberSupportHandoffOfDraft(...args: Parameters<typeof guardedReceipt>) {
  return guardedReceipt(...args);
}
