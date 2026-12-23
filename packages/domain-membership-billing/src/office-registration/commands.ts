import {
  executeOfficeRegistration,
  officeRegistrationClosed,
  officeRegistrationSqlState,
  previewOfficeRegistrationRow,
  readOfficeRegistrationReceipt,
  type OfficeRegistrationActor,
  type OfficeRegistrationOperation,
  type OfficeRegistrationRequest,
} from '@interdomestik/database';
import {
  readTenantAuthority,
  type TenantAuthority,
} from '@interdomestik/database/tenant-authority';
import { z } from 'zod';

export type OfficeRegistrationOutcome =
  | Readonly<{ outcome: 'applied'; registrationId: string; state: string; revision: number }>
  | Readonly<{ outcome: 'replayed'; registrationId: string }>
  | Readonly<{
      outcome: 'closed' | 'denied' | 'conflict' | 'identity_review' | 'inconclusive';
    }>;

const applied = z.strictObject({
  outcome: z.literal('applied'),
  registrationId: z.uuid(),
  state: z.enum(['pending', 'proof_verified', 'rejected', 'registered', 'suspended']),
  revision: z.number().int().positive(),
});
const replayed = z.strictObject({ outcome: z.literal('replayed'), registrationId: z.uuid() });
const preview = z.strictObject({
  outcome: z.literal('valid'),
  registrationId: z.uuid(),
  canonicalDigest: z.string().regex(/^[0-9a-f]{64}$/u),
});

/** The authenticated operator: Better Auth user, session ID and the user's home tenant. */
export type OfficeOperator = Readonly<{ id: string; sessionId: string; homeTenantId: string }>;

// The authority must be the operator's own session authority, and the operator's home tenant must
// be the authority's access tenant: office operators never act across tenants. The access tenant
// is then sent to SQL, which refuses a registration of any other tenant (round-1 blocker 6).
export function resolveOfficeActor(
  authority: TenantAuthority,
  operator: OfficeOperator
): OfficeRegistrationActor | null {
  const descriptor = readTenantAuthority(authority);
  if (
    descriptor.purpose !== 'session' ||
    descriptor.principal?.userId !== operator.id ||
    descriptor.tenantId !== descriptor.accessTenantId ||
    operator.homeTenantId !== descriptor.accessTenantId
  )
    return null;
  return { id: operator.id, sessionId: operator.sessionId, tenantId: descriptor.accessTenantId };
}

// The command owns normalization: the database requires the trimmed name and the trimmed,
// lowercase mailbox, and compares the mailbox with the owner's subject commitment.
function normalizedRequest(request: OfficeRegistrationRequest): OfficeRegistrationRequest {
  const { memberName, memberEmail } = request;
  return {
    ...request,
    ...(typeof memberName === 'string' ? { memberName: memberName.trim() } : {}),
    ...(typeof memberEmail === 'string' ? { memberEmail: memberEmail.trim().toLowerCase() } : {}),
  };
}

function expectedFailure(code: string | undefined): OfficeRegistrationOutcome | undefined {
  switch (code) {
    case 'PO101':
    case 'PK104':
      return { outcome: 'closed' };
    case 'PO103':
    case 'PK103':
      return { outcome: 'denied' };
    case 'PO105':
    case 'PK105':
      return { outcome: 'conflict' };
    // A mailbox collision, in this tenant or globally, has one neutral result (design §4). The
    // adapter classifies the exact constraints; any other unique violation is an unexpected error.
    case 'PO106':
      return { outcome: 'identity_review' };
    default:
      return undefined;
  }
}

function parseResult(raw: unknown): OfficeRegistrationOutcome {
  if (raw === officeRegistrationClosed) return { outcome: 'closed' };
  const result = z.union([applied, replayed]).safeParse(raw);
  if (!result.success) throw new Error('Office registration returned an unrecognized result');
  return result.data;
}

// Only a matching committed receipt settles an unknown commit. Reconciliation never re-runs
// the mutation; an absent receipt stays Outcome pending.
async function reconcile(
  actor: OfficeRegistrationActor,
  operationKey: string,
  operation: OfficeRegistrationOperation,
  request: OfficeRegistrationRequest,
  writeError: unknown
): Promise<OfficeRegistrationOutcome> {
  try {
    const receipt = await readOfficeRegistrationReceipt(actor, operationKey, operation, request);
    if (receipt === true) return { outcome: 'replayed', registrationId: request.registrationId };
    return { outcome: 'inconclusive' };
  } catch (receiptError) {
    const expected = expectedFailure(officeRegistrationSqlState(receiptError));
    if (expected?.outcome === 'conflict') return expected;
    throw new AggregateError(
      [writeError, receiptError],
      'Office registration outcome is inconclusive'
    );
  }
}

export async function writeOfficeRegistration(
  authority: TenantAuthority,
  operator: OfficeOperator,
  operationKey: string,
  operation: OfficeRegistrationOperation,
  request: OfficeRegistrationRequest
): Promise<OfficeRegistrationOutcome> {
  const actor = resolveOfficeActor(authority, operator);
  if (!actor) return { outcome: 'denied' };
  const normalized = normalizedRequest(request);
  for (let attempt = 0; ; attempt += 1) {
    let raw: unknown;
    try {
      raw = await executeOfficeRegistration(actor, operationKey, operation, normalized);
    } catch (error) {
      const code = officeRegistrationSqlState(error);
      const expected = expectedFailure(code);
      if (expected) return expected;
      // A confirmed deadlock or serialization rollback is retried once with the same key.
      if (code && ['40001', '40P01'].includes(code) && attempt === 0) continue;
      if (code && !code.startsWith('08') && !['40003', '57P01'].includes(code)) throw error;
      return reconcile(actor, operationKey, operation, normalized, error);
    }
    // Parsed outside the catch: an unrecognized committed result is a defect, never reconciled.
    return parseResult(raw);
  }
}

export async function previewOfficeRegistration(
  authority: TenantAuthority,
  operator: OfficeOperator,
  request: OfficeRegistrationRequest
): Promise<
  | Readonly<{ outcome: 'valid'; canonicalDigest: string }>
  | Readonly<{ outcome: 'closed' | 'denied' | 'conflict' }>
> {
  const actor = resolveOfficeActor(authority, operator);
  if (!actor) return { outcome: 'denied' };
  try {
    const raw = await previewOfficeRegistrationRow(actor, normalizedRequest(request));
    if (raw === officeRegistrationClosed) return { outcome: 'closed' };
    const parsed = preview.safeParse(raw);
    if (!parsed.success) throw new Error('Office preview returned an unrecognized result');
    return { outcome: 'valid', canonicalDigest: parsed.data.canonicalDigest };
  } catch (error) {
    // Preview performs no e-mail existence lookup, so it has no identity-review outcome.
    const code = officeRegistrationSqlState(error);
    if (code === 'PO101') return { outcome: 'closed' };
    if (code === 'PO103') return { outcome: 'denied' };
    if (code === 'PO105') return { outcome: 'conflict' };
    throw error;
  }
}
