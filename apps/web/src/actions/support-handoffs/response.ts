'use server';

import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

import { defineFormAction } from '@/lib/safe-action';

import { updateSupportHandoffPublicResponseCore } from './response.core';
import { staffStep, staffStepInput, staffStepOutcome } from './staff-step';

// A tab from before the wrapper calls `updateSupportHandoffPublicResponse` with one argument and takes
// any answer for a success. That name stays unused: such a call finds no action and fails visibly.
export const sendSupportHandoffPublicResponse = defineFormAction({
  name: 'supportHandoffs.updatePublicResponse',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: staffStepInput.extend({ publicResponse: z.string() }).strict(),
  subject: { type: 'none' },
  async handler({ publicResponse, ...input }, ctx) {
    const step = await staffStep(input, ctx);
    return staffStepOutcome(
      await updateSupportHandoffPublicResponseCore({ ...step, response: publicResponse })
    );
  },
});
