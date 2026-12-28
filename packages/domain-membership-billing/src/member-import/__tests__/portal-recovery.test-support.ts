import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { runSequentially } from '../../../../database/test/in-order';
import {
  COMPANY,
  counts,
  DIRECT,
  eligible,
  FINAL_DAY,
  LATER_DIRECT,
  portalFixture,
  RIVAL,
  value,
  type Portal,
} from './portal-lane.test-support';
import { atClock } from './synthetic.test-support';

/** Receipt-first recovery, expiry and exactly one effect under the restricted login. */
export async function portalRecovery(
  db: DisposableClient,
  observer: DisposableClient,
  module: Portal,
  /** The end of the Finance designation behind every fixture row; null keeps the registered one. */
  finance: { designationEnds: string | null }
) {
  const { s, as: actAs, upload, prepare } = await portalFixture(db, module);
  const portal = actAs(s.staff);
  const before = await counts(observer);
  const { retained, proof } = await prepare(portal, upload(FINAL_DAY, COMPANY));
  expect(await counts(observer)).toEqual(before);
  expect(value(await portal.outcome(retained))).toEqual({
    status: 'unknown',
    viewer: expect.any(String),
  });

  const committed = value(await portal.submit({ ...retained, proof, verified: true }));
  expect(committed).toMatchObject({ status: 'recorded' });
  expect(committed.lists.map(list => [list.recorded, list.current])).toEqual([
    ['submitted', 'pending'],
    ['submitted', 'pending'],
  ]);
  const effects = await counts(observer);
  for (const [name, added] of [
    ['lists', 2],
    ['rows', 2],
    ['seats', 1],
    ['receipts', 2],
    ['audits', 2],
    ['revisions', 0],
    ['periods', 0],
    ['mail', 0],
    ['users', 0],
  ] as const)
    expect(Number(effects[name]) - Number(before[name]), name).toBe(added);

  const recover = async () => {
    expect(value(await portal.outcome(retained))).toEqual(committed);
    expect(value(await portal.preview({ mode: 'renew', ...retained }))).toEqual(committed);
    expect(value(await portal.submit({ ...retained, proof, verified: true }))).toEqual(committed);
    expect(await counts(observer)).toEqual(effects);
  };
  await recover();
  // The committed sheet was on its last paid-through day. A new upload of it now fails.
  await atClock(db, '1 day', async () => {
    await recover();
    expect(value(await portal.preview({ mode: 'new', ...upload(FINAL_DAY) }))).toMatchObject({
      status: 'format',
      preview: { lines: [{ issues: [{ code: 'expired' }] }] },
    });
  });
  // The Finance designation ends while the sheet is still valid. A new upload fails, recovery holds.
  finance.designationEnds = '2020-06-01T00:00:00Z';
  try {
    expect(await portal.preview({ mode: 'new', ...upload(DIRECT) })).toEqual({
      ok: false,
      code: 'conflict',
    });
    await recover();
  } finally {
    finance.designationEnds = null;
  }
  // A lower seat limit keeps the same recorded answer too.
  await db`update sponsor_contract_years set current_limit=1 where id=${s.year}`;
  await recover();
  await db`update sponsor_contract_years set current_limit=10 where id=${s.year}`;

  const requests = [
    { ...retained, ...upload(FINAL_DAY, RIVAL) },
    { ...retained, ...upload(COMPANY, FINAL_DAY) },
    { ...retained, predecessor: committed.lists[0].listId },
    { ...retained, key: randomUUID() },
  ];
  await runSequentially(requests, async changed => {
    expect(await portal.outcome(changed)).toEqual({ ok: false, code: 'conflict' });
  });
  expect(await actAs(s.staff, 'another-session').outcome(retained)).toMatchObject({
    code: 'conflict',
  });
  expect(await counts(observer)).toEqual(effects);

  // An uncommitted attempt expires, is renewed under its key and commits exactly once.
  // It was checked eleven minutes ago, so its proof stays expired through renewal and confirmation.
  const late = await atClock(db, '-11 minutes', () => prepare(portal, upload(DIRECT)));
  const expired = { ...late.retained, proof: late.proof, verified: true };
  expect(await portal.submit(expired)).toEqual({ ok: false, code: 'stale' });
  const renewed = eligible(await portal.preview({ mode: 'renew', ...late.retained }));
  expect(renewed.key).toBe(late.retained.key);
  expect(await portal.submit(expired)).toEqual({ ok: false, code: 'stale' });
  expect(await counts(observer)).toEqual(effects);
  const again = { ...late.retained, proof: renewed.proof, verified: true };
  const first = value(await portal.submit(again));
  expect(value(await portal.submit(again))).toEqual(first);
  const [{ n }] = await observer`select count(*)::int as n from membership_import_receipts
    where tenant_id=${s.tenant} and operation_key=${late.retained.key}`;
  expect(n).toBe(1);

  // Two keys for one content: the second learns of the earlier upload and records nothing.
  const [one, two] = [
    await prepare(portal, upload(LATER_DIRECT)),
    await prepare(portal, upload(LATER_DIRECT)),
  ];
  value(await portal.submit({ ...one.retained, proof: one.proof, verified: true }));
  expect(
    value(await portal.submit({ ...two.retained, proof: two.proof, verified: true }))
  ).toMatchObject({ status: 'existing_upload' });
  expect(value(await portal.outcome(two.retained))).toEqual({
    status: 'unknown',
    viewer: expect.any(String),
  });
}
