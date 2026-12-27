// @vitest-environment node
import { randomUUID } from 'node:crypto';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { grant } from '../../../../../packages/database/test/wp18-import.fixture';
import { atClock } from '../../../../../packages/domain-membership-billing/src/member-import/__tests__/synthetic.test-support';
import { attestRestrictedLogin } from './__tests__/wp18-action-proof.fixture';
import { ok, prepare, submit, withWorld, type World } from './__tests__/wp18-action-world.fixture';
import {
  effects,
  ROWS,
  type FixtureActor,
  type SeededPopulation,
} from './__tests__/wp18-action.fixture';

// Z620 lane (PostgreSQL 17.12): the actual review actions with real Better Auth cookies, the normal
// registrar and wrapper, the public Billing portal and the restricted login. Run with
// WP18_ACTION_RLS_REQUIRED=1; it then fails instead of skipping.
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

type Target = Readonly<{ entity: string; listId: string }>;
type Choice = Readonly<{ choice: 'approved' | 'rejected'; reason?: string }>;
const APPROVE: Choice = { choice: 'approved' };
const REJECT: Choice = { choice: 'rejected', reason: 'proof_invalid' };
const PAGES = { pendingPage: 1, historyPage: 1 };

type Actions = typeof import('./review');
/** Each call loads the review actions of the server that `withWorld` composed last. */
function client(world: World) {
  const as = <T>(
    actor: FixtureActor | null,
    work: (actions: Actions) => Promise<T>,
    from?: SeededPopulation
  ) => world.as(actor, async () => work(await import('./review')), from);
  const load = (actor: FixtureActor | null, target: Target, from?: SeededPopulation) =>
    as(actor, actions => actions.reviewMemberImport({ mode: 'load', ...target }), from);
  const lists = async (actor: FixtureActor) =>
    ok(await as(actor, actions => actions.listReviewableImports(PAGES)));
  const choose = async (actor: FixtureActor, target: Target, choice: Choice) => {
    const shown = ok(await load(actor, target));
    if (shown.status !== 'pending') throw new Error(shown.status);
    const { view } = shown;
    const ready = ok(
      await as(actor, actions =>
        actions.reviewMemberImport({ mode: 'prepare', ...target, ...choice, view })
      )
    );
    if (ready.status !== 'ready') throw new Error(ready.status);
    const { key, intent, proof } = ready;
    return { retained: { ...target, ...choice, key, intent }, proof };
  };
  type Chosen = Awaited<ReturnType<typeof choose>>;
  return {
    load,
    lists,
    choose,
    decide: (actor: FixtureActor, { retained, proof }: Chosen) =>
      as(actor, actions => actions.decideMemberImport({ ...retained, proof, confirmed: true })),
    outcome: (actor: FixtureActor, { retained }: Pick<Chosen, 'retained'>) =>
      as(actor, actions => actions.getReviewOutcome(retained)),
    renew: (actor: FixtureActor, { retained }: Pick<Chosen, 'retained'>) =>
      as(actor, actions => actions.reviewMemberImport({ mode: 'renew', ...retained })),
  };
}
type Client = ReturnType<typeof client>;

async function upload(world: World, ...rows: number[]): Promise<Target[]> {
  const recorded = ok(await submit(world, 'staff', await prepare(world, 'staff', { rows })));
  const entity = world.ks.fixture.entities[0].id;
  return recorded.lists.map(({ listId }) => ({ entity, listId }));
}

async function denials(world: World, review: Client, target: Target) {
  const { db, ks, mk } = world;
  // Sign everyone in first: a session row is not an import effect.
  for (const actor of ['staff', 'agent', 'approver', 'decider', 'delegate'] as const)
    await world.as(actor, () => Promise.resolve());
  await world.as('decider', () => Promise.resolve(), mk);
  const before = await effects(db);
  expect(await review.load(null, target)).toMatchObject({ code: 'UNAUTHORIZED' });
  for (const actor of ['staff', 'agent'] as const)
    expect(await review.load(actor, target), actor).toMatchObject({ code: 'FORBIDDEN' });
  // A tenant admin without a delegation, and a delegate of the other tenant.
  expect(await review.load('approver', target)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await review.lists('approver')).toMatchObject({ assigned: false, pending: [] });
  expect(await review.load('decider', target, mk)).toMatchObject({ code: 'NOT_FOUND' });
  const foreign = { ...target, entity: mk.fixture.entities[0].id };
  for (const selector of [foreign, { ...target, listId: randomUUID() }])
    expect(await review.load('decider', selector)).toMatchObject({ code: 'NOT_FOUND' });

  const id = ks.actorId('delegate');
  await db`update "user" set role='staff' where id=${id}`;
  expect(await review.load('delegate', target)).toMatchObject({ code: 'FORBIDDEN' });
  await db`update "user" set role='tenant_admin' where id=${id}`;
  await db`delete from session where "userId"=${id}`;
  expect(await review.load('delegate', target)).toMatchObject({ code: 'UNAUTHORIZED' });
  await world.forget('delegate');
  expect(await effects(db)).toEqual({
    ...before,
    sessions: expect.any(Number),
    sessionVersions: expect.any(Number),
  });
}

async function recovery(world: World, review: Client, [direct, company]: Target[]) {
  const { db } = world;
  await world.as('delegate', () => Promise.resolve());
  const before = await effects(db);
  const yes = await review.choose('decider', direct, APPROVE);
  const no = await review.choose('decider', company, REJECT);
  expect(ok(await review.outcome('decider', yes))).toEqual({
    status: 'unknown',
    viewer: expect.any(String),
  });
  expect(await effects(db)).toEqual(before);
  // Preparation, commit and recovery each run in their own server: only the database, the keys and
  // the retained request carry over.
  await world.restart();
  const approved = ok(await review.decide('decider', yes));
  expect(approved).toMatchObject({ status: 'recorded', recorded: 'approved' });
  expect(ok(await review.decide('decider', no))).toMatchObject({ recorded: 'rejected' });
  const after = await effects(db);
  expect(after).toEqual({
    ...before,
    receipts: before.receipts + 2,
    revisions: before.revisions + 1,
    audits: before.audits + 2,
  });
  const replay = async () => {
    expect(ok(await review.outcome('decider', yes))).toEqual(approved);
    expect(ok(await review.renew('decider', yes))).toEqual(approved);
    expect(ok(await review.decide('decider', yes))).toEqual(approved);
    expect(await effects(db)).toEqual(after);
  };
  await world.restart();
  await replay();
  await atClock(db, '1 day', replay);

  for (const retained of [
    { ...yes.retained, listId: company.listId },
    { ...no.retained, reason: 'duplicate' },
    { ...yes.retained, ...REJECT },
    { ...yes.retained, key: randomUUID() },
  ])
    expect(await review.outcome('decider', { retained })).toMatchObject({
      code: 'IMPORT_CONFLICT',
    });
  expect(await review.outcome('delegate', no)).toMatchObject({ code: 'IMPORT_CONFLICT' });
  const rejected = async (actor: FixtureActor) =>
    (await review.lists(actor)).history.find(item => item.listId === company.listId);
  expect(await rejected('decider')).toMatchObject({
    current: 'rejected',
    own: { recorded: 'rejected', reason: 'proof_invalid' },
  });
  expect(await rejected('delegate')).toMatchObject({ current: 'rejected', own: null });
  expect(await effects(db)).toEqual(after);
}

/** Two delegates with their own sessions decide the same list at once. */
async function competing(world: World, review: Client, target: Target) {
  const mine = await review.choose('decider', target, REJECT);
  const theirs = await review.choose('delegate', target, REJECT);
  const before = await effects(world.db);
  const answers = await Promise.all([
    review.decide('decider', mine),
    review.decide('delegate', theirs),
  ]);
  expect(new Set(answers.map(answer => (answer.success ? 'recorded' : answer.code)))).toEqual(
    new Set(['recorded', 'IMPORT_OUTCOME_UNKNOWN'])
  );
  const after = await effects(world.db);
  expect(after).toEqual({
    ...before,
    receipts: before.receipts + 1,
    audits: before.audits + 1,
  });
}

async function expiry(world: World, review: Client, target: Target) {
  const { db } = world;
  // The review is eleven minutes old, so its proof stays expired through renewal and confirmation.
  const late = await atClock(db, '-11 minutes', () => review.choose('decider', target, APPROVE));
  const before = await effects(db);
  const stale = { code: 'IMPORT_PROOF_STALE' };
  expect(await review.decide('decider', late)).toMatchObject(stale);
  const fresh = ok(await review.renew('decider', late));
  if (fresh.status !== 'ready') throw new Error(fresh.status);
  expect(fresh.key).toBe(late.retained.key);
  expect(await review.decide('decider', late)).toMatchObject(stale);
  expect(await effects(db)).toEqual(before);
  const again = { ...late, proof: fresh.proof };
  const first = ok(await review.decide('decider', again));
  expect(ok(await review.decide('decider', again))).toEqual(first);
  expect((await effects(db)).receipts).toBe(before.receipts + 1);
}

/** A promoted submitter never reviews the own list, and a revoked delegate loses it. */
async function authority(world: World, review: Client, target: Target) {
  const { db, ks } = world;
  const chosen = await review.choose('delegate', target, REJECT);
  const before = await effects(db);
  const staff = ks.actorId('staff');
  const until = { valid_until: '2060-01-01T00:00:00Z' };
  await db`update "user" set role='tenant_admin' where id=${staff}`;
  await grant(db, ks.scope, staff, 'decision', 'direct', until);
  const own = await review.lists('staff');
  expect(own.assigned).toBe(true);
  expect(own.pending.map(item => item.listId)).not.toContain(target.listId);
  expect(await review.load('staff', target)).toMatchObject({ code: 'NOT_FOUND' });
  expect((await review.lists('delegate')).pending.map(item => item.listId)).toContain(
    target.listId
  );
  const revoke = () => db`update membership_import_assignments
    set revoked_at=now(), revoked_by=${ks.actorId('approver')}
    where staff_user_id=${ks.actorId('delegate')} and source_key='direct' and revoked_at is null`;
  await revoke();
  expect(await review.load('delegate', target)).toMatchObject({ code: 'NOT_FOUND' });
  expect(await review.decide('delegate', chosen)).toMatchObject({ code: 'NOT_FOUND' });
  // A replacement is another delegation: the old confirmation does not carry over.
  await grant(db, ks.scope, ks.actorId('delegate'), 'decision', 'direct', until);
  expect(await review.decide('delegate', chosen)).toMatchObject({ code: 'IMPORT_CONFLICT' });
  expect(await effects(db)).toEqual(before);
  expect(
    ok(await review.decide('delegate', await review.choose('delegate', target, REJECT)))
  ).toMatchObject({ recorded: 'rejected' });
}

afterEach(() => vi.unstubAllEnvs());

describe.skipIf(!required)('member import review actions under the restricted login', () => {
  it.each([
    ['the default pool', undefined],
    ['a pool of one', '1'],
  ])(
    'denies, records, recovers and arbitrates with %s',
    async (_name, connections) => {
      await withWorld(bindHeaders, connections, async world => {
        await attestRestrictedLogin(world);
        const review = client(world);
        const [direct, broker, company] = await upload(
          world,
          ROWS.direct[0],
          ROWS.broker[0],
          ROWS.company[0]
        );
        await denials(world, review, direct);
        await recovery(world, review, [direct, company]);
        await competing(world, review, broker);
        await expiry(world, review, (await upload(world, ROWS.direct[1]))[0]);
        await authority(world, review, (await upload(world, ROWS.direct[2]))[0]);
        const counts = await effects(world.db);
        expect([counts.periods, counts.mail, counts.deliveries]).toEqual([0, 0, 0]);
      });
    },
    300_000
  );
});
