'use server';

import { refresh } from 'next/cache';
import type { ActionResult } from '@/lib/safe-action.types';
import {
  concealContactScope,
  createContactCore,
  listAgentContactsCore,
  listOfficeContactsCore,
  recordContactCore,
} from './office-agent-contact.core';

/** Both panels start from the server's list, also when the page was left before the answer. */
async function refreshAfterChange<T>(pending: ActionResult<T>): ActionResult<T> {
  const result = await pending;
  if (result.success) refresh();
  return result;
}

export async function requestAgentContact(input: { caseId: string; createKey: string }) {
  return refreshAfterChange(concealContactScope(createContactCore(input)));
}

export async function loadOfficeAgentContactRequests(input: { caseId: string; cursor?: string }) {
  return concealContactScope(listOfficeContactsCore(input));
}

export async function loadAgentContactRequests(input: { cursor?: string }) {
  return concealContactScope(listAgentContactsCore(input));
}

export async function recordAgentContactOutcome(input: {
  requestId: string;
  outcome: 'contacted' | 'not_found';
  note: string;
}) {
  return refreshAfterChange(concealContactScope(recordContactCore(input)));
}
