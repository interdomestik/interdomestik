import {
  actionFailure,
  actionNormalizers,
  defineAction,
  markTargetRefused,
  type ActionResult,
} from '@/lib/safe-action';
import { isRefusalCode } from '@/lib/safe-action.types';
import {
  listOfficeAgentContactRequests,
  listOpenAgentContactRequests,
  recordAgentContactOutcome,
  requestAgentContact,
} from '@interdomestik/domain-claims/office-agent-contact';
import { ROLES } from '@interdomestik/shared-auth';
import { refresh } from 'next/cache';
import { z } from 'zod';

import { projectAgentContactPage } from './office-agent-contact.projection';

const officeBasis = { kind: 'role', roles: [ROLES.staff, ROLES.branch_manager] } as const;
const agentBasis = { kind: 'role', roles: [ROLES.agent] } as const;
const caseId = z.string().min(1).max(200).check(actionNormalizers.trim);
const cursor = z.uuid().optional();

// A saved change refreshes the open route: both panels start from the server's list.
function contactFailure(result: { error: 'not_found' | 'failed'; caseAdmitted?: true }) {
  if (result.error === 'failed') return actionFailure('INTERNAL_SERVER_ERROR');
  const failure = actionFailure('FORBIDDEN', undefined, { conceal: 'NOT_FOUND' });
  return result.caseAdmitted ? markTargetRefused(failure, { type: 'none' }) : failure;
}

/** The safe action has already recorded the original refusal when it enters this projection. */
export async function concealContactScope<T>(pending: ActionResult<T>): ActionResult<T> {
  const result = await pending;
  if (!result.success && isRefusalCode(result.code) && result.code !== 'UNAUTHORIZED') {
    return { success: false, code: 'NOT_FOUND', error: 'Not found' };
  }
  return result;
}

export const createContactCore = defineAction({
  name: 'officeAgentContact.create',
  basis: officeBasis,
  input: z.strictObject({ caseId, createKey: z.uuid() }),
  subject: { type: 'claim', from: 'caseId' },
  async handler(input, { authority }) {
    const result = await requestAgentContact(authority, input);
    if (!result.success) return contactFailure(result);
    refresh();
    return { requestId: result.requestId };
  },
});

export const listOfficeContactsCore = defineAction({
  name: 'officeAgentContact.listOffice',
  basis: officeBasis,
  input: z.strictObject({ caseId, cursor }),
  subject: { type: 'claim', from: 'caseId' },
  async handler(input, { authority }) {
    const result = await listOfficeAgentContactRequests(authority, input);
    return result.success ? result.data : contactFailure(result);
  },
});

export const listAgentContactsCore = defineAction({
  name: 'officeAgentContact.listAgent',
  basis: agentBasis,
  input: z.strictObject({ cursor }),
  subject: { type: 'none' },
  async handler(input, { authority }) {
    const result = await listOpenAgentContactRequests(authority, input);
    return result.success ? projectAgentContactPage(result.data) : contactFailure(result);
  },
});

export const recordContactCore = defineAction({
  name: 'officeAgentContact.recordOutcome',
  basis: agentBasis,
  input: z.strictObject({
    requestId: z.uuid(),
    outcome: z.enum(['contacted', 'not_found']),
    note: z.string().min(1).max(240),
  }),
  subject: { type: 'none' },
  async handler(input, { authority }) {
    const result = await recordAgentContactOutcome(authority, input);
    if (!result.success) return contactFailure(result);
    refresh();
    return { requestId: result.requestId };
  },
});
