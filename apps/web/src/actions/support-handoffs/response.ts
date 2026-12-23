'use server';

import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

import { defineFormAction } from '@/lib/safe-action';

import { updateSupportHandoffPublicResponseCore } from './response.core';
import { staffStepCaller, staffStepInput, staffStepOutcome } from './staff-step';

export const updateSupportHandoffPublicResponse = defineFormAction({
  name: 'supportHandoffs.updatePublicResponse',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: staffStepInput.extend({ publicResponse: z.string() }).strict(),
  subject: { type: 'none' },
  async handler({ publicResponse, ...input }, ctx) {
    const caller = await staffStepCaller(ctx);
    return staffStepOutcome(
      await updateSupportHandoffPublicResponseCore({
        ...input,
        ...caller,
        response: publicResponse,
      })
    );
  },
});
