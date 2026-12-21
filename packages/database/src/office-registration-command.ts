import {
  closeOfficeRegistrationPool,
  officeRegistrationSqlState,
  withOfficeRegistrationConnection,
} from './office-registration-connection';

export { closeOfficeRegistrationPool, officeRegistrationSqlState };

export type OfficeRegistrationOperation =
  'submit' | 'verify_proof' | 'reject' | 'approve_and_fulfill' | 'suspend';
/**
 * The authenticated Better Auth user and session ID, resolved server-side, and the tenant the
 * request's authority grants (its access tenant). SQL refuses a registration of any other tenant.
 */
export type OfficeRegistrationActor = Readonly<{ id: string; sessionId: string; tenantId: string }>;
export type OfficeRegistrationRequest = Readonly<
  { registrationId: string } & Record<string, string | number>
>;
const CLOSED = Symbol('office-registration-closed');
export type OfficeRegistrationClosed = typeof CLOSED;
export const officeRegistrationClosed: OfficeRegistrationClosed = CLOSED;

// Each routine resolves tenant, scope and named operator from the registration and the live
// session; the caller supplies no tenant, role or operator field. Results are returned raw for
// the owning domain package to parse.
export async function executeOfficeRegistration(
  actor: OfficeRegistrationActor,
  operationKey: string,
  operation: OfficeRegistrationOperation,
  request: OfficeRegistrationRequest
): Promise<unknown> {
  const result = await withOfficeRegistrationConnection(false, async tx => {
    const [row] = await tx<{ result: unknown }[]>`
      SELECT public.office_registration_execute(${actor.tenantId}, ${actor.id}, ${actor.sessionId},
        ${operationKey}::uuid, ${operation}, ${tx.json(request)}::jsonb) AS result`;
    return row?.result ?? null;
  });
  return result === undefined ? CLOSED : result;
}

export async function readOfficeRegistrationReceipt(
  actor: OfficeRegistrationActor,
  operationKey: string,
  operation: OfficeRegistrationOperation,
  request: OfficeRegistrationRequest
): Promise<unknown> {
  // Not READ ONLY: the lookup takes the scope and live-authority row locks (FOR SHARE).
  const result = await withOfficeRegistrationConnection(false, async tx => {
    const [row] = await tx<{ receipt: unknown }[]>`
      SELECT public.office_registration_receipt(${actor.tenantId}, ${actor.id}, ${actor.sessionId},
        ${operationKey}::uuid, ${operation}, ${tx.json(request)}::jsonb) AS receipt`;
    return row?.receipt ?? null;
  });
  return result === undefined ? CLOSED : result;
}

export async function previewOfficeRegistrationRow(
  actor: OfficeRegistrationActor,
  request: OfficeRegistrationRequest
): Promise<unknown> {
  const result = await withOfficeRegistrationConnection(true, async tx => {
    const [row] = await tx<{ preview: unknown }[]>`
      SELECT public.office_registration_preview(${actor.tenantId}, ${actor.id}, ${actor.sessionId},
        ${tx.json(request)}::jsonb) AS preview`;
    return row?.preview ?? null;
  });
  return result === undefined ? CLOSED : result;
}

export async function readOfficeRegistrationBindingRow(
  actor: OfficeRegistrationActor,
  registrationId: string
): Promise<unknown> {
  const result = await withOfficeRegistrationConnection(true, async tx => {
    const [row] = await tx<{ binding: unknown }[]>`
      SELECT public.office_registration_binding(${actor.tenantId}, ${actor.id}, ${actor.sessionId},
        ${registrationId}::uuid) AS binding`;
    return row?.binding ?? null;
  });
  return result === undefined ? CLOSED : result;
}
