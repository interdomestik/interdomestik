import { randomUUID } from 'node:crypto';
import { mintTestTenantAuthority } from '@interdomestik/database/testing/tenant-authority';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import {
  withDisposableClient,
  type DisposableClient,
} from '../../../database/src/disposable-client';
import {
  injectClients,
  observedPair,
  resetClients,
} from '../../../database/test/pool-proof.fixture';
import { waitForLockWaiters } from '../../../database/test/exchange-rates-lock.fixture';
import {
  credential,
  runtime,
  withMigrationOwner,
} from '../../../database/test/runtime-grants-fixture';
import type { Scope } from '../../../database/test/sponsor-seed.test-support';
import { insert } from '../../../database/test/sponsor-seed.test-support';
import { asPrincipal, staffOf } from '../../../database/test/wp09-import.fixture';
import {
  addActor,
  audit,
  directList,
  grant,
  insertTimedEvidence,
  seedImport,
} from '../../../database/test/wp18-import.fixture';
import { skopjeDate } from '../port/calendar';
import { prepareGroups, submissionMac } from './evidence.server';
import { fixtureEvidence, fixtureSheet, importFixture, type ImportFixture } from './fixture.server';
import { importMac } from './mac.server';
import { uploadRaces } from './races.test-support';
import type { StaffImportPreview, StaffImportResult } from './staff.server';
import { company, direct, sheet, synthetic, vectorKey } from './synthetic.test-support';

const session = (s: Scope, userId = s.staff, role = 'staff') =>
  mintTestTenantAuthority(s.tenant, { purpose: 'session', userId, role });
function context(s: Scope) {
  const data = synthetic({ sponsor: s.sponsors, term: s.sponsor_terms, year: s.year });
  const staff = session(s);
  const admin = session(s, s.decider, 'tenant_admin');
  const entity = s.entity;
  const request = (...rows: string[]) => ({
    entity,
    operation: 'submit',
    key: randomUUID(),
    bytes: sheet(...rows),
  });
  return { ...data, staff, admin, entity, request };
}

type Commands = typeof import('./commands.server');
type Result = Awaited<ReturnType<Commands['executeImport']>>;
function success(result: Result) {
  expect(result.ok).toBe(true);
  if (!result.ok) throw new Error(result.code);
  return result.lists;
}
function approve(entity: string, row: { listId: string; digest: string }) {
  return {
    entity,
    operation: 'decide',
    key: randomUUID(),
    listId: row.listId,
    digest: row.digest,
    choice: 'approved',
  };
}

async function counts(db: DisposableClient) {
  const [result] = await db`select
    (select count(*) from membership_import_lists) as lists,
    (select count(*) from membership_import_lists where decision is not null) as decided,
    (select count(*) from membership_import_rows) as rows,
    (select count(*) from sponsor_contract_year_seats) as seats,
    (select count(*) from membership_import_receipts) as receipts,
    (select count(*) from membership_prior_paid_list_revisions) as revisions,
    (select count(*) from audit_log) as audits,
    (select count(*) from membership_periods) as periods,
    (select count(*) from "user") as users,
    (select count(*) from sponsor_mail_outbox) as mail`;
  return result;
}

async function mixed(
  db: DisposableClient,
  s: Scope,
  { executeImport, lookupImportOutcome }: Commands
) {
  const { provider, reviews, staff, admin, entity, request, companyPopulation } = context(s);
  const q = request(direct, company);
  companyPopulation(true);
  const initial = await counts(db);
  const original = success(await executeImport(staff, provider, q));
  expect(original).toHaveLength(2);
  const [individual, employer] = original;
  reviews.set(individual.listId, sheet(direct));
  const yes = approve(entity, individual);
  const no = { ...approve(entity, employer), choice: 'rejected', reason: 'duplicate' };
  const refuse = async (token: typeof staff, input: unknown) => {
    expect(await executeImport(token, provider, input)).toMatchObject({ ok: false });
  };
  const other = await addActor(db, s, 'staff');
  await refuse(session(s, other), q);
  await grant(db, s, other, 'import', 'direct');
  await grant(db, s, other, 'import', null);
  await refuse(session(s, other), q);
  await refuse(admin, q);
  await refuse(staff, yes);
  await refuse(session(s, s.user, 'tenant_admin'), yes);
  await refuse(admin, { ...yes, digest: 'a'.repeat(64) });
  await refuse(admin, { ...yes, entity: randomUUID() });
  await refuse(staff, { ...q, bytes: sheet(company, direct) });
  await refuse(staff, request(company, direct));
  await refuse(staff, request(direct));
  await refuse(staff, { ...q, bytes: sheet(direct.replace('UNA', 'una'), company) });
  companyPopulation(false);
  reviews.set(individual.listId, sheet(direct.replace('proof-a', 'changed')));
  await refuse(admin, yes);
  reviews.set(individual.listId, sheet(direct));
  const approved = success(await executeImport(admin, provider, yes));
  expect(approved[0].current).toBe('approved');
  expect(success(await executeImport(admin, provider, no))[0].current).toBe('rejected');
  const effects = await counts(db);
  expect(effects).toMatchObject({ periods: initial.periods, mail: initial.mail });
  expect(Number(effects.users)).toBe(Number(initial.users) + 1);
  expect(Number(effects.seats)).toBe(Number(initial.seats) + 1);
  expect(Number(effects.audits)).toBe(Number(initial.audits) + 4);
  expect(Number(effects.revisions)).toBe(Number(initial.revisions) + 1);
  expect(success(await executeImport(admin, provider, yes))).toEqual(approved);
  await refuse(admin, { ...yes, key: randomUUID() });
  await refuse(admin, { ...no, reason: 'proof_invalid' });
  await refuse(session(s, s.other, 'tenant_admin'), yes);
  const restart = context(s);
  restart.companyPopulation(true);
  const recovered = success(await lookupImportOutcome(restart.staff, restart.provider, q));
  expect(recovered.map(r => [r.recorded, r.current])).toEqual([
    ['submitted', 'approved'],
    ['submitted', 'rejected'],
  ]);
  expect(success(await executeImport(staff, provider, { ...q, key: randomUUID() }))).toEqual(
    recovered
  );
  expect(await counts(db)).toEqual(effects);
  const audits =
    await db`select metadata from audit_log where tenant_id=${s.tenant} and action like 'member_import.%'`;
  expect(audits).toHaveLength(4);
  for (const audit of audits)
    expect(Object.keys(audit.metadata).sort((a, b) => Number(a > b) - Number(a < b))).toEqual([
      'count',
      'legalEntityId',
      'reason',
    ]);
  expect(JSON.stringify([recovered, audits])).not.toMatch(
    /example\.test|proof-a|fixture-agreement|request_mac|fingerprint/iu
  );
  await db`insert into membership_prior_paid_list_revisions
    (tenant_id,legal_entity_id,list_id,origin,digest,revision,event_kind,predecessor_revision,actor_user_id,occurred_at,reason_code)
    select tenant_id,legal_entity_id,list_id,origin,digest,2,'revoked',1,actor_user_id,clock_timestamp(),'withdrawn'
    from membership_prior_paid_list_revisions where list_id=${individual.listId}`;
  expect(success(await lookupImportOutcome(staff, provider, q))[0]).toMatchObject({
    recorded: 'submitted',
    current: 'revoked',
  });
}

async function revokeWhileWaiting(
  db: DisposableClient,
  observer: DisposableClient,
  s: Scope,
  { executeImport }: Commands
) {
  const { provider, staff, admin, entity, request, reviews } = context(s);
  const [row] = success(await executeImport(staff, provider, request(direct)));
  reviews.set(row.listId, sheet(direct));
  const input = approve(entity, row);
  for (const change of ['role', 'revoke', 'expiry']) {
    let pending: Promise<Result> | undefined;
    await db.begin(async tx => {
      const [{ pid }] =
        await tx`select pg_backend_pid() as pid from membership_import_lists where id=${row.listId} for update`;
      pending = executeImport(admin, provider, input);
      await waitForLockWaiters(observer, pid, 1);
      if (change === 'role') await observer`update "user" set role='staff' where id=${s.decider}`;
      if (change === 'revoke')
        await observer`update membership_import_assignments set revoked_at=now(),revoked_by=${s.user} where id=${s.decide}`;
      if (change === 'expiry')
        await observer`select pg_sleep(greatest(0,extract(epoch from valid_until-clock_timestamp()))) from membership_import_assignments where id=${s.decide}`;
    });
    expect(await pending).toMatchObject({ ok: false });
    const [current] =
      await observer`select decision from membership_import_lists where id=${row.listId}`;
    expect(current.decision).toBeNull();
    if (change === 'role')
      await observer`update "user" set role='tenant_admin' where id=${s.decider}`;
    if (change === 'revoke') {
      const [{ until }] =
        await observer`select (clock_timestamp()+interval '2 seconds')::text as until`;
      s.decide = await grant(observer, s, s.decider, 'decision', 'direct', { valid_until: until });
    }
  }
}

async function failures(
  db: DisposableClient,
  observer: DisposableClient,
  s: Scope,
  { executeImport }: Commands
) {
  const { provider, reviews, staff, admin, entity, request, companyPopulation } = context(s);
  const [pending] = success(await executeImport(staff, provider, request(direct)));
  reviews.set(pending.listId, sheet(direct));
  const decision = approve(entity, pending);
  const mixedRequest = request(direct.replace('UNA@', 'another@'), company);
  await db`create function public.fail_import_evidence() returns trigger language plpgsql as $$
    begin raise check_violation using message='synthetic failure'; end $$`;
  for (const [relation, condition, deciding, deferred] of [
    ['membership_import_rows', "new.origin='prior_paid_company'", false, false],
    ['sponsor_contract_year_seats', 'true', false, false],
    ['membership_import_receipts', "new.origin='prior_paid_company'", false, false],
    ['membership_prior_paid_list_revisions', 'true', true, false],
    ['audit_log', "new.action='member_import.approved'", true, false],
    ['membership_import_receipts', "new.operation='decide'", true, true],
    ['membership_import_receipts', "new.operation='submit'", false, true],
  ] as const) {
    companyPopulation(!deciding);
    const before = await counts(observer);
    await db.unsafe(`create constraint trigger wp18_injected_failure after insert on public.${relation}
      ${deferred ? 'deferrable initially deferred' : ''} for each row when (${condition})
      execute function public.fail_import_evidence()`);
    try {
      const result = await executeImport(
        deciding ? admin : staff,
        provider,
        deciding ? decision : mixedRequest
      );
      expect(result).toEqual({ ok: false, code: 'conflict' });
      expect(await counts(observer)).toEqual(before);
      expect(
        await observer`select id from membership_import_lists where id=${pending.listId} and decision is null`
      ).toHaveLength(1);
    } finally {
      await db.unsafe(`drop trigger wp18_injected_failure on public.${relation}`);
    }
  }
  companyPopulation(true);
  expect(success(await executeImport(staff, provider, mixedRequest))).toHaveLength(2);
  companyPopulation(false);
  expect(success(await executeImport(admin, provider, decision))).toHaveLength(1);
}

type Portal = typeof import('./staff.server');
const [DIRECT, FINAL_DAY, SPARE_DIRECT, LATER_DIRECT, BROKER] = [0, 1, 2, 3, 4];
const [COMPANY, RIVAL, LAST_SEAT] = [6, 7, 8];

/**
 * S2a and the portal read the unqualified `statement_timestamp()`. The disposable database puts a
 * shiftable copy first on the runtime login's search path, so a test moves the clock that both
 * read. Policies and constraints keep the real PostgreSQL clock.
 */
async function installClock(db: DisposableClient, database: string) {
  await db`create schema wp18_clock`;
  await db`create table wp18_clock.shift (by interval not null)`;
  await db`insert into wp18_clock.shift values ('0')`;
  await db.unsafe(`create function wp18_clock.statement_timestamp() returns timestamptz
    language sql stable as $$ select pg_catalog.statement_timestamp() + by from wp18_clock.shift $$`);
  await db`grant usage on schema wp18_clock to ${db(runtime)}`;
  await db`grant select on wp18_clock.shift to ${db(runtime)}`;
  await db`grant execute on function wp18_clock.statement_timestamp() to ${db(runtime)}`;
  await db`alter role ${db(runtime)} in database ${db(database)}
    set search_path = wp18_clock, pg_catalog, public`;
}
async function atClock<T>(db: DisposableClient, by: string, work: () => Promise<T>) {
  await db`update wp18_clock.shift set by=${by}::text::interval`;
  try {
    return await work();
  } finally {
    await db`update wp18_clock.shift set by='0'`;
  }
}

function value<T>(result: StaffImportResult<T>): T {
  if (!result.ok) throw new Error(result.code);
  return result.value;
}
function eligible(result: StaffImportResult<StaffImportPreview>) {
  const preview = value(result);
  if (preview.status !== 'eligible') throw new Error(preview.status);
  return preview;
}

async function portalFixture(db: DisposableClient, { staffImportPortal }: Portal) {
  const s = await seedImport(db);
  const broker = await grant(db, s, s.staff, 'import', 'broker');
  const peer = await addActor(db, s, 'staff');
  const rival = await addActor(db, s, 'staff');
  for (const source of ['direct', 'broker', null]) await grant(db, s, peer, 'import', source);
  const base = importFixture({
    tenant: s.tenant,
    entity: s.entity,
    sponsor: s.sponsors,
    term: s.sponsor_terms,
    year: s.year,
    agreement: 'fixture-agreement',
    writers: [s.staff, peer, rival],
  });
  const today = skopjeDate(new Date());
  const fixture: ImportFixture = {
    ...base,
    rows: base.rows.map((item, index) =>
      index === FINAL_DAY ? { ...item, row: { ...item.row, paid_through_date: today } } : item
    ),
  };
  const { live } = synthetic().provider;
  const as = (actor: string, sessionId = `session-${actor}`) =>
    staffImportPortal({ authority: session(s, actor), session: sessionId, live }, fixture);
  const upload = (...rows: number[]) => ({
    entity: s.entity,
    bytes: fixtureSheet(fixture, ...rows),
    predecessor: null as string | null,
  });
  const prepare = async (portal: ReturnType<typeof as>, input: ReturnType<typeof upload>) => {
    const { key, intent, proof } = eligible(await portal.preview({ mode: 'new', ...input }));
    return { retained: { ...input, key, intent }, proof };
  };
  return { s, fixture, live, broker, peer, rival, as, upload, prepare };
}

/** The list is visible to this principal under list RLS alone, so a denial proves another filter. */
function visibleLists(db: DisposableClient, s: Scope, actor: string) {
  return asPrincipal(db, { tenant: s.tenant, actor, role: 'staff' }, async tx => {
    const rows = await tx<{ id: string }[]>`select id from membership_import_lists order by id`;
    return rows.map(row => row.id);
  });
}

async function portalRecovery(db: DisposableClient, observer: DisposableClient, module: Portal) {
  const { s, as, upload, prepare } = await portalFixture(db, module);
  const portal = as(s.staff);
  const before = await counts(observer);
  const { retained, proof } = await prepare(portal, upload(FINAL_DAY, COMPANY));
  expect(await counts(observer)).toEqual(before);
  expect(value(await portal.outcome(retained))).toEqual({ status: 'unknown' });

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
  // Business evidence that ends separately keeps the same recorded answer.
  await db`update sponsor_contract_years set current_limit=1 where id=${s.year}`;
  await recover();
  await db`update sponsor_contract_years set current_limit=10 where id=${s.year}`;

  for (const changed of [
    { ...retained, ...upload(FINAL_DAY, RIVAL) },
    { ...retained, ...upload(COMPANY, FINAL_DAY) },
    { ...retained, predecessor: committed.lists[0].listId },
    { ...retained, key: randomUUID() },
  ])
    expect(await portal.outcome(changed)).toEqual({ ok: false, code: 'conflict' });
  expect(await as(s.staff, 'another-session').outcome(retained)).toMatchObject({
    code: 'conflict',
  });
  expect(await counts(observer)).toEqual(effects);

  // An uncommitted attempt expires, is renewed under its key and commits exactly once.
  const late = await prepare(portal, upload(DIRECT));
  await atClock(db, '11 minutes', async () => {
    expect(await portal.submit({ ...late.retained, proof: late.proof, verified: true })).toEqual({
      ok: false,
      code: 'stale',
    });
    expect(await counts(observer)).toEqual(effects);
  });
  const renewed = eligible(await portal.preview({ mode: 'renew', ...late.retained }));
  expect(renewed.key).toBe(late.retained.key);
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
  expect(value(await portal.outcome(two.retained))).toEqual({ status: 'unknown' });
}

async function portalOwnership(
  db: DisposableClient,
  observer: DisposableClient,
  module: Portal,
  { executeImport }: Commands
) {
  const { s, peer, as, upload, prepare, fixture, live } = await portalFixture(db, module);
  const [mine, theirs] = [as(s.staff), as(peer)];
  const send = async (portal: typeof mine, input: ReturnType<typeof upload>) => {
    const { retained, proof } = await prepare(portal, input);
    const { lists } = value(await portal.submit({ ...retained, proof, verified: true }));
    return { retained, listId: lists[0].listId };
  };
  const pending = await send(mine, upload(BROKER));
  const refused = await send(mine, upload(DIRECT));
  const [{ digest }] =
    await observer`select digest from membership_import_lists where id=${refused.listId}`;
  success(
    await executeImport(session(s, s.decider, 'tenant_admin'), fixtureEvidence(fixture, live), {
      entity: s.entity,
      operation: 'decide',
      key: randomUUID(),
      listId: refused.listId,
      digest,
      choice: 'rejected',
      reason: 'proof_invalid',
    })
  );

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
  expect(await as(peer, `session-${s.staff}`).outcome(pending.retained)).toMatchObject({
    code: 'conflict',
  });
  const correction = { ...upload(SPARE_DIRECT), predecessor: refused.listId };
  const steady = await counts(observer);
  for (const [portal, input] of [
    [theirs, correction],
    [mine, { ...correction, predecessor: randomUUID() }],
    [mine, { ...correction, predecessor: pending.listId }],
  ] as const)
    expect(await portal.preview({ mode: 'new', ...input })).toEqual({
      ok: false,
      code: 'forbidden',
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

  await db`update membership_import_assignments set revoked_at=now(),revoked_by=${s.user}
    where id=${s.submit}`;
  await grant(db, s, s.staff, 'import', 'direct');
  expect(await visibleLists(db, s, s.staff)).toContain(corrected.listId);
  expect(value(await mine.list({ page: 1 })).submissions.map(item => item.listId)).toEqual([
    pending.listId,
  ]);
  expect(value(await mine.outcome(corrected.retained))).toEqual({ status: 'unknown' });
  expect(await mine.preview({ mode: 'renew', ...corrected.retained })).toMatchObject({ ok: false });
  await send(mine, upload(LATER_DIRECT));
}

async function portalCoverage(db: DisposableClient, observer: DisposableClient, module: Portal) {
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

beforeEach(() => {
  vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', vectorKey);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it(
  'executes restricted Billing commands, reauthorizes waiters and rolls back every failed effect',
  { skip: process.env.BILLING_RLS_INTEGRATION !== '1', timeout: 240000 },
  async () => {
    await withMigrationOwner('late', async (_owner, db, url, password) => {
      await installClock(db, decodeURIComponent(url.pathname.slice(1)));
      await withDisposableClient(
        credential(url, runtime, password),
        { applicationName: 'wp18_commands' },
        async login => {
          const [{ database }] = await db`select current_database() as database`;
          const previous = process.env.DB_RLS_ROLE;
          injectClients(db, login, runtime, database);
          delete process.env.DB_RLS_ROLE;
          try {
            await import('@interdomestik/database/free-start-drafts');
            await observedPair();
            const commands = await import('./commands.server');
            await mixed(db, await seedImport(db), commands);
            await withDisposableClient(
              url.href,
              { applicationName: 'wp18_fresh_observer' },
              async observer => {
                await revokeWhileWaiting(db, observer, await seedImport(db), commands);
                await failures(db, observer, await seedImport(db), commands);
                await uploadRaces(db, observer, commands.executeImport);
                const portal = await import('./staff.server');
                await portalRecovery(db, observer, portal);
                await portalOwnership(db, observer, portal, commands);
                await portalCoverage(db, observer, portal);
              }
            );
          } finally {
            await resetClients();
            if (previous !== undefined) process.env.DB_RLS_ROLE = previous;
          }
        }
      );
    });
  }
);
