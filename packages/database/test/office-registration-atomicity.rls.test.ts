import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import { signal, waitForLockWaiters } from './exchange-rates-lock.fixture';
import { ids, withK1Login } from './k1-role-writer.fixture';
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
  withOfficeLogin,
} from './office-registration.fixture';
import { withDisposableClient } from '../src/disposable-client';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { compareCodeUnits } from './runtime-grants.manifest';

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
const one = {
  journal: 1,
  approvals: 1,
  consumed: 1,
  profiles: 1,
  fences: 1,
  periods: 1,
  bound: 1,
  audits: 1,
  receipts: 1,
};

test('approve-and-fulfill commits every effect together, retries once and loses to a revocation', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);

  await withScratchDatabase(
    'office_atomic',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const sessions = await seedOffice(admin);
      const cast = officeCast(sessions);
      await approveIdentityClass(admin);
      // Test-only failure injection, installed by the superuser fixture and removed below.
      await admin`CREATE TABLE office_test_injection (point text PRIMARY KEY)`;
      await admin`CREATE FUNCTION office_test_inject() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF EXISTS (SELECT FROM public.office_test_injection WHERE point = TG_ARGV[0]) THEN
            RAISE EXCEPTION 'injected failure %', TG_ARGV[0] USING ERRCODE = 'XX000';
          END IF;
          RETURN NULL;
        END $$`;
      await admin`CREATE TRIGGER office_test_after_k1 AFTER INSERT ON "user"
        FOR EACH ROW EXECUTE FUNCTION office_test_inject('k1')`;
      await admin`CREATE TRIGGER office_test_after_period AFTER INSERT ON membership_periods
        FOR EACH ROW EXECUTE FUNCTION office_test_inject('period')`;
      await admin`GRANT SELECT ON office_test_injection TO PUBLIC`;

      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async call => {
          await attestOperators(issuer);
          const approve = (registration: string, key: string) =>
            officeCommand(
              call,
              cast.decider,
              'approve_and_fulfill',
              { registrationId: registration, expectedRevision: 2 },
              key
            );

          for (const [point, email] of [
            ['k1', office.email],
            ['period', 'period.subject@example.invalid'],
          ] as const) {
            const { registration } = await issueScope(admin, issuer, { email });
            await advanceTo(admin, call, cast, registration, 'proof_verified', email);
            const key = randomUUID();
            await admin`INSERT INTO office_test_injection VALUES (${point})`;
            await assert.rejects(approve(registration, key), {
              message: `injected failure ${point}`,
            });
            assert.deepEqual(await fulfillmentEffects(admin, registration, email), none, point);
            assert.deepEqual(
              [
                ...(await admin`SELECT g.state, l.decision, r.fulfillment_state
                FROM office_registrations g JOIN membership_import_lists l ON l.id = g.list_id
                JOIN membership_import_rows r ON r.id = g.row_id WHERE g.id = ${registration}`),
              ],
              [{ state: 'proof_verified', decision: null, fulfillment_state: 'pending' }]
            );
            await admin`DELETE FROM office_test_injection`;
            // The successful retry uses the same key and leaves exactly one of each effect.
            assert.equal((await approve(registration, key))[0]?.result.outcome, 'applied');
            assert.deepEqual(await fulfillmentEffects(admin, registration, email), one, point);
            assert.equal((await approve(registration, key))[0]?.result.outcome, 'replayed');
            assert.deepEqual(await fulfillmentEffects(admin, registration, email), one, point);
          }

          await t.test(
            'office rejection and scope revocation keep their audit records',
            async () => {
              const email = 'rejected.subject@example.invalid';
              const { registration, scope } = await issueScope(admin, issuer, { email });
              await advanceTo(admin, call, cast, registration, 'pending', email);
              const [result] = await officeCommand(call, cast.decider, 'reject', {
                registrationId: registration,
                expectedRevision: 1,
                reasonCode: 'duplicate',
              });
              assert.equal(result.result.state, 'rejected');
              await issuer`SELECT public.office_scope_revoke(${scope}::uuid, 'duplicate', ${office.decider})`;
              const records = await admin`SELECT action FROM audit_log
              WHERE entity_type = 'office_registration' AND entity_id = ${registration}`;
              assert.deepEqual(records.map(row => row.action).sort(compareCodeUnits), [
                'office_registration.reject',
                'office_registration.scope_issued',
                'office_registration.scope_revoked',
                'office_registration.submit',
              ]);
            }
          );

          // A global mailbox collision at provisioning rolls everything back with one neutral code.
          const collide = 'collide.subject@example.invalid';
          const colliding = await issueScope(admin, issuer, { email: collide });
          await advanceTo(admin, call, cast, colliding.registration, 'proof_verified', collide);
          await admin`INSERT INTO "user" (id, tenant_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
            VALUES ('office-test-foreign-holder', ${ids.other}, 'user', 'Synthetic', ${collide}, true, now(), now())`;
          await assert.rejects(approve(colliding.registration, randomUUID()), {
            code: '23505',
            constraint_name: 'user_email_unique',
          });
          assert.deepEqual(
            { ...(await fulfillmentEffects(admin, colliding.registration, collide)), profiles: 0 },
            none
          );

          // Round-1 blocker 4/8: logout committed while the command waits on the list lock (the
          // last office-state lock) is seen, because live authority is read after it. A separate
          // observer connection holds the lock, watches the wait and commits the logout.
          const revoked = 'revoked.subject@example.invalid';
          const waiting = await issueScope(admin, issuer, { email: revoked });
          await advanceTo(admin, call, cast, waiting.registration, 'proof_verified', revoked);
          await withDisposableClient(
            url.href,
            { applicationName: 'office_lock_observer', max: 2 },
            async observer => {
              const held = signal();
              const release = signal();
              let holderPid = 0;
              const holder = observer.begin(async tx => {
                holderPid =
                  (await tx<{ pid: number }[]>`SELECT pg_backend_pid() AS pid`)[0]?.pid ?? 0;
                await tx`SELECT l.id FROM membership_import_lists l JOIN office_registrations g
                ON g.list_id = l.id WHERE g.id = ${waiting.registration} FOR UPDATE OF l`;
                held.resolve();
                await release.promise;
              });
              await held.promise;
              // Calling then() starts the lazy postgres.js query now.
              const blocked = approve(waiting.registration, randomUUID()).then(
                () => assert.fail('approval should wait and then be refused'),
                (error: unknown) => error
              );
              await waitForLockWaiters(observer, holderPid, 1);
              await admin`DELETE FROM "session" WHERE id = ${sessions.decider}`;
              release.resolve();
              await holder;
              assert.deepEqual(
                {
                  code: ((await blocked) as { code?: string }).code,
                  message: ((await blocked) as Error).message,
                },
                { code: 'PO103', message: 'Office live session required' }
              );
            }
          );
          assert.deepEqual(await fulfillmentEffects(admin, waiting.registration, revoked), none);

          // K1: the standalone roster entry refuses the reserved office source with sales open.
          await admin`INSERT INTO tenant_settings (id, tenant_id, category, key, value)
            VALUES ('office-test-sales', ${ids.pilot}, 'pilot', 'new_sales', '{"enabled":true,"revision":1}')`;
          const [pending] =
            await admin`SELECT g.row_id FROM office_registrations g WHERE g.id = ${waiting.registration}`;
          await withK1Login(admin, url, 'roster_call', async roster => {
            await assert.rejects(
              roster`SELECT public.k1_provision_roster_member(${ids.pilot}, ${pending?.row_id}, ${randomUUID()}::uuid,
                ${randomUUID()}, 'Synthetic', ${revoked})`,
              { code: 'PK103' }
            );
          });
          await admin`UPDATE membership_import_lists l SET decision = 'approved', decided_by = ${ids.admin},
            decided_at = now(), decided_digest = l.digest FROM office_registrations g
            WHERE g.id = ${waiting.registration} AND l.id = g.list_id`;
          await withK1Login(admin, url, 'roster_call', async roster => {
            await assert.rejects(
              roster`SELECT public.k1_provision_roster_member(${ids.pilot}, ${pending?.row_id}, ${randomUUID()}::uuid,
                ${randomUUID()}, 'Synthetic', ${revoked})`,
              { code: 'PK103', message: 'K1 office source requires the office command' }
            );
          });
          assert.equal(
            (await admin`SELECT count(*)::int AS n FROM "user" WHERE email = ${revoked}`)[0]?.n,
            0
          );
        })
      );
      await admin`DROP TRIGGER office_test_after_k1 ON "user"`;
      await admin`DROP TRIGGER office_test_after_period ON membership_periods`;
    },
    { loopbackOnly: true }
  );
});
