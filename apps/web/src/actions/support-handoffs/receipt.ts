'use server';

import { memberGuarded } from '@/lib/privacy/require-member-acceptance';
import { defineAction } from '@/lib/safe-action';
import type { AuthorizedSession } from '@/lib/tenant-authority.server';
import { getMemberSupportHandoffReceipt } from '@interdomestik/domain-claims/support-handoffs/receipt';
import { z } from 'zod';

function latestHandoffAction({ authority, session }: AuthorizedSession) {
  return defineAction({
    name: 'supportHandoffs.readLatestOwn',
    basis: { kind: 'self' },
    subject: { type: 'self' },
    input: z.strictObject({}),
    async handler() {
      const receipt = await getMemberSupportHandoffReceipt(authority);
      // Whose messages were read: after a change of the account the answer is about someone else.
      return { readFor: session.user.id, receipt };
    },
  });
}

const guardedLatest = memberGuarded(async authorized => latestHandoffAction(authorized)({}));

/** After a lost answer: what the office really has, read again under the member's own session. */
export async function getLatestMemberSupportHandoff(...args: Parameters<typeof guardedLatest>) {
  return guardedLatest(...args);
}
