'use server';

import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

import { defineFormAction } from '@/lib/safe-action';

import {
  acceptSupportHandoffCore,
  closeSupportHandoffCore,
  reassignSupportHandoffCore,
} from './lifecycle.core';
import { staffStep, staffStepInput, staffStepOutcome } from './staff-step';

export const acceptSupportHandoff = defineFormAction({
  name: 'supportHandoffs.accept',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: staffStepInput,
  subject: { type: 'none' },
  async handler(input, ctx) {
    return staffStepOutcome(await acceptSupportHandoffCore(await staffStep(input, ctx)));
  },
});

export const reassignSupportHandoff = defineFormAction({
  name: 'supportHandoffs.reassign',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: staffStepInput.extend({ nextStaffId: z.string().min(1), reason: z.string() }).strict(),
  subject: { type: 'none' },
  async handler({ nextStaffId, reason, ...input }, ctx) {
    const step = await staffStep(input, ctx);
    return staffStepOutcome(await reassignSupportHandoffCore({ ...step, nextStaffId, reason }));
  },
});

export const closeSupportHandoff = defineFormAction({
  name: 'supportHandoffs.close',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: staffStepInput.extend({ reason: z.string() }).strict(),
  subject: { type: 'none' },
  async handler({ reason, ...input }, ctx) {
    const step = await staffStep(input, ctx);
    return staffStepOutcome(await closeSupportHandoffCore({ ...step, reason }));
  },
});
