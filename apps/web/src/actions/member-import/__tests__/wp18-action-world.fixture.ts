import { AsyncLocalStorage } from 'node:async_hooks';
import { randomBytes } from 'node:crypto';
import { vi } from 'vitest';
import type { DisposableClient } from '../../../../../../packages/database/src/disposable-client';
import { closeApplicationPools } from '../../../../../../packages/database/test/pool-proof.fixture';
import {
  credential,
  runtime,
  withMigrationOwner,
} from '../../../../../../packages/database/test/runtime-grants-fixture';
import { fixtureSheet } from '../../../../../../packages/domain-membership-billing/src/member-import/fixture.server';
import { installClock } from '../../../../../../packages/domain-membership-billing/src/member-import/__tests__/synthetic.test-support';
import {
  ORIGIN,
  seedPopulation,
  signIn,
  verifyInventory,
  type FixtureActor,
  type SeededPopulation,
} from './wp18-action.fixture';

// One disposable database per case with both registered fixtures, the actual staff actions loaded
// against it, and every request made with the actor's own Better Auth cookie.

type Actions = typeof import('../staff');
export type World = Readonly<{
  db: DisposableClient;
  ks: SeededPopulation;
  mk: SeededPopulation;
  as<T>(
    actor: FixtureActor | null,
    work: (actions: Actions) => Promise<T>,
    from?: SeededPopulation
  ): Promise<T>;
  forget(actor: FixtureActor): Promise<void>;
  /** A new server process over the same database, keys and cookies: new modules and new pools. */
  restart(): Promise<void>;
}>;
type Selection = Readonly<{ rows: readonly number[]; predecessor?: string; entity?: string }>;

export const ACTION_RLS_POOLS = [
  ['the default pool', undefined],
  ['a pool of one', '1'],
] as const;

export async function withWorld(
  bindHeaders: (read: (() => Headers) | null) => void,
  connections: string | undefined,
  work: (world: World) => Promise<void>
) {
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
    const compose = async () => {
      vi.resetModules();
      const { auth } = await import('@/lib/auth');
      const actions = await import('../staff');
      const { isSyntheticImportRuntime } = await import('../synthetic-context.server');
      if (!isSyntheticImportRuntime()) throw new Error('WP-18 synthetic runtime was refused');
      return { auth, actions };
    };
    try {
      let server = await compose();
      const store = new AsyncLocalStorage<Headers>();
      bindHeaders(() => store.getStore() ?? new Headers());
      const cookies = new Map<string, Promise<string>>();
      const cookieOf = (actor: FixtureActor, from: SeededPopulation) => {
        const id = from.actorId(actor);
        const known = cookies.get(id) ?? signIn(server.auth, from.email(actor), from.password);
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
          return store.run(headers, () => run(server.actions));
        },
        async forget(actor) {
          cookies.delete(ks.actorId(actor));
        },
        async restart() {
          const { actions } = server;
          await closeApplicationPools();
          server = await compose();
          if (server.actions === actions) throw new Error('WP-18 server was not composed again');
        },
      });
    } finally {
      bindHeaders(null);
      await closeApplicationPools();
    }
  });
}

export function form(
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
export function ok<T>(answer: { success: boolean; data?: T; code?: string }): T {
  if (!answer.success || answer.data === undefined) throw new Error(answer.code ?? 'no data');
  return answer.data;
}
export const preview = (world: World, actor: FixtureActor | null, selection: Selection) =>
  world.as(actor, actions =>
    actions.previewAssignedImport(undefined, form(world, selection, { mode: 'new' }))
  );
export async function prepare(world: World, actor: FixtureActor, selection: Selection) {
  const data = ok(await preview(world, actor, selection));
  if (data.status !== 'eligible') throw new Error(data.status);
  const { key, intent, proof } = data;
  return { selection, retained: { key, intent }, proof };
}
export type Prepared = Awaited<ReturnType<typeof prepare>>;
export const submit = (
  world: World,
  actor: FixtureActor,
  { selection, retained, proof }: Prepared
) =>
  world.as(actor, actions =>
    actions.submitMemberImport(
      undefined,
      form(world, selection, { ...retained, proof, verified: 'yes' })
    )
  );
export const outcome = (world: World, actor: FixtureActor, { selection, retained }: Prepared) =>
  world.as(actor, actions =>
    actions.getStaffImportOutcome(undefined, form(world, selection, retained))
  );
export const renew = (world: World, actor: FixtureActor, { selection, retained }: Prepared) =>
  world.as(actor, actions =>
    actions.previewAssignedImport(undefined, form(world, selection, { ...retained, mode: 'renew' }))
  );
export const history = async (world: World, actor: FixtureActor) =>
  ok(await world.as(actor, actions => actions.listStaffImports({ page: 1 }))).submissions;
