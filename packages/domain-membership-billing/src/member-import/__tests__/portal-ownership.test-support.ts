import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { runSequentially } from '../../../../database/test/in-order';
import { grant } from '../../../../database/test/wp18-import.fixture';
import { fixtureEvidence } from '../fixture.server';
import {
  BROKER,
  counts,
  DIRECT,
  FINAL_DAY,
  LATER_DIRECT,
  portalFixture,
  session,
  SPARE_BROKER,
  SPARE_DIRECT,
  value,
  visibleLists,
  type Portal,
} from './portal-lane.test-support';

/** Own history, predecessors and replaced assignments. Peers see the lists and no receipt. */
export async function portalOwnership(
  db: DisposableClient,
  observer: DisposableClient,
  module: Portal,
  { executeImport }: Pick<typeof import('../commands.server'), 'executeImport'>
) {
  const {
    s,
    broker,
    peer,
    as: actAs,
    upload,
    prepare,
    fixture,
    live,
  } = await portalFixture(db, module);
  const [mine, theirs] = [actAs(s.staff), actAs(peer)];
  const send = async (portal: typeof mine, input: ReturnType<typeof upload>) => {
    const { retained, proof } = await prepare(portal, input);
    const { lists } = value(await portal.submit({ ...retained, proof, verified: true }));
    return { retained, listId: lists[0].listId };
  };
  const reject = async (listId: string) => {
    const [{ digest }] =
      await observer`select digest from membership_import_lists where id=${listId}`;
    const decided = await executeImport(
      session(s, s.decider, 'tenant_admin'),
      fixtureEvidence(fixture, live),
      {
        entity: s.entity,
        operation: 'decide',
        key: randomUUID(),
        listId,
        digest,
        choice: 'rejected',
        reason: 'proof_invalid',
      }
    );
    expect(decided).toMatchObject({ ok: true, lists: [{ current: 'rejected' }] });
  };
  const replaceAssignment = async (id: string, source: string) => {
    await observer`update membership_import_assignments set revoked_at=now(),revoked_by=${s.user}
      where id=${id}`;
    await grant(observer, s, s.staff, 'import', source);
  };
  const pending = await send(mine, upload(BROKER));
  const refused = await send(mine, upload(DIRECT));
  await reject(refused.listId);

  const own = value(await mine.list({ page: 1 }));
  expect(own.entities).toEqual(fixture.entities);
  expect(own.submissions).toHaveLength(2);
  expect(own.submissions.find(item => item.listId === refused.listId)).toMatchObject({
    recorded: 'submitted',
    current: 'rejected',
    correctable: true,
  });
  expect(JSON.stringify(own)).not.toMatch(/assignment|digest|fingerprint|example\.test/iu);

  // The peer holds the same live targets and sees both lists, but none of the actor's receipts.
  expect(await visibleLists(db, s, peer)).toEqual(
    [pending.listId, refused.listId].sort((a, b) => Number(a > b) - Number(a < b))
  );
  expect(value(await theirs.list({ page: 1 })).submissions).toEqual([]);
  expect(await actAs(peer, `session-${s.staff}`).outcome(pending.retained)).toMatchObject({
    code: 'conflict',
  });
  const correction = { ...upload(SPARE_DIRECT), predecessor: refused.listId };
  const steady = await counts(observer);
  const refusals = [
    [theirs, correction],
    [mine, { ...correction, predecessor: randomUUID() }],
    [mine, { ...correction, predecessor: pending.listId }],
    // Content that was already uploaded does not excuse an invalid predecessor.
    [mine, { ...upload(BROKER), predecessor: pending.listId }],
    [mine, { ...upload(BROKER), predecessor: randomUUID() }],
  ] as const;
  await runSequentially(refusals, async ([portal, input]) => {
    const answer = await portal.preview({ mode: 'new', ...input });
    expect(answer).toEqual({ ok: false, code: 'forbidden' });
  });
  expect(await counts(observer)).toEqual(steady);

  const corrected = await send(mine, correction);
  const [link] = await observer`select previous_list_id as previous from membership_import_receipts
    where list_id=${corrected.listId}`;
  expect(link.previous).toBe(refused.listId);
  // A rejected list stays terminal, keeps its claims and has one successor.
  expect(
    value(await mine.list({ page: 1 })).submissions.find(item => item.listId === refused.listId)
  ).toMatchObject({ current: 'rejected', correctable: false });
  expect(
    await mine.preview({ mode: 'new', ...upload(LATER_DIRECT), predecessor: refused.listId })
  ).toMatchObject({ code: 'forbidden' });

  // A second key for the recorded correction still learns of it, although it used the predecessor.
  expect(value(await mine.preview({ mode: 'new', ...correction }))).toMatchObject({
    status: 'existing_upload',
    lists: [{ listId: corrected.listId }],
  });

  // A rejected list that nobody replaced is a valid predecessor until its assignment is replaced.
  const unused = await send(mine, upload(FINAL_DAY));
  await reject(unused.listId);
  const successor = { mode: 'new', ...upload(LATER_DIRECT), predecessor: unused.listId };
  expect(value(await mine.preview(successor))).toMatchObject({ status: 'eligible' });
  await replaceAssignment(s.submit, 'direct');
  expect(await mine.preview(successor)).toEqual({ ok: false, code: 'forbidden' });
  expect(await visibleLists(db, s, s.staff)).toContain(corrected.listId);
  expect(value(await mine.list({ page: 1 })).submissions.map(item => item.listId)).toEqual([
    pending.listId,
  ]);
  expect(value(await mine.outcome(corrected.retained))).toEqual({
    status: 'unknown',
    viewer: expect.any(String),
  });
  expect(await mine.preview({ mode: 'renew', ...corrected.retained })).toMatchObject({ ok: false });
  await send(mine, upload(LATER_DIRECT));

  // The assignment is replaced after the commit and before the receipt is read. The list is this
  // key's own, so the answer is unknown and never an earlier upload.
  const late = await prepare(mine, upload(SPARE_BROKER));
  let replaced = false;
  const interrupted = module.staffImportPortal(
    {
      authority: session(s),
      session: `session-${s.staff}`,
      async live(authority) {
        const committed = await observer`select 1 from membership_import_lists
          where upload_key=${late.retained.key}`;
        if (committed.length > 0 && !replaced) {
          replaced = true;
          await replaceAssignment(broker, 'broker');
        }
        return live(authority);
      },
    },
    fixture
  );
  const attempt = { ...late.retained, proof: late.proof, verified: true };
  const unknown = { ok: false, code: 'unknown' };
  expect(await interrupted.submit(attempt)).toEqual(unknown);
  expect(replaced).toBe(true);
  const settled = await counts(observer);
  expect(await mine.submit(attempt)).toEqual(unknown);
  expect(await mine.preview({ mode: 'renew', ...late.retained })).toEqual(unknown);
  expect(await counts(observer)).toEqual(settled);
}
