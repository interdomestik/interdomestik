'use server';

import { memberGuarded } from '@/lib/privacy/require-member-acceptance';
import { actionFailure, defineAction, markTargetRefused } from '@/lib/safe-action';
import type { AuthorizedSession } from '@/lib/tenant-authority.server';
import { z } from 'zod';
import { createMemberSupportHandoffCore } from './create.core';

const messageInput = z.strictObject({
  claimId: z.string().max(160),
  contactPreference: z.enum(['staff_reply', 'phone', 'email', 'whatsapp']),
  message: z.string().max(2_000),
  /** The id of the draft: however often it is sent, one message is stored. */
  operationId: z.uuid(),
  source: z.enum(['member_help', 'member_claim_detail']),
  sourceClaimId: z.string().max(160),
  subject: z.string().max(120),
  /** The member the page was opened for: only compared with the session, never written. */
  writtenAs: z.string().max(160),
});

export type MemberSupportHandoffInput = z.input<typeof messageInput>;

/**
 * Answers with the result instead of leaving the page, so that the text stays with the member after
 * a refusal or a lost answer. The owner's command checks role, case and branch.
 */
function createHandoffAction({ authority, session }: AuthorizedSession) {
  return defineAction({
    name: 'supportHandoffs.createOwn',
    basis: { kind: 'self' },
    subject: { type: 'self' },
    refusalTarget: { type: 'claim', from: 'claimId', optional: true },
    input: messageInput,
    async handler({ writtenAs, ...input }, { requestHeaders }) {
      // Another member signed in after the page was opened: the text is not theirs to send.
      if (writtenAs !== session.user.id) return actionFailure('FORBIDDEN');
      const result = await createMemberSupportHandoffCore({
        authority,
        input,
        requestHeaders,
        session,
      });
      if (result.success) return result.data;
      if (result.code === 'CONFLICT') return actionFailure('CONFLICT');
      if (result.error === 'Unauthorized') return actionFailure('FORBIDDEN');
      const failure = actionFailure('VALIDATION_ERROR', result.error);
      return result.targetRefused
        ? markTargetRefused(failure, { type: 'claim', id: result.targetRefused })
        : failure;
    },
  });
}

const guardedCreate = memberGuarded(async (authorized, input: MemberSupportHandoffInput) =>
  createHandoffAction(authorized)(input)
);

export async function createMemberSupportHandoff(...args: Parameters<typeof guardedCreate>) {
  return guardedCreate(...args);
}
