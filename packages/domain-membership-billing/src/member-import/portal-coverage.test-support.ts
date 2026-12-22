import { randomUUID } from 'node:crypto';
import { expect } from 'vitest';
import type { DisposableClient } from '../../../database/src/disposable-client';
import { waitForLockWaiters } from '../../../database/test/exchange-rates-lock.fixture';
import { insert } from '../../../database/test/sponsor-seed.test-support';
import { asPrincipal, staffOf } from '../../../database/test/wp09-import.fixture';
import {
  audit,
  directList,
  grant,
  insertTimedEvidence,
} from '../../../database/test/wp18-import.fixture';
import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureEvidence, fixtureSheet } from './fixture.server';
import { importMac } from './mac.server';
import {
  BROKER,
  COMPANY,
  counts,
  DIRECT,
  LAST_SEAT,
  portalFixture,
  RIVAL,
  session,
  value,
  visibleLists,
  type Portal,
} from './portal-lane.test-support';

/** Hidden reservations, lost coverage while waiting and the last seat. */
export async function portalCoverage(
  db: DisposableClient,
  observer: DisposableClient,
  module: Portal
) {
  const { s, broker, rival, as, upload, prepare, fixture, live } = await portalFixture(db, module);
  const portal = as(s.staff);
  await grant(db, s, rival, 'import', 'direct');
  const hidden = { ok: false, code: 'import_unavailable' };
  const directOnly = () => as(rival).preview({ mode: 'new', ...upload(DIRECT) });
  expect(await directOnly()).toEqual(hidden);
  const first = await prepare(portal, upload(BROKER));
  value(await portal.submit({ ...first.retained, proof: first.proof, verified: true }));
  expect(await visibleLists(db, s, rival)).toEqual([]);
  expect(await directOnly()).toEqual(hidden);
  // One group outside the actor's assignments blocks the whole upload.
  expect(await as(rival).preview({ mode: 'new', ...upload(DIRECT, COMPANY) })).toMatchObject({
    ok: false,
  });

  /** An independent restricted writer holds the year lock, commits a claim, then lets go. */
  const race = async (rows: number[], claimed: number, during: () => Promise<unknown>) => {
    const { retained, proof } = await prepare(portal, upload(...rows));
    const before = await counts(observer);
    const scope = {
      tenant: s.tenant,
      entity: s.entity,
      actor: rival,
      role: 'staff' as const,
      authority: session(s, rival),
      provider: fixtureEvidence(fixture, live),
      mac: importMac(s.tenant)!,
    };
    const bytes = fixtureSheet(fixture, claimed);
    const [group] = await prepareGroups(scope, bytes, new Date());
    const file = scope.mac('file', bytes);
    const key = randomUUID();
    const winner = { ...s, staff: rival };
    let waiting: ReturnType<typeof portal.submit> | undefined;
    await asPrincipal(db, staffOf(winner), async tx => {
      const [{ pid }] = await tx`select pg_backend_pid() as pid`;
      const lock = JSON.stringify(['wp18', s.tenant, 'year', s.year]);
      await tx`select pg_advisory_xact_lock(hashtextextended(${lock}, 0))`;
      const { list, row, receipt } = await directList(
        tx,
        winner,
        {
          upload_key: key,
          digest: group.digest,
          upload_fingerprint: file,
          source_key: null,
          origin: 'prior_paid_company',
          sponsor_id: s.sponsors,
          term_id: s.sponsor_terms,
          contract_year_id: s.year,
          commercial_revision: 1,
        },
        {
          email_alias_key: group.rows[0].alias,
          contract_year_id: s.year,
          evidence_ref: group.rows[0].ref,
        }
      );
      const [{ slot, limit }] = await tx`select y.current_limit as limit,
        (select count(*)::int + 1 from sponsor_contract_year_seats where contract_year_id=y.id) as slot
        from sponsor_contract_years y where y.id=${s.year}`;
      await insert(tx, 'sponsor_contract_year_seats', {
        id: randomUUID(),
        tenant_id: s.tenant,
        legal_entity_id: s.entity,
        contract_year_id: s.year,
        import_row_id: row.id,
        slot,
        year_current_limit: limit,
        reserved_at: list.submitted_at,
      });
      await insertTimedEvidence(tx, 'membership_import_receipts', {
        ...receipt,
        request_mac: submissionMac(scope, key, file, [group], [null]),
        assignment_id: rivalCompany,
      });
      await audit(tx, receipt);
      waiting = portal.submit({ ...retained, proof, verified: true });
      await waitForLockWaiters(observer, pid, 1);
      await during();
    });
    const result = await waiting;
    const after = await counts(observer);
    for (const name of ['lists', 'rows', 'seats', 'receipts', 'audits'])
      expect(Number(after[name]) - Number(before[name]), name).toBe(1);
    return result;
  };
  const rivalCompany = await grant(db, s, rival, 'import', null);

  // Losing coverage while waiting refuses the whole mixed upload, including its direct group.
  expect(
    await race(
      [DIRECT, COMPANY],
      RIVAL,
      () =>
        observer`update membership_import_assignments set revoked_at=now(),revoked_by=${s.user}
        where id=${broker}`
    )
  ).toEqual(hidden);
  await grant(db, s, s.staff, 'import', 'broker');
  await db`update sponsor_contract_years set current_limit=2 where id=${s.year}`;
  expect(await race([COMPANY], LAST_SEAT, () => Promise.resolve())).toEqual({
    ok: false,
    code: 'conflict',
  });
}
