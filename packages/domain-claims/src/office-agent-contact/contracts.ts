import { withRefusalDetail } from '../refusal-detail';
import { z } from 'zod';

export const contactRequestSchema = z.strictObject({
  caseId: z.string().trim().min(1).max(200),
  createKey: z.uuid(),
});

export const contactOutcomeSchema = z.strictObject({
  requestId: z.uuid(),
  outcome: z.enum(['contacted', 'not_found']),
  note: z.string().trim().min(1).max(240),
});

export const officeContactListSchema = contactRequestSchema.omit({ createKey: true }).extend({
  cursor: z.uuid().optional(),
});

export const agentContactListSchema = z.strictObject({
  cursor: z.uuid().optional(),
});

export type RequestAgentContactInput = z.input<typeof contactRequestSchema>;
export type RecordAgentContactOutcomeInput = z.input<typeof contactOutcomeSchema>;
export type OfficeContactListInput = z.input<typeof officeContactListSchema>;
export type AgentContactListInput = z.input<typeof agentContactListSchema>;

export const deniedContact = { success: false, error: 'not_found' } as const;
export const deniedContactContext = withRefusalDetail(
  { ...deniedContact },
  'caseAdmitted',
  true as const
);
export const failedContact = { success: false, error: 'failed' } as const;

export function agentContactRequestDto(row: { id: string; name: string; email: string }) {
  return { id: row.id, name: row.name, email: row.email };
}

type Outcome = z.output<typeof contactOutcomeSchema>['outcome'];

export function decideOutcome(
  current: { outcome: Outcome | null; note: string | null },
  requested: { outcome: Outcome; note: string }
) {
  if (current.outcome === null) return 'write';
  return current.outcome === requested.outcome && current.note === requested.note
    ? 'replay'
    : 'denied';
}

export function selectOfficeRecipient(creator: string | null, managerIds: readonly string[]) {
  if (creator) return creator;
  return managerIds.length === 1 ? (managerIds[0] ?? null) : null;
}
