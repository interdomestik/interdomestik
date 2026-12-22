import { randomUUID } from 'node:crypto';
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
import { addActor, grant, seedImport } from '../../../database/test/wp18-import.fixture';
import { portalCoverage } from './portal-coverage.test-support';
import { counts, session } from './portal-lane.test-support';
import { portalMatrix } from './portal-matrix.test-support';
import { portalOwnership } from './portal-ownership.test-support';
import { portalRecovery } from './portal-recovery.test-support';
import { portalReviewRaces } from './portal-review-races.test-support';
import { portalReview } from './portal-review.test-support';
import { uploadRaces } from './races.test-support';
import {
  company,
  direct,
  installClock,
  sheet,
  synthetic,
  vectorKey,
} from './synthetic.test-support';

// Lets one case end the Finance designation while the clock, the sheet and the grants stay valid.
const finance = vi.hoisted(() => ({ designationEnds: null as string | null }));
vi.mock('./fixture-facts.server', async importOriginal => {
  const original = await importOriginal<typeof import('./fixture-facts.server')>();
  const fixtureSource: typeof original.fixtureSource = (...facts) => {
    const source = original.fixtureSource(...facts);
    const validUntil = finance.designationEnds ?? source.designation.validUntil;
    return { ...source, designation: { ...source.designation, validUntil } };
  };
  return { ...original, fixtureSource };
});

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

beforeEach(() => {
  vi.stubEnv('MEMBER_IMPORT_HMAC_KEY_V1', vectorKey);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

it(
  'executes restricted Billing commands, reauthorizes waiters and rolls back every failed effect',
  { skip: process.env.BILLING_RLS_INTEGRATION !== '1', timeout: 1_800_000 },
  async () => {
    await withMigrationOwner('late', async (_owner, db, url, password) => {
      await installClock(db, runtime, decodeURIComponent(url.pathname.slice(1)));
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
                await portalRecovery(db, observer, portal, finance);
                await portalOwnership(db, observer, portal, commands);
                await portalCoverage(db, observer, portal);
                const review = await import('./review.server');
                await portalReview(db, observer, portal, review);
                await portalReviewRaces(db, observer, portal, review);
                await portalMatrix({ db, observer, staff: portal, review });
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
