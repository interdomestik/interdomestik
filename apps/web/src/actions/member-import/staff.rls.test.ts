// @vitest-environment node
import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes, randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  withDisposableClient,
  type DisposableClient,
} from '../../../../../packages/database/src/disposable-client';
import { closeApplicationPools } from '../../../../../packages/database/test/pool-proof.fixture';
import {
  credential,
  runtime,
  withMigrationOwner,
} from '../../../../../packages/database/test/runtime-grants-fixture';
import { asPrincipal } from '../../../../../packages/database/test/wp09-import.fixture';
import { grant } from '../../../../../packages/database/test/wp18-import.fixture';
import { fixtureSheet } from '../../../../../packages/domain-membership-billing/src/member-import/fixture.server';
import {
  atClock,
  installClock,
} from '../../../../../packages/domain-membership-billing/src/member-import/synthetic.test-support';
import {
  effects,
  ORIGIN,
  ROWS,
  seedPopulation,
  signIn,
  verifyInventory,
  type FixtureActor,
  type SeededPopulation,
} from './wp18-action.fixture';

// Z620 lane (PostgreSQL 17.12): the actual staff actions with real Better Auth cookies at the Next
// request-header boundary, the normal registrar and wrapper, the public Billing portal and the
// restricted login. Run with WP18_ACTION_RLS_REQUIRED=1; it then fails instead of skipping.
const required = process.env.WP18_ACTION_RLS_REQUIRED === '1';
const request = vi.hoisted(() => ({ current: null as null | (() => Headers) }));
vi.mock('next/headers', () => ({
  headers: async () => request.current?.() ?? new Headers(),
  cookies: async () => ({ get: () => undefined }),
}));
vi.mock('@sentry/nextjs', () => ({ captureException: vi.fn(), setUser: vi.fn(), setTag: vi.fn() }));

type Actions = typeof import('./staff');
type World = Readonly<{
  db: DisposableClient;
  ks: SeededPopulation;
  mk: SeededPopulation;
  as<T>(
    actor: FixtureActor | null,
    work: (actions: Actions) => Promise<T>,
    from?: SeededPopulation
  ): Promise<T>;
  forget(actor: FixtureActor): Promise<void>;
}>;
type Selection = Readonly<{ rows: readonly number[]; predecessor?: string; entity?: string }>;

async function withWorld(connections: string | undefined, work: (world: World) => Promise<void>) {
  await withMigrationOwner('late', async (_owner, db, url, password) => {
    await installClock(db, runtime, decodeURIComponent(url.pathname.slice(1)));
    const [ks, mk] = [
      await seedPopulation(db, 'tenant_ks', 2),
      await seedPopulation(db, 'tenant_mk', 2),
    ];
    await verifyInventory(db, ks);
    await verifyInventory(db, mk);
    vi.stubEnv('DATABASE_URL', url.toString());
    vi.stubEnv('DATABASE_URL_RLS', credential(url, runtime, password));
    vi.stubEnv('REQUIRE_RLS_INTEGRATION', '1');
    vi.stubEnv('DB_RLS_ROLE', undefined);
    vi.stubEnv('DB_MAX_CONNECTIONS', connections);
    vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', randomBytes(32).toString('hex'));
    vi.stubEnv('BETTER_AUTH_SECRET', randomBytes(32).toString('base64url'));
    vi.stubEnv('BETTER_AUTH_URL', ORIGIN);
    vi.stubEnv('NEXT_PUBLIC_APP_URL', ORIGIN);
    vi.resetModules();
    try {
      const { auth } = await import('@/lib/auth');
      const actions = await import('./staff');
      const { isSyntheticImportRuntime } = await import('./synthetic-context.server');
      expect(isSyntheticImportRuntime()).toBe(true);
      const store = new AsyncLocalStorage<Headers>();
      request.current = () => store.getStore() ?? new Headers();
      const cookies = new Map<string, Promise<string>>();
      const cookieOf = (actor: FixtureActor, from: SeededPopulation) => {
        const id = from.actorId(actor);
        const known = cookies.get(id) ?? signIn(auth, from.email(actor), from.password);
        cookies.set(id, known);
        return known;
      };
      await work({
        db,
        ks,
        mk,
        async as(actor, run, from = ks) {
          const headers = new Headers({ host: new URL(ORIGIN).host });
          if (actor) headers.set('cookie', await cookieOf(actor, from));
          return store.run(headers, () => run(actions));
        },
        async forget(actor) {
          cookies.delete(ks.actorId(actor));
        },
      });
    } finally {
      request.current = null;
      await closeApplicationPools();
    }
  });
}

function form(
  world: World,
  { rows, predecessor, entity }: Selection,
  fields: Record<string, string>
) {
  const data = new FormData();
  data.set('file', new File([fixtureSheet(world.ks.fixture, ...rows)], 'list.csv'));
  data.set('entity', entity ?? world.ks.fixture.entities[0].id);
  if (predecessor) data.set('predecessor', predecessor);
  for (const [name, value] of Object.entries(fields)) data.set(name, value);
  return data;
}
function ok<T>(answer: { success: boolean; data?: T; code?: string }): T {
  if (!answer.success || answer.data === undefined) throw new Error(answer.code ?? 'no data');
  return answer.data;
}
const preview = (world: World, actor: FixtureActor | null, selection: Selection) =>
  world.as(actor, actions =>
    actions.previewAssignedImport(form(world, selection, { mode: 'new' }))
  );
async function prepare(world: World, actor: FixtureActor, selection: Selection) {
  const data = ok(await preview(world, actor, selection));
  if (data.status !== 'eligible') throw new Error(data.status);
  const { key, intent, proof } = data;
  return { selection, retained: { key, intent }, proof };
}
type Prepared = Awaited<ReturnType<typeof prepare>>;
const submit = (world: World, actor: FixtureActor, { selection, retained, proof }: Prepared) =>
  world.as(actor, actions =>
    actions.submitMemberImport(form(world, selection, { ...retained, proof, verified: 'yes' }))
  );
const outcome = (world: World, actor: FixtureActor, { selection, retained }: Prepared) =>
  world.as(actor, actions => actions.getStaffImportOutcome(form(world, selection, retained)));
const renew = (world: World, actor: FixtureActor, { selection, retained }: Prepared) =>
  world.as(actor, actions =>
    actions.previewAssignedImport(form(world, selection, { ...retained, mode: 'renew' }))
  );
const history = async (world: World, actor: FixtureActor) =>
  ok(await world.as(actor, actions => actions.listStaffImports({ page: 1 }))).submissions;

async function posture(world: World) {
  const { withPrincipalTenantContext } = await import('@interdomestik/database/free-start-drafts');
  const { mintTestTenantAuthority } =
    await import('@interdomestik/database/testing/tenant-authority');
  const { sql } = await import('drizzle-orm');
  const authority = mintTestTenantAuthority('tenant_ks', {
    purpose: 'session',
    userId: world.ks.actorId('staff'),
    role: 'staff',
  });
  const [login] = await withPrincipalTenantContext(authority, tx =>
    tx.execute<{ session: string; current: string }>(
      sql`select session_user::text as session, current_user::text as current`
    )
  );
  expect({ ...login }).toEqual({ session: runtime, current: runtime });
  const [role] =
    await world.db`select rolsuper, rolbypassrls, rolinherit from pg_roles where rolname=${runtime}`;
  expect({ ...role }).toEqual({ rolsuper: false, rolbypassrls: false, rolinherit: false });
  const forced =
    await world.db`select relname from pg_class where relrowsecurity and relforcerowsecurity
    and relname = any(${[
      'membership_import_assignments',
      'membership_import_lists',
      'membership_import_rows',
      'membership_import_receipts',
      'sponsor_contract_year_seats',
      'sponsor_contract_years',
      'membership_prior_paid_list_revisions',
    ]})`;
  expect(forced).toHaveLength(7);
  for (const table of ['session', 'tenants'])
    expect(
      (
        await world.db`select has_table_privilege(${runtime}, ${'public.' + table}, 'SELECT') as allowed`
      )[0].allowed,
      table
    ).toBe(false);
}

async function denials(world: World) {
  const { db, ks, mk } = world;
  const selection = { rows: [ROWS.direct[0]] };
  // Sign everyone in first: a session row is not an import effect.
  for (const actor of ['staff', 'direct', 'idle', 'agent', 'decider'] as const)
    await world.as(actor, async () => undefined);
  await world.as('staff', async () => undefined, mk);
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
      actions => actions.previewAssignedImport(form(world, selection, { mode: 'new' })),
      mk
    )
  ).toMatchObject({ code: 'NOT_FOUND' });
  expect(
    await world.as('staff', actions =>
      actions.previewAssignedImport(form(world, selection, { mode: 'new', tenantId: 'tenant_mk' }))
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
  expect(await effects(db)).toEqual({ ...before, sessions: expect.any(Number) });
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
  const after = await effects(db);
  expect(after).toEqual({
    ...before,
    lists: before.lists + 3,
    rows: before.rows + 3,
    seats: before.seats + 1,
    receipts: before.receipts + 3,
    audits: before.audits + 3,
  });
  const replay = async () => {
    expect(ok(await outcome(world, 'staff', prepared))).toEqual(recorded);
    expect(ok(await renew(world, 'staff', prepared))).toEqual(recorded);
    expect(ok(await submit(world, 'staff', prepared))).toEqual(recorded);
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

  const late = await prepare(world, 'staff', { rows: [ROWS.direct[1]] });
  await atClock(db, '11 minutes', async () =>
    expect(await submit(world, 'staff', late)).toMatchObject({ code: 'IMPORT_PROOF_STALE' })
  );
  expect(await effects(db)).toEqual(after);
  const fresh = ok(await renew(world, 'staff', late));
  if (fresh.status !== 'eligible') throw new Error(fresh.status);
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
  return { prepared, recorded };
}

async function ownership(
  world: World,
  { prepared, recorded }: Awaited<ReturnType<typeof recovery>>
) {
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
  expect(
    await preview(world, 'peer', { rows: [ROWS.broker[1]], predecessor: broker })
  ).toMatchObject({ code: 'NOT_FOUND' });
  expect((await history(world, 'staff')).map(item => item.listId)).toContain(broker);

  await db`update membership_import_assignments set revoked_at=now(), revoked_by=${ks.actorId('approver')}
    where staff_user_id=${ks.actorId('staff')} and source_key='broker'`;
  expect(await outcome(world, 'staff', prepared)).toMatchObject({ code: 'IMPORT_OUTCOME_UNKNOWN' });
  await grant(db, ks.scope, ks.actorId('staff'), 'import', 'broker', {
    valid_until: '2060-01-01T00:00:00Z',
  });
  expect((await history(world, 'staff')).map(item => item.listId)).not.toContain(broker);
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
  expect(answers.map(answer => (answer.success ? 'recorded' : answer.code)).sort()).toEqual([
    'IMPORT_CONFLICT',
    'recorded',
  ]);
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
      await withWorld(connections, async world => {
        await posture(world);
        await denials(world);
        await ownership(world, await recovery(world));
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
