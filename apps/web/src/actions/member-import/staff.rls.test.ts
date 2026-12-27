// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  withDisposableClient,
  type DisposableClient,
} from '../../../../../packages/database/src/disposable-client';
import { asPrincipal } from '../../../../../packages/database/test/wp09-import.fixture';
import { grant } from '../../../../../packages/database/test/wp18-import.fixture';
import { atClock } from '../../../../../packages/domain-membership-billing/src/member-import/__tests__/synthetic.test-support';
import {
  form,
  history,
  ok,
  outcome,
  prepare,
  preview,
  renew,
  submit,
  withWorld,
  type World,
} from './__tests__/wp18-action-world.fixture';
import { attestRestrictedLogin, rejectList } from './__tests__/wp18-action-proof.fixture';
import { effects, ROWS, verifyInventory } from './__tests__/wp18-action.fixture';

// Z620 lane (PostgreSQL 17.12): the actual staff actions with real Better Auth cookies at the Next
// request-header boundary, the normal registrar and wrapper, the public Billing portal and the
// restricted login. Run with WP18_ACTION_RLS_REQUIRED=1; it then fails instead of skipping.
const required = process.env.WP18_ACTION_RLS_REQUIRED === '1';
const request = vi.hoisted(() => ({ current: null as null | (() => Headers) }));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(request.current?.() ?? new Headers()),
  cookies: () => Promise.resolve({ get: () => undefined }),
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), setUser: vi.fn(), setTag: vi.fn() }));
const bindHeaders = (read: (() => Headers) | null) => {
  request.current = read;
};

/** Another writer closes the preflight although no list, and so no submitter, exists yet. */
async function closedWriters({ db, ks }: World) {
  const undo = new Error('undo');
  const added = db.begin(async tx => {
    const scoped = tx as unknown as DisposableClient;
    await verifyInventory(scoped, ks);
    await grant(scoped, ks.scope, ks.actorId('idle'), 'import', 'direct');
    await expect(verifyInventory(scoped, ks)).rejects.toThrow('inventory is not closed');
    throw undo;
  });
  await expect(added).rejects.toBe(undo);
  await verifyInventory(db, ks);
}

async function denials(world: World) {
  const { db, ks, mk } = world;
  const selection = { rows: [ROWS.direct[0]] };
  // Sign everyone in first: a session row is not an import effect.
  for (const actor of ['staff', 'direct', 'idle', 'agent', 'decider'] as const)
    await world.as(actor, () => Promise.resolve());
  await world.as('staff', () => Promise.resolve(), mk);
  const before = await effects(db);
  expect(await preview(world, null, selection)).toMatchObject({ code: 'UNAUTHORIZED' });
  for (const actor of ['agent', 'decider'] as const)
    expect(await preview(world, actor, selection), actor).toMatchObject({ code: 'FORBIDDEN' });
  expect(await preview(world, 'idle', selection)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await preview(world, 'staff', { ...selection, entity: 'unknown' })).toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(
    await preview(world, 'staff', { ...selection, entity: mk.fixture.entities[0].id })
  ).toMatchObject({ code: 'NOT_FOUND' });
  // A real session of the other tenant cannot name this tenant's entity.
  expect(
    await world.as(
      'staff',
      actions => actions.previewAssignedImport(undefined, form(world, selection, { mode: 'new' })),
      mk
    )
  ).toMatchObject({ code: 'NOT_FOUND' });
  expect(
    await world.as('staff', actions =>
      actions.previewAssignedImport(
        undefined,
        form(world, selection, { mode: 'new', tenantId: 'tenant_mk' })
      )
    )
  ).toMatchObject({ code: 'VALIDATION_ERROR' });
  // One target outside the actor's assignments blocks every group of the upload.
  expect(await preview(world, 'direct', { rows: [ROWS.direct[0], ROWS.broker[0]] })).toMatchObject({
    code: 'NOT_FOUND',
  });
  expect(await preview(world, 'direct', selection)).toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

  await db`update "user" set role='agent' where id=${ks.actorId('peer')}`;
  expect(await preview(world, 'peer', selection)).toMatchObject({ code: 'FORBIDDEN' });
  await db`update "user" set role='staff' where id=${ks.actorId('peer')}`;
  await db`delete from session where "userId"=${ks.actorId('peer')}`;
  expect(await preview(world, 'peer', selection)).toMatchObject({ code: 'UNAUTHORIZED' });
  await world.forget('peer');
  await db`update tenants set is_active=false where id='tenant_ks'`;
  expect(await preview(world, 'staff', selection)).toMatchObject({ code: 'NOT_FOUND' });
  await db`update tenants set is_active=true where id='tenant_ks'`;
  expect(await effects(db)).toEqual({
    ...before,
    sessions: expect.any(Number),
    sessionVersions: expect.any(Number),
  });
}

async function recovery(world: World) {
  const { db } = world;
  const prepared = await prepare(world, 'staff', {
    rows: [ROWS.direct[0], ROWS.broker[0], ROWS.company[0]],
  });
  const before = await effects(db);
  const recorded = ok(await submit(world, 'staff', prepared));
  expect(recorded).toMatchObject({ status: 'recorded' });
  expect(recorded.lists).toHaveLength(3);
  expect(await effects(db)).toEqual({
    ...before,
    lists: before.lists + 3,
    rows: before.rows + 3,
    seats: before.seats + 1,
    receipts: before.receipts + 3,
    audits: before.audits + 3,
  });
  // The remembered session is now past Better Auth's one-day refresh age of a seven-day lifetime.
  await db`update session set "expiresAt"=now() + interval '2 days'
    where "userId"=${world.ks.actorId('staff')}`;
  const after = await effects(db);
  // The recovery runs in a new server: only the database, the keys and the request carry over.
  await world.restart();
  const replay = async () => {
    expect(ok(await outcome(world, 'staff', prepared))).toEqual(recorded);
    expect(ok(await renew(world, 'staff', prepared))).toEqual(recorded);
    expect(ok(await submit(world, 'staff', prepared))).toEqual(recorded);
    expect((await history(world, 'staff')).length).toBeGreaterThan(0);
    expect(await effects(db)).toEqual(after);
  };
  await replay();
  // 2041-01-01 in Skopje: the day after the fixture sheet's last paid-through day.
  const [{ shift }] =
    await db`select ('2041-01-01T12:00:00Z'::timestamptz - clock_timestamp())::text as shift`;
  await atClock(db, shift, async () => {
    await replay();
    expect(ok(await preview(world, 'staff', { rows: [ROWS.direct[1]] }))).toMatchObject({
      status: 'format',
    });
  });
  // The direct-only actor learns nothing from the broker list that now exists.
  expect(await preview(world, 'direct', { rows: [ROWS.direct[1]] })).toMatchObject({
    code: 'SERVICE_UNAVAILABLE',
  });

  // The check is eleven minutes old, so its proof stays expired through renewal and confirmation.
  const late = await atClock(db, '-11 minutes', () =>
    prepare(world, 'staff', { rows: [ROWS.direct[1]] })
  );
  const stale = { code: 'IMPORT_PROOF_STALE' };
  expect(await submit(world, 'staff', late)).toMatchObject(stale);
  const fresh = ok(await renew(world, 'staff', late));
  if (fresh.status !== 'eligible') throw new Error(fresh.status);
  expect(await submit(world, 'staff', late)).toMatchObject(stale);
  expect(await effects(db)).toEqual(after);
  const again = { ...late, proof: fresh.proof };
  const first = ok(await submit(world, 'staff', again));
  expect(ok(await submit(world, 'staff', again))).toEqual(first);
  expect((await effects(db)).lists).toBe(after.lists + 1);

  for (const changed of [
    { ...late, selection: { rows: [ROWS.direct[2]] } },
    { ...late, selection: { ...late.selection, predecessor: first.lists[0].listId } },
    { ...late, retained: { ...late.retained, key: randomUUID() } },
  ])
    expect(await outcome(world, 'staff', changed)).toMatchObject({ code: 'IMPORT_CONFLICT' });

  // The same session was due all along: an ordinary read renews it, and the counts show the write.
  const settled = await effects(db);
  await world.as('staff', async () => {
    const { auth } = await import('@/lib/auth');
    await auth.api.getSession({ headers: request.current?.() ?? new Headers() });
  });
  const renewed = await effects(db);
  expect(renewed.sessionVersions).not.toBe(settled.sessionVersions);
  expect({ ...renewed, sessionVersions: settled.sessionVersions }).toEqual(settled);
  return { prepared, recorded, direct: first.lists[0].listId };
}

type Recovered = Awaited<ReturnType<typeof recovery>>;

/** Only the original submitter may correct a rejected list, and only once. */
async function predecessors(world: World, { recorded, direct }: Recovered) {
  await rejectList(world, direct);
  const next = { rows: [ROWS.direct[2]] };
  const correction = { ...next, predecessor: direct };
  // denials() ended the peer's session. Its new sign-in writes a session row, so it comes first.
  await world.as('peer', () => Promise.resolve());
  const before = await effects(world.db);
  // The peer holds the same targets and may upload this very sheet, but not as a correction.
  expect(ok(await preview(world, 'peer', next))).toMatchObject({ status: 'eligible' });
  expect(await preview(world, 'peer', correction)).toMatchObject({ code: 'NOT_FOUND' });
  // An undecided list is no predecessor for anyone, its submitter included.
  const pending = { ...next, predecessor: recorded.lists[0].listId };
  for (const actor of ['staff', 'peer'] as const)
    expect(await preview(world, actor, pending), actor).toMatchObject({ code: 'NOT_FOUND' });
  // Nor when the content itself was uploaded before.
  const repeated = { ...pending, rows: [ROWS.direct[0], ROWS.broker[0], ROWS.company[0]] };
  expect(await preview(world, 'staff', repeated)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await effects(world.db)).toEqual(before);

  const own = await prepare(world, 'staff', correction);
  const { lists } = ok(await submit(world, 'staff', own));
  const [link] = await world.db`select previous_list_id as previous
    from membership_import_receipts where list_id=${lists[0].listId}`;
  expect(link.previous).toBe(direct);
  const again = { rows: [ROWS.direct[3]], predecessor: direct };
  expect(await preview(world, 'staff', again)).toMatchObject({ code: 'NOT_FOUND' });
}

async function ownership(world: World, { prepared, recorded }: Recovered) {
  const { db, ks } = world;
  const broker = recorded.lists[1].listId;
  const peerView = await asPrincipal(
    db,
    { tenant: 'tenant_ks', actor: ks.actorId('peer'), role: 'staff' },
    tx => tx`select id from membership_import_lists where id=${broker}`
  );
  // Restricted list RLS shows the peer the list, so only the Billing filters deny it below.
  expect(peerView).toHaveLength(1);
  expect(await history(world, 'peer')).toEqual([]);
  expect(await outcome(world, 'peer', prepared)).toMatchObject({ code: 'IMPORT_CONFLICT' });
  expect(await submit(world, 'peer', prepared)).toMatchObject({ code: 'IMPORT_CONFLICT' });
  expect((await history(world, 'staff')).map(item => item.listId)).toContain(broker);

  // A rejected list that nobody replaced is a valid predecessor while its assignment lasts.
  await rejectList(world, broker);
  const successor = { rows: [ROWS.broker[1]], predecessor: broker };
  expect(ok(await preview(world, 'staff', successor))).toMatchObject({ status: 'eligible' });

  await db`update membership_import_assignments set revoked_at=now(), revoked_by=${ks.actorId('approver')}
    where staff_user_id=${ks.actorId('staff')} and source_key='broker'`;
  expect(ok(await outcome(world, 'staff', prepared))).toEqual({
    status: 'unknown',
    viewer: expect.any(String),
  });
  await grant(db, ks.scope, ks.actorId('staff'), 'import', 'broker', {
    valid_until: '2060-01-01T00:00:00Z',
  });
  expect((await history(world, 'staff')).map(item => item.listId)).not.toContain(broker);
  expect(await preview(world, 'staff', successor)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await submit(world, 'staff', prepared)).toMatchObject({ code: 'IMPORT_OUTCOME_UNKNOWN' });
  const next = await prepare(world, 'staff', { rows: [ROWS.broker[1]] });
  expect(ok(await submit(world, 'staff', next))).toMatchObject({ status: 'recorded' });
}

/** Two independent sessions compete for the last seat of the contract year. */
async function lastSeat(world: World) {
  const contenders = [
    ['staff', await prepare(world, 'staff', { rows: [ROWS.company[1]] })],
    ['peer', await prepare(world, 'peer', { rows: [ROWS.company[2]] })],
  ] as const;
  const before = await effects(world.db);
  const answers = await Promise.all(contenders.map(([actor, item]) => submit(world, actor, item)));
  const outcomes = answers.map(answer => (answer.success ? 'recorded' : answer.code));
  expect(new Set(outcomes)).toEqual(new Set(['recorded', 'IMPORT_CONFLICT']));
  const after = await effects(world.db);
  expect([after.lists - before.lists, after.seats - before.seats]).toEqual([1, 1]);
}

afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!required)('staff import actions under the restricted login', () => {
  it.each([
    ['the default pool', undefined],
    ['a pool of one', '1'],
  ])(
    'denies, records, recovers and arbitrates with %s',
    async (_name, connections) => {
      await withWorld(bindHeaders, connections, async world => {
        await attestRestrictedLogin(world);
        await closedWriters(world);
        await denials(world);
        const recovered = await recovery(world);
        await predecessors(world, recovered);
        await ownership(world, recovered);
        await lastSeat(world);
        await withDisposableClient(
          process.env.DATABASE_URL ?? '',
          { applicationName: 'wp18_action_observer' },
          async observer => {
            const counts = await effects(observer);
            expect([counts.revisions, counts.periods, counts.deliveries]).toEqual([0, 0, 0]);
          }
        );
      });
    },
    300_000
  );
});
