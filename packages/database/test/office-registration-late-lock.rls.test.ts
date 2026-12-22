import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { withDisposableClient } from '../src/disposable-client';
import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
import { ids, withK1Login } from './k1-role-writer.fixture';
import { proveIssueDeadline, proveRevokeRequester } from './office-issuer-late-lock.fixture';
import {
  advanceTo,
  approveIdentityClass,
  attestOperators,
  fulfillmentEffects,
  issueScope,
  office,
  officeCast,
  officeCommand,
  seedOffice,
  skopjeDay,
  withOfficeLogin,
} from './office-registration.fixture';
import {
  proveLostSubmitResponse,
  proveResubmitAuditWait,
  proveSubmitAliasWait,
} from './office-submit-late-lock.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));
const none = {
  journal: 0,
  approvals: 0,
  consumed: 0,
  profiles: 0,
  fences: 0,
  periods: 0,
  bound: 0,
  audits: 0,
  receipts: 0,
};
const decisionDay = `(clock_timestamp() AT TIME ZONE 'Europe/Skopje')::date`;

type Observer = Parameters<Parameters<typeof withDisposableClient>[2]>[0];

/** Holds `lockSql` on a separate connection while `contend` waits on it, runs `during`, releases. */
async function whileHeld(
  observer: Observer,
  lockSql: (tx: Observer) => Promise<unknown>,
  contend: () => Promise<unknown>,
  during: () => Promise<unknown>
) {
  const held = signal();
  const release = signal();
  let holderPid = 0;
  const holder = observer.begin(async tx => {
    holderPid = (await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]?.pid ?? 0;
    await lockSql(tx as unknown as Observer);
    held.resolve();
    await release.promise;
  });
  await held.promise;
  // then() starts the lazy postgres.js query; the outcome is inspected after release.
  const outcome = contend().then(
    value => ({ value }),
    (error: unknown) => ({ error: error as { code?: string; message?: string } })
  );
  await waitForLockWaiters(observer, holderPid, 1);
  await during();
  release.resolve();
  await holder;
  return outcome;
}

test('approval reads authority and the Skopje day only after the K1 branch and entity waits', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_late',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const sessions = await seedOffice(admin);
      const cast = officeCast(sessions);
      await approveIdentityClass(admin);
      const restoreDay = () =>
        admin.unsafe(`CREATE OR REPLACE FUNCTION public.office_decision_day() RETURNS date
          LANGUAGE sql VOLATILE SET search_path = pg_catalog AS $$ SELECT ${decisionDay} $$`);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async call =>
          withDisposableClient(
            url.href,
            { applicationName: 'office_late_observer', max: 2 },
            async observer => {
              await attestOperators(issuer);
              const approve = (registration: string) =>
                officeCommand(call, cast.decider, 'approve_and_fulfill', {
                  registrationId: registration,
                  expectedRevision: 2,
                });
              const holdEntity = (tx: Observer) =>
                tx`SELECT id FROM legal_entities WHERE id = ${office.entity} FOR UPDATE`;
              const prepared = async (email: string, validFor?: string) => {
                const { scope, registration } = await issueScope(admin, issuer, {
                  email,
                  validFor,
                });
                await advanceTo(admin, call, cast, registration, 'proof_verified', email);
                return { scope, registration };
              };

              // Session expiry committed while approval waits on the entity row: refused.
              const expiring = await prepared('expiring.subject@example.invalid');
              const expired = await whileHeld(
                observer,
                holdEntity,
                () => approve(expiring.registration),
                () => admin`UPDATE "session" SET "expiresAt" = now() - interval '1 second'
                WHERE id = ${sessions.decider}`
              );
              assert.deepEqual(
                { code: (expired as { error?: { code?: string } }).error?.code },
                { code: 'PO103' }
              );
              assert.deepEqual(
                await fulfillmentEffects(
                  admin,
                  expiring.registration,
                  'expiring.subject@example.invalid'
                ),
                none
              );
              await admin`UPDATE "session" SET "expiresAt" = now() + interval '1 hour' WHERE id = ${sessions.decider}`;

              // Skopje midnight passes while approval waits: the period starts on the new day.
              await admin`CREATE TABLE office_test_midnight (passed boolean)`;
              await admin`GRANT SELECT ON office_test_midnight TO PUBLIC`;
              await admin.unsafe(`CREATE OR REPLACE FUNCTION public.office_decision_day() RETURNS date
              LANGUAGE sql VOLATILE SET search_path = pg_catalog AS $$
                SELECT ${decisionDay} + CASE WHEN EXISTS (SELECT FROM public.office_test_midnight)
                  THEN 1 ELSE 0 END $$`);
              const midnight = await prepared('midnight.subject@example.invalid');
              const crossed = await whileHeld(
                observer,
                holdEntity,
                () => approve(midnight.registration),
                () => admin`INSERT INTO office_test_midnight VALUES (true)`
              );
              assert.equal((crossed as { value?: unknown }).value !== undefined, true);
              const [period] = await admin`SELECT to_char(p.starts_on, 'YYYY-MM-DD') AS starts_on
              FROM membership_periods p JOIN office_registrations g ON g.period_id = p.id
              WHERE g.id = ${midnight.registration}`;
              assert.equal(period?.starts_on, await skopjeDay(admin, 1));

              // A day boundary inside the K1 call (after the decision clock) is refused, no effects.
              await admin`CREATE SEQUENCE office_test_day_seq`;
              await admin`GRANT USAGE ON SEQUENCE office_test_day_seq TO PUBLIC`;
              await admin.unsafe(`CREATE OR REPLACE FUNCTION public.office_decision_day() RETURNS date
              LANGUAGE sql VOLATILE SET search_path = pg_catalog AS $$
                SELECT ${decisionDay} + (nextval('public.office_test_day_seq') - 1)::int $$`);
              const inside = await prepared('inside.subject@example.invalid');
              await assert.rejects(approve(inside.registration), {
                code: 'PO105',
                message: 'Office decision crossed the Skopje day',
              });
              assert.deepEqual(
                await fulfillmentEffects(
                  admin,
                  inside.registration,
                  'inside.subject@example.invalid'
                ),
                none
              );
              await restoreDay();

              // Scope expiry during the entity wait (under the two-second lock timeout): refused.
              const short = await prepared('short.subject@example.invalid', '20 seconds');
              const [{ remaining }] = await admin<{ remaining: number }[]>`
              SELECT extract(epoch FROM valid_until - clock_timestamp())::float8 AS remaining
              FROM office_registration_scopes WHERE id = ${short.scope}`;
              await admin`SELECT pg_sleep(${Math.max(0, remaining - 0.8)})`;
              const late = await whileHeld(
                observer,
                holdEntity,
                () => approve(short.registration),
                () => admin`SELECT pg_sleep(1.2)`
              );
              assert.deepEqual(
                { code: (late as { error?: { code?: string } }).error?.code },
                { code: 'PO103' }
              );
              assert.deepEqual(
                await fulfillmentEffects(
                  admin,
                  short.registration,
                  'short.subject@example.invalid'
                ),
                none
              );

              // The receipt reader re-checks scope expiry after waiting on the operator locks.
              const receiptScope = await prepared('receipt.subject@example.invalid', '20 seconds');
              const request = { registrationId: receiptScope.registration, expectedRevision: 2 };
              const [{ remaining: left }] = await admin<{ remaining: number }[]>`
              SELECT extract(epoch FROM valid_until - clock_timestamp())::float8 AS remaining
              FROM office_registration_scopes WHERE id = ${receiptScope.scope}`;
              await admin`SELECT pg_sleep(${Math.max(0, left - 0.8)})`;
              const receipt = await whileHeld(
                observer,
                tx => tx`SELECT id FROM "session" WHERE id = ${sessions.decider} FOR UPDATE`,
                () =>
                  call.begin(
                    tx => tx`SELECT public.office_registration_receipt(${ids.pilot},
                ${cast.decider.id}, ${cast.decider.session}, ${randomUUID()}::uuid,
                'approve_and_fulfill', ${tx.json(request)}::jsonb) AS receipt`
                  ),
                () => admin`SELECT pg_sleep(1.2)`
              );
              assert.deepEqual(
                { error: (receipt as { error?: { message?: string } }).error?.message },
                { error: 'Office scope expired while waiting' }
              );
            }
          )
        )
      );
    },
    { loopbackOnly: true }
  );
});

test('submit rechecks its session and scope after the last write, and a receipt settles a lost response', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_submit_late',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const cast = officeCast(await seedOffice(admin));
      await approveIdentityClass(admin);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async call =>
          withDisposableClient(
            url.href,
            { applicationName: 'office_submit_observer', max: 2 },
            async observer => {
              await attestOperators(issuer);
              const logins = { admin, observer, issuer, call, cast };
              await proveSubmitAliasWait(logins);
              await proveResubmitAuditWait(logins);
              await proveLostSubmitResponse(logins);
            }
          )
        )
      );
    },
    { loopbackOnly: true }
  );
});

test('issuance finishes before its deadline, and a named requester stays administrator through revocation', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_issuer_late',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      await seedOffice(admin);
      await approveIdentityClass(admin);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withK1Login(admin, url, 'role_call', async k1 =>
          withK1Login(admin, url, 'approval', async approver =>
            withDisposableClient(
              url.href,
              { applicationName: 'office_issuer_observer', max: 2 },
              async observer => {
                await attestOperators(issuer);
                const logins = { admin, observer, issuer, k1, approver };
                await proveIssueDeadline(logins);
                await proveRevokeRequester(logins);
              }
            )
          )
        )
      );
    },
    { loopbackOnly: true }
  );
});
