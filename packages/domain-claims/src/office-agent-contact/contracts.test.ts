import { describe, expect, it } from 'vitest';

import {
  agentContactRequestDto,
  contactOutcomeSchema,
  contactRequestSchema,
  decideOutcome,
  selectOfficeRecipient,
} from './contracts';

const key = '75a77d7e-3954-4de6-8e13-9b76b6adcf38';

describe('office-to-agent contact request contracts', () => {
  it('accepts only the case and replay key and trims the case identifier', () => {
    expect(contactRequestSchema.parse({ caseId: ' case-1 ', createKey: key })).toEqual({
      caseId: 'case-1',
      createKey: key,
    });
    for (const field of ['agentId', 'memberId', 'tenantId', 'email', 'reason', 'claimTitle']) {
      expect(
        contactRequestSchema.safeParse({ caseId: 'case-1', createKey: key, [field]: 'x' }).success
      ).toBe(false);
    }
  });

  it('accepts a bounded, trimmed outcome note without routing data', () => {
    const input = { requestId: key, outcome: 'contacted', note: ' Reached by phone. ' };
    expect(contactOutcomeSchema.parse(input).note).toBe('Reached by phone.');
    for (const extra of [
      { note: '  ' },
      { note: 'x'.repeat(241) },
      { outcome: 'new' },
      { caseId: 'case-1' },
      { recipientId: 'staff-2' },
    ]) {
      expect(contactOutcomeSchema.safeParse({ ...input, ...extra }).success).toBe(false);
    }
  });

  it('exposes only the opaque request id and already available name and email', () => {
    const raw = {
      id: key,
      name: 'Example Member',
      email: 'member@example.invalid',
      note: 'server only',
      claimId: 'case-1',
      memberId: 'member-1',
      officeBranchId: 'branch-1',
    };
    expect(agentContactRequestDto(raw)).toEqual({
      id: key,
      name: 'Example Member',
      email: 'member@example.invalid',
    });
  });

  it('accepts a first outcome or an identical retry without allowing a rewrite', () => {
    const result = { outcome: 'contacted', note: 'Reached.' } as const;
    expect(decideOutcome({ outcome: null, note: null }, result)).toBe('write');
    expect(decideOutcome(result, result)).toBe('replay');
    expect(decideOutcome(result, { ...result, note: 'Different.' })).toBe('denied');
    expect(decideOutcome(result, { ...result, outcome: 'not_found' })).toBe('denied');
  });

  it('prefers an authorized creator and otherwise requires exactly one branch manager', () => {
    expect(selectOfficeRecipient('creator', ['manager-a', 'manager-b'])).toBe('creator');
    expect(selectOfficeRecipient(null, ['manager-a'])).toBe('manager-a');
    expect(selectOfficeRecipient(null, [])).toBeNull();
    expect(selectOfficeRecipient(null, ['manager-a', 'manager-b'])).toBeNull();
  });
});
