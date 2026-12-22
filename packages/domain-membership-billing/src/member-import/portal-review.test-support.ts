import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { DisposableClient } from '../../../database/src/disposable-client';
import { runSequentially } from '../../../database/test/in-order';
import { digest, ref } from '../../../database/test/wp09-import-records.fixture';
import { asPrincipal } from '../../../database/test/wp09-import.fixture';
import { addActor, directList, grant } from '../../../database/test/wp18-import.fixture';
import {
  BROKER,
  COMPANY,
  companyList,
  counts,
  DIRECT,
  FINAL_DAY,
  portalFixture,
  session,
  value,
  type Portal,
} from './portal-lane.test-support';
import type { StaffImportResult } from './staff-contract.server';
import { atClock } from './synthetic.test-support';

export type ReviewModule = typeof import('./review.server');
type Choice = { choice: 'approved' } | { choice: 'rejected'; reason: string };
export const APPROVE: Choice = { choice: 'approved' };
export const REJECT: Choice = { choice: 'rejected', reason: 'agreement_ended' };
const PAGES = { pendingPage: 1, historyPage: 1 };

/** Two full delegates, one direct-only delegate and one undelegated admin over staff uploads. */
export async function reviewFixture(db: DisposableClient, staff: Portal, module: ReviewModule) {
  const base = await portalFixture(db, staff);
  const { s, fixture, live, as, upload, prepare } = base;
  await runSequentially([s.decider, s.other], async id => {
    await grant(db, s, id, 'decision', 'broker');
  });
  const partial = await addActor(db, s, 'tenant_admin');
  await grant(db, s, partial, 'decision', 'direct');
  const reviewer = (actor: string, sessionId = `session-${actor}`) =>
    module.reviewPortal(
      { authority: session(s, actor, 'tenant_admin'), session: sessionId, live },
      fixture
    );
  type Reviewer = ReturnType<typeof reviewer>;
  const submitted = async (...rows: number[]) => {
    const portal = as(s.staff);
    const { retained, proof } = await prepare(portal, upload(...rows));
    const { lists } = value(await portal.submit({ ...retained, proof, verified: true }));
    return lists.map(list => ({ entity: s.entity, listId: list.listId }));
  };
  const load = async (portal: Reviewer, target: { entity: string; listId: string }) => {
    const found = value(await portal.review({ mode: 'load', ...target }));
    if (found.status !== 'pending') throw new Error(found.status);
    return found;
  };
  const choose = async (
    portal: Reviewer,
    target: { entity: string; listId: string },
    choice: Choice
  ) => {
    const { view } = await load(portal, target);
    const ready = readyOf(await portal.review({ mode: 'prepare', ...target, ...choice, view }));
    const { key, intent, proof } = ready;
    return { retained: { ...target, ...choice, key, intent }, proof };
  };
  const lists = async (portal: Reviewer) => {
    const { pending, history, assigned } = value(await portal.list(PAGES));
    return { assigned, pending: pending.map(item => item.listId), history };
  };
  return { ...base, partial, reviewer, submitted, load, choose, lists };
}
export type ReviewWorld = Awaited<ReturnType<typeof reviewFixture>>;

export function readyOf(result: StaffImportResult<{ status: string }>): {
  key: string;
  intent: string;
  proof: string;
} {
  const found = value(result) as { status: string; key: string; intent: string; proof: string };
  if (found.status !== 'ready') throw new Error(found.status);
  return found;
}

/** Scope, one approval, one controlled rejection, private receipts and zero-write recovery. */
export async function portalReview(
  db: DisposableClient,
  observer: DisposableClient,
  staff: Portal,
  module: ReviewModule
) {
  const world = await reviewFixture(db, staff, module);
  const { s, partial, reviewer, submitted, load, choose, lists } = world;
  const [direct, company] = await submitted(DIRECT, COMPANY);
  const [broker] = await submitted(BROKER);
  const [mine, peer, narrow] = [reviewer(s.decider), reviewer(s.other), reviewer(partial)];

  expect((await lists(mine)).pending).toEqual(
    expect.arrayContaining([direct.listId, company.listId, broker.listId])
  );
  expect((await lists(narrow)).pending).toEqual([direct.listId]);
  expect(await lists(reviewer(s.user))).toEqual({ assigned: false, pending: [], history: [] });
  const concealed = { ok: false, code: 'forbidden' };
  for (const [portal, target] of [
    [reviewer(s.user), direct],
    [narrow, company],
    [mine, { ...direct, listId: randomUUID() }],
    [mine, { ...direct, entity: randomUUID() }],
  ] as const)
    expect(await portal.review({ mode: 'load', ...target })).toEqual(concealed);
  // Without complete coverage an approval cannot be compared; a rejection stays possible.
  expect((await load(narrow, direct)).evidence.approval).toBe('unavailable');
  await expect(choose(narrow, direct, APPROVE)).rejects.toThrow('import_unavailable');

  const before = await counts(observer);
  const yes = await choose(mine, direct, APPROVE);
  const no = await choose(mine, company, REJECT);
  expect(value(await mine.outcome(yes.retained))).toEqual({ status: 'unknown' });
  expect(await counts(observer)).toEqual(before);
  const approved = value(await mine.decide({ ...yes.retained, proof: yes.proof, confirmed: true }));
  expect(approved).toEqual({
    status: 'recorded',
    listId: direct.listId,
    recorded: 'approved',
    current: 'approved',
  });
  value(await mine.decide({ ...no.retained, proof: no.proof, confirmed: true }));
  const effects = await counts(observer);
  for (const [name, added] of Object.entries({
    lists: 0,
    decided: 2,
    rows: 0,
    seats: 0,
    receipts: 2,
    revisions: 1,
    audits: 2,
    periods: 0,
    users: 0,
    mail: 0,
  }))
    expect(Number(effects[name]) - Number(before[name]), name).toBe(added);

  const recover = async (expected: unknown) => {
    expect(value(await mine.outcome(yes.retained))).toEqual(expected);
    expect(value(await mine.review({ mode: 'renew', ...yes.retained }))).toEqual(expected);
    expect(
      value(await mine.decide({ ...yes.retained, proof: yes.proof, confirmed: true }))
    ).toEqual(expected);
  };
  await recover(approved);
  await atClock(db, '1 day', () => recover(approved));
  for (const changed of [
    { ...yes.retained, listId: broker.listId },
    { ...no.retained, reason: 'duplicate' },
    { ...yes.retained, choice: 'rejected', reason: 'duplicate' },
    { ...yes.retained, key: randomUUID() },
  ])
    expect(await mine.outcome(changed)).toEqual({ ok: false, code: 'conflict' });
  expect(await peer.outcome(yes.retained)).toMatchObject({ code: 'conflict' });
  expect(await reviewer(s.other, `session-${s.decider}`).outcome(yes.retained)).toMatchObject({
    code: 'conflict',
  });
  expect(await counts(observer)).toEqual(effects);

  // Both delegates see the terminal lists; only the original decider sees receipt and reason.
  const [own, others] = [await lists(mine), await lists(peer)];
  const state = (view: typeof own, listId: string) =>
    view.history.find(item => item.listId === listId);
  expect(state(own, company.listId)).toMatchObject({
    current: 'rejected',
    own: { recorded: 'rejected', reason: 'agreement_ended' },
  });
  expect(state(own, direct.listId)?.own).toEqual({ recorded: 'approved', reason: null });
  expect(others.history.map(item => [item.listId, item.current, item.own])).toEqual(
    own.history.map(item => [item.listId, item.current, null])
  );
  expect(JSON.stringify(own)).not.toMatch(/assignment|digest|fingerprint|mac|example\.test/iu);
  expect(value(await peer.review({ mode: 'load', ...company }))).toMatchObject({
    status: 'decided',
    item: { own: null },
  });

  await db`insert into membership_prior_paid_list_revisions
    (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,predecessor_revision,actor_user_id,occurred_at,reason_code)
    select tenant_id,legal_entity_id,list_id,origin,digest,2,'revoked',1,actor_user_id,clock_timestamp(),'withdrawn'
    from membership_prior_paid_list_revisions where list_id=${direct.listId}`;
  await recover({ ...approved, current: 'revoked' });
  expect(state(await lists(peer), direct.listId)?.current).toBe('revoked');

  await expired(world, db, observer);
  await replaced(world, db, yes.retained, direct.listId);
  await separated(world, db);
}

/** Evidence that ended allows a rejection only. An expired attempt is renewed and commits once. */
async function expired(world: ReviewWorld, db: DisposableClient, observer: DisposableClient) {
  const { s, reviewer, submitted, load, choose } = world;
  const mine = reviewer(s.decider);
  const [target] = await submitted(FINAL_DAY);
  const late = await choose(mine, target, REJECT);
  const before = await counts(observer);
  await atClock(db, '1 day', async () => {
    expect((await load(mine, target)).evidence.approval).toBe('changed');
    await expect(choose(mine, target, APPROVE)).rejects.toThrow('conflict');
    await choose(mine, target, REJECT);
  });
  await atClock(db, '11 minutes', async () =>
    expect(await mine.decide({ ...late.retained, proof: late.proof, confirmed: true })).toEqual({
      ok: false,
      code: 'stale',
    })
  );
  expect(await counts(observer)).toEqual(before);
  const renewed = readyOf(await mine.review({ mode: 'renew', ...late.retained }));
  expect([renewed.key, renewed.intent]).toEqual([late.retained.key, late.retained.intent]);
  expect(await counts(observer)).toEqual(before);
  const again = { ...late.retained, proof: renewed.proof, confirmed: true };
  const first = value(await mine.decide(again));
  expect(value(await mine.decide(again))).toEqual(first);
  expect(Number((await counts(observer)).receipts)).toBe(Number(before.receipts) + 1);
}

/** Revocation removes the lists. A replacement restores them without the original receipt. */
async function replaced(
  { s, reviewer, lists }: ReviewWorld,
  db: DisposableClient,
  retained: object,
  listId: string
) {
  const mine = reviewer(s.decider);
  await db`update membership_import_assignments set revoked_at=now(),revoked_by=${s.user}
    where id=${s.decide}`;
  expect((await lists(mine)).history.map(item => item.listId)).not.toContain(listId);
  expect(await mine.review({ mode: 'load', entity: s.entity, listId })).toMatchObject({
    code: 'forbidden',
  });
  s.decide = await grant(db, s, s.decider, 'decision', 'direct');
  expect((await lists(mine)).history.find(item => item.listId === listId)).toMatchObject({
    current: 'revoked',
    own: null,
  });
  expect(value(await mine.outcome(retained))).toEqual({ status: 'unknown' });
}

/** Restricted RLS shows every list below, so only the Billing filters exclude them. */
async function separated({ s, reviewer, lists }: ReviewWorld, db: DisposableClient) {
  const insertList = async (patch: object, row: object = {}, create = directList) => {
    const { list } = await db.begin(tx => create(tx, s, { ...patch }, { ...row }));
    return list.id;
  };
  const roster = digest('new-company');
  const excluded = [
    await insertList({ submitted_by: s.decider, verified_by: s.staff }),
    await insertList({ submitted_by: s.staff, verified_by: s.decider }),
    await insertList(
      {
        origin: 'new_company',
        source_key: null,
        sponsor_id: s.sponsors,
        term_id: s.sponsor_terms,
        contract_year_id: s.year,
        commercial_revision: 1,
        digest: roster,
        employer_approver_ref: ref('signatory'),
        employer_approved_at: '2020-01-01T00:00:00Z',
        employer_approval_ref: ref('roster_approval'),
        employer_approved_digest: roster,
      },
      { origin: 'new_company', contract_year_id: s.year },
      companyList
    ),
  ];
  const visible = await asPrincipal(
    db,
    { tenant: s.tenant, actor: s.decider, role: 'tenant_admin' },
    tx => tx<{ id: string }[]>`select id from membership_import_lists where id = any(${excluded})`
  );
  expect(visible).toHaveLength(excluded.length);
  const mine = reviewer(s.decider);
  const shown = await lists(mine);
  const ids = [...shown.pending, ...shown.history.map(item => item.listId)];
  await runSequentially(excluded, async listId => {
    expect(ids).not.toContain(listId);
    expect(await mine.review({ mode: 'load', entity: s.entity, listId })).toEqual({
      ok: false,
      code: 'forbidden',
    });
  });
  // The other delegate may review the first two, which proves the actor comparison excluded them.
  expect((await lists(reviewer(s.other))).pending).toEqual(
    expect.arrayContaining(excluded.slice(0, 2))
  );
}
