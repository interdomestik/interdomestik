import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type postgres from 'postgres';

type Actor = { user: { id: string; role: string; tenantId: string } };
type ActorOf = (id: string, role?: string, tenantId?: string) => Actor;
type Create = (actor: Actor, input: Record<string, unknown>) => Promise<unknown>;
type NoticeRow = { tenant_id: string; user_id: string; action_url: string };

/** The fixture users hold exactly one notice of `type`, and it is `expected`. */
export async function assertOnlyNotice(
  admin: postgres.Sql,
  ids: readonly string[],
  type: string,
  expected: NoticeRow,
  message: string
) {
  assert.deepEqual(
    [
      ...(await admin`select tenant_id, user_id, action_url from notifications
        where type = ${type} and user_id = any(${ids}::text[])`),
    ],
    [expected],
    message
  );
}

/** A reused correlation conflicts; other actors, roles, tenants and claims are denied. */
export async function assertCreateRefusals(
  create: Create,
  actor: ActorOf,
  input: Record<string, unknown>,
  ids: {
    foreignClaim: string;
    member: string;
    otherClaim: string;
    otherStaff: string;
    staff: string;
  }
) {
  const { foreignClaim, member, otherClaim, otherStaff, staff } = ids;
  assert.deepEqual(await create(actor(staff), { ...input, requestedInformation: 'Changed' }), {
    success: false,
    error: 'conflict',
  });
  assert.deepEqual(await create(actor(staff), { ...input, claimId: otherClaim }), {
    success: false,
    error: 'conflict',
  });
  const deniedActors = [
    actor(otherStaff),
    actor(member, 'member'),
    actor(staff, 'agent'),
    actor(staff, 'branch_manager'),
    actor(staff, 'staff', 'tenant_mk'),
  ];
  await deniedActors.reduce(
    (previous, denied) =>
      previous.then(async () => {
        assert.deepEqual(await create(denied, { ...input, correlationId: randomUUID() }), {
          success: false,
          error: 'access_denied',
        });
      }),
    Promise.resolve()
  );
  assert.deepEqual(
    await create(actor(staff), {
      ...input,
      claimId: foreignClaim,
      correlationId: randomUUID(),
    }),
    { success: false, error: 'access_denied' }
  );
}

/** After the case closes, a retry still replays the first result but a new request is refused. */
export async function assertClosedCaseRefusal(
  admin: postgres.Sql,
  create: Create,
  staff: Actor,
  input: Record<string, unknown> & { claimId: string },
  first: unknown
) {
  await admin`update "claim" set case_lifecycle_state = 'resolved', recovery_lifecycle_state = 'resolved' where id = ${input.claimId}`;
  assert.deepEqual(await create(staff, input), first, 'retry survives a later state change');
  assert.deepEqual(await create(staff, { ...input, correlationId: randomUUID() }), {
    success: false,
    error: 'invalid_state',
  });
}
