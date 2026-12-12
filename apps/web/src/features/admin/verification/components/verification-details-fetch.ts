import { z } from 'zod';
import { observedVersionSchema } from '../server/schemas';
import type { CashVerificationDetailsDTO } from '../server/types';

const text = z.string();
const timestamp = z.iso.datetime().transform(value => new Date(value));
const details = z.object({
  id: text,
  leadId: text,
  firstName: text,
  lastName: text,
  email: text,
  amount: z.number(),
  currency: text,
  status: text,
  isResubmission: z.boolean(),
  createdAt: timestamp,
  updatedAt: timestamp,
  observedVersion: observedVersionSchema,
  branchId: text,
  branchCode: text.nullish().transform(value => value ?? ''),
  branchName: text,
  agentId: text,
  agentName: text,
  agentEmail: text,
  documentId: text.nullable(),
  documentPath: text.nullable(),
  verificationNote: text.nullable(),
  verifierName: text.nullable(),
  memberActivationPending: z.boolean().optional(),
  documents: z.array(z.object({ id: text, name: text, url: text, uploadedAt: timestamp })),
  timeline: z.array(
    z.object({
      id: text,
      type: z.enum(['created', 'document_upload', 'action']),
      title: text,
      description: text.optional(),
      date: timestamp,
      actorName: text.optional(),
    })
  ),
});

export type VerificationDetailsResult =
  { kind: 'ok'; data: CashVerificationDetailsDTO } | { kind: 'not_found' } | { kind: 'error' };

type FetchLike = (input: string) => Promise<Pick<Response, 'ok' | 'status' | 'json'>>;

/**
 * Loads one verification attempt for the details drawer. An unknown or out-of-scope id (404) is
 * an expected outcome, for example a stale `?selected=` link, and is reported apart from failures.
 */
export async function fetchVerificationDetails(
  attemptId: string,
  fetchFn: FetchLike = input => fetch(input)
): Promise<VerificationDetailsResult> {
  try {
    const response = await fetchFn(`/api/verification/${encodeURIComponent(attemptId)}`);
    if (response.status === 404) return { kind: 'not_found' };
    if (!response.ok) return { kind: 'error' };
    const parsed = details.safeParse(await response.json());
    if (!parsed.success || parsed.data.id !== attemptId) return { kind: 'error' };
    return { kind: 'ok', data: parsed.data };
  } catch {
    return { kind: 'error' };
  }
}
