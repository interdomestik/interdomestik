import { randomUUID } from 'node:crypto';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { expect } from 'vitest';
import type { DisposableClient } from '../../../../database/src/disposable-client';
import { waitForLockWaiters } from '../../../../database/test/exchange-rates-lock.fixture';
import {
  insert,
  serial,
  type Scope as Seed,
} from '../../../../database/test/sponsor-seed.test-support';
import { asPrincipal, staffOf } from '../../../../database/test/wp09-import.fixture';
import {
  addActor,
  audit,
  directList,
  grant,
  insertTimedEvidence,
  seedImport,
} from '../../../../database/test/wp18-import.fixture';
import { prepareGroups, submissionMac } from '../evidence.server';
import { importMac } from '../mac.server';
import type { Scope } from '../protocol.server';
import { company, direct, sheet, synthetic } from './synthetic.test-support';

type Execute = typeof import('../commands.server').executeImport;
type Race = 'duplicate' | 'hidden' | 'last-seat';

async function prepareRace(db: DisposableClient, kind: Race) {
  const s = await seedImport(db);
  const { provider, companyPopulation } = synthetic({
    sponsor: s.sponsors,
    term: s.sponsor_terms,
    year: s.year,
  });
  const seat = kind === 'last-seat';
  companyPopulation(seat);
  if (seat) await db`update sponsor_contract_years set current_limit=1 where id=${s.year}`;
  const authority = mintTestTenantAuthority(s.tenant, {
    purpose: 'session',
    userId: s.staff,
    role: 'staff',
  });
  const scope: Scope = {
    tenant: s.tenant,
    entity: s.entity,
    actor: s.staff,
    authority,
    provider,
    role: 'staff',
    mac: importMac(s.tenant)!,
  };
  const q = {
    operation: 'submit',
    entity: s.entity,
    key: randomUUID(),
    bytes: sheet(seat ? company : direct),
  };
  return { s, scope, q, seat };
}

// One independent restricted SQL writer occupies the unique index entry before the
// Billing command starts. The observer must see the command waiting on that writer.
async function uploadRace(
  db: DisposableClient,
  observer: DisposableClient,
  execute: Execute,
  kind: Race
) {
  const { s, scope, q, seat } = await prepareRace(db, kind);
  const winner: Seed = { ...s };
  let winnerBytes = q.bytes;
  if (kind === 'hidden') {
    winner.staff = await addActor(db, s, 'staff');
    winner.submit = await grant(db, s, winner.staff, 'import', 'broker');
    winnerBytes = sheet(direct.replace('direct', 'broker'));
  } else if (seat) {
    winnerBytes = sheet(company.replace('two@', 'occupied@'));
  }
  const [group] = await prepareGroups(scope, winnerBytes, new Date());
  const file = scope.mac('file', winnerBytes);
  const key = kind === 'duplicate' ? q.key : randomUUID();
  const mac = submissionMac({ ...scope, actor: winner.staff }, key, file, [group], [null]);
  const { target, rows, digest } = group;
  let waiting: ReturnType<Execute> | undefined;
  const committed = await asPrincipal(db, staffOf(winner), async tx => {
    const [{ pid }] = await tx`select pg_backend_pid() as pid`;
    const { list, row, receipt } = await directList(
      tx,
      winner,
      {
        upload_key: key,
        digest,
        upload_fingerprint: file,
        source_key: target.source,
        sponsor_id: target.sponsor,
        origin: target.origin,
        term_id: target.term,
        contract_year_id: target.year,
        commercial_revision: target.revision,
      },
      { email_alias_key: rows[0].alias, contract_year_id: target.year, evidence_ref: rows[0].ref }
    );
    if (seat)
      await insert(tx, 'sponsor_contract_year_seats', {
        id: randomUUID(),
        tenant_id: s.tenant,
        legal_entity_id: s.entity,
        contract_year_id: s.year,
        import_row_id: row.id,
        slot: 1,
        year_current_limit: 1,
        reserved_at: list.submitted_at,
      });
    await insertTimedEvidence(tx, 'membership_import_receipts', {
      ...receipt,
      request_mac: mac,
      assignment_id: seat ? s.submitCompany : winner.submit,
    });
    await audit(tx, receipt);
    waiting = execute(scope.authority, scope.provider, q);
    await waitForLockWaiters(observer, pid, 1);
    return list.id;
  });
  const result = await waiting;
  if (kind === 'duplicate')
    expect(result).toMatchObject({
      ok: true,
      lists: [{ listId: committed, current: 'pending' }],
    });
  else expect(result).toEqual({ ok: false, code: 'conflict' });
  await serial(
    [
      'membership_import_lists',
      'membership_import_rows',
      'membership_import_receipts',
      'audit_log',
    ],
    async table => {
      expect(
        await observer`select id from ${observer(table)} where tenant_id=${s.tenant}`
      ).toHaveLength(1);
    }
  );
  expect(
    await observer`select slot from sponsor_contract_year_seats where tenant_id=${s.tenant}`
  ).toHaveLength(seat ? 1 : 0);
}

export async function uploadRaces(
  db: DisposableClient,
  observer: DisposableClient,
  execute: Execute
) {
  await serial(['duplicate', 'hidden', 'last-seat'] as const, kind =>
    uploadRace(db, observer, execute, kind)
  );
}
