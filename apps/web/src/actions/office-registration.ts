'use server';

import { actionFailure, defineAction } from '@/lib/safe-action';
import {
  previewOfficeRegistration,
  writeOfficeRegistration,
  type OfficeRegistrationOutcome,
} from '@interdomestik/domain-membership-billing/office-registration';
import type { TenantAuthority } from '@interdomestik/database/tenant-authority';
import { ROLES } from '@interdomestik/shared-auth';
import { z } from 'zod';

// Staff-intake PR 3. The browser supplies only item selectors, the expected revision, an
// operation key and the form fields. Tenant, scope, named operator and live session are
// resolved server-side and rechecked under lock by the database command.
const base = {
  operationKey: z.uuid(),
  registrationId: z.uuid(),
  expectedRevision: z.number().int().min(0).max(999_999_999),
};
// Mailbox and name normalization belongs to the owning command (domain), not the input schema.
const evidence = {
  evidenceRef: z
    .string()
    .max(80)
    .regex(
      /^(invoice|receipt):([0-9a-f]{64}|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/u
    ),
  sourcePaidThrough: z.iso.date(),
};
const submission = {
  memberName: z.string().min(1).max(200),
  memberEmail: z.string().min(3).max(254),
  evidenceClass: z.enum(['invoice', 'receipt']),
  ...evidence,
};
const reasonCode = z.string().regex(/^[a-z][a-z0-9_]{0,31}$/u);

type Operation = 'submit' | 'verify_proof' | 'reject' | 'approve_and_fulfill' | 'suspend';
type Ctx = Readonly<{
  authority: TenantAuthority;
  session: Readonly<{ user: { id: string; tenantId?: string | null }; session: { id: string } }>;
}>;

// The home tenant travels separately from the authority's access tenant (round-1 blocker 6).
const operatorOf = ({ session }: Ctx) => ({
  id: session.user.id,
  sessionId: session.session.id,
  homeTenantId: session.user.tenantId ?? '',
});

// A database denial is a refusal: map it to a registered refusal code so safe-action records it
// (round-1 blocker 7). Other outcomes stay specific.
function officeFailure(outcome: string) {
  return outcome === 'denied'
    ? actionFailure('FORBIDDEN')
    : actionFailure(`OFFICE_REGISTRATION_${outcome.toUpperCase()}`);
}

async function runOfficeWrite(
  operation: Operation,
  {
    operationKey,
    ...request
  }: { operationKey: string; registrationId: string } & Record<string, string | number>,
  ctx: Ctx
) {
  const outcome: OfficeRegistrationOutcome = await writeOfficeRegistration(
    ctx.authority,
    operatorOf(ctx),
    operationKey,
    operation,
    request
  );
  if (outcome.outcome === 'applied' || outcome.outcome === 'replayed') return outcome;
  return officeFailure(outcome.outcome);
}

export const previewOfficeRegistrationAction = defineAction({
  name: 'officeRegistration.preview',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: z.strictObject({ registrationId: base.registrationId, ...submission }),
  subject: { type: 'none' },
  async handler(input, ctx) {
    const result = await previewOfficeRegistration(ctx.authority, operatorOf(ctx), input);
    if (result.outcome === 'valid') return result;
    return officeFailure(result.outcome);
  },
});

export const submitOfficeRegistrationAction = defineAction({
  name: 'officeRegistration.submit',
  basis: { kind: 'role', roles: [ROLES.staff] },
  input: z.strictObject({ ...base, ...submission }),
  subject: { type: 'none' },
  handler: (input, ctx) => runOfficeWrite('submit', input, ctx),
});

export const verifyOfficeRegistrationProofAction = defineAction({
  name: 'officeRegistration.verifyProof',
  basis: { kind: 'role', roles: [ROLES.staff, ROLES.tenant_admin] },
  input: z.strictObject({ ...base, ...evidence }),
  subject: { type: 'none' },
  handler: (input, ctx) => runOfficeWrite('verify_proof', input, ctx),
});

export const rejectOfficeRegistrationAction = defineAction({
  name: 'officeRegistration.reject',
  basis: { kind: 'role', roles: [ROLES.tenant_admin] },
  input: z.strictObject({ ...base, reasonCode }),
  subject: { type: 'none' },
  handler: (input, ctx) => runOfficeWrite('reject', input, ctx),
});

export const approveOfficeRegistrationAction = defineAction({
  name: 'officeRegistration.approveAndFulfill',
  basis: { kind: 'role', roles: [ROLES.tenant_admin] },
  input: z.strictObject(base),
  subject: { type: 'none' },
  handler: (input, ctx) => runOfficeWrite('approve_and_fulfill', input, ctx),
});

export const suspendOfficeRegistrationAction = defineAction({
  name: 'officeRegistration.suspend',
  basis: { kind: 'role', roles: [ROLES.tenant_admin] },
  input: z.strictObject({ ...base, reasonCode }),
  subject: { type: 'none' },
  handler: (input, ctx) => runOfficeWrite('suspend', input, ctx),
});
