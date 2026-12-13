'use server';

import {
  concealContactScope,
  createContactCore,
  listAgentContactsCore,
  listOfficeContactsCore,
  recordContactCore,
} from './office-agent-contact.core';

export async function requestAgentContact(input: { caseId: string; createKey: string }) {
  return concealContactScope(createContactCore(input));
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
  return concealContactScope(recordContactCore(input));
}
