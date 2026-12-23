import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import type postgres from 'postgres';

import { withDisposableClient } from '../src/disposable-client';
import {
  closeOfficeRegistrationPool,
  executeOfficeRegistration,
  officeRegistrationSqlState,
  type OfficeRegistrationOperation,
} from '../src/office-registration-command';
import { ids } from './k1-role-writer.fixture';
import { submissionFor, whileBlocked } from './office-late-lock.fixture';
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
  type OfficeActor,
  type OfficeCast,
} from './office-registration.fixture';
import { reserveAlias } from './office-submit-late-lock.fixture';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';

const migrations = fileURLToPath(new URL('../drizzle/', import.meta.url));

type Office = Readonly<{
  admin: postgres.Sql;
  observer: postgres.Sql;
  issuer: postgres.Sql;
  call: postgres.Sql;
  callUrl: URL;
  cast: OfficeCast;
  colleague: OfficeActor;
}>;

async function withOffice(t: TestContext, prefix: string, run: (fixture: Office) => Promise<void>) {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase(
    prefix,
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const sessions = await seedOffice(admin);
      await approveIdentityClass(admin);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async (call, callUrl) =>
          withDisposableClient(
            url.href,
            { applicationName: 'office_collision_observer', max: 2 },
            async observer => {
              await attestOperators(issuer, [
                office.recorder,
                office.reviewer,
                office.decider,
                office.verifier,
                office.converter,
                office.colleague,
              ]);
              const colleague = { id: office.colleague, session: sessions.colleague };
              const cast = officeCast(sessions);
              await run({ admin, observer, issuer, call, callUrl, cast, colleague });
            }
          )
        )
      );
    },
    { loopbackOnly: true }
  );
}

test('two recorders may share an operation key, even in overlapping transactions', t =>
  withOffice(t, 'office_shared_key', async fixture => {
    const { admin, issuer, call, cast, colleague } = fixture;
    const key = randomUUID();
    const prepared = async (email: string, actor: OfficeActor) => {
      const { registration } = await issueScope(admin, issuer, { email, recorder: actor.id });
      return { actor, registration, request: await submissionFor(admin, registration, email) };
    };
    const first = await prepared('first.shared@example.invalid', cast.recorder);
    const second = await prepared('second.shared@example.invalid', colleague);
    const submit = (on: postgres.Sql | postgres.TransactionSql, { actor, request }: typeof first) =>
      officeCommand(on, actor, 'submit', request, key).then(rows => rows[0]?.result.outcome);

    await call.begin(async tx => {
      assert.equal(await submit(tx, first), 'applied');
      // The first submission is still uncommitted; the second commits on another backend.
      assert.equal(await submit(call, second), 'applied');
    });
    for (const one of [first, second]) assert.equal(await submit(call, one), 'replayed');

    assert.deepEqual(
      new Set((await admin`SELECT upload_key FROM membership_import_lists`).map(l => l.upload_key)),
      new Set([first, second].map(one => `office_submit:${one.registration}:1`))
    );
    const receipts = await admin`SELECT actor_id, registration_id FROM office_registration_receipts
      WHERE operation_key = ${key}::uuid`;
    assert.deepEqual(
      new Map(receipts.map(row => [row.actor_id, row.registration_id])),
      new Map([first, second].map(one => [one.actor.id, one.registration]))
    );
    assert.equal(receipts.length, 2);

    // The key still names one request per actor, and neither actor reaches the other's subject.
    await assert.rejects(
      submit(call, { ...first, request: { ...first.request, memberName: 'X' } }),
      {
        code: 'PO105',
        message: 'Office operation key names a different request',
      }
    );
    await assert.rejects(submit(call, { ...second, actor: cast.recorder }), { code: 'PO103' });
    await assert.rejects(
      officeCommand(call, first.actor, 'submit', first.request, key, ids.other),
      {
        code: 'PO103',
        message: 'Office tenant refused',
      }
    );
  }));

test('the adapter neutralizes only mailbox collisions, after rollback', t =>
  withOffice(t, 'office_neutral', async fixture => {
    const { admin, observer, issuer, call, callUrl, cast } = fixture;
    const execute = (
      actor: OfficeActor,
      operation: OfficeRegistrationOperation,
      request: Parameters<typeof executeOfficeRegistration>[3]
    ) =>
      executeOfficeRegistration(
        { id: actor.id, sessionId: actor.session, tenantId: ids.pilot },
        randomUUID(),
        operation,
        request
      );
    const assertNeutral = (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'Office identity review required');
      assert.equal(officeRegistrationSqlState(error), 'PO106');
      assert.ok(!JSON.stringify({ ...error, stack: error.stack }).includes('example.invalid'));
      return true;
    };
    const untouched = async (registration: string) => {
      const [row] = await admin`SELECT g.state, g.revision, g.list_id,
          (SELECT count(*)::int FROM office_registration_receipts k WHERE k.registration_id = g.id) AS receipts,
          (SELECT count(*)::int FROM membership_import_lists l JOIN office_registration_scopes s
            ON s.source_key = l.source_key WHERE s.id = g.scope_id) AS lists,
          (SELECT count(*)::int FROM audit_log a WHERE a.entity_id = g.id::text
            AND a.action = 'office_registration.submit') AS audits
        FROM office_registrations g WHERE g.id = ${registration}::uuid`;
      assert.deepEqual(
        { ...row },
        { state: 'authorized', revision: 0, list_id: null, receipts: 0, lists: 0, audits: 0 }
      );
    };
    const submitting = async (email: string) => {
      const { registration } = await issueScope(admin, issuer, { email });
      const request = await submissionFor(admin, registration, email);
      return { registration, submit: () => execute(cast.recorder, 'submit', request), request };
    };

    process.env.OFFICE_REGISTRATION_DATABASE_URL = callUrl.href;
    try {
      const committed = await submitting('alias.committed@example.invalid');
      await admin.begin(tx => reserveAlias(tx, 'alias.committed@example.invalid'));
      await assert.rejects(committed.submit(), assertNeutral);
      await untouched(committed.registration);

      const email = 'alias.concurrent@example.invalid';
      const concurrent = await submitting(email);
      const holder = {
        on: observer,
        hold: (tx: postgres.TransactionSql) => reserveAlias(tx, email),
        end: 'commit',
      } as const;
      assertNeutral((await whileBlocked(observer, holder, concurrent.submit)).error);
      await untouched(concurrent.registration);

      // Any other unique violation, even on the same table, keeps its own identity.
      const unrelated = await submitting('unrelated.subject@example.invalid');
      await admin.begin(tx => reserveAlias(tx, 'unrelated.holder@example.invalid'));
      await admin`UPDATE membership_import_rows SET evidence_ref = ${unrelated.request.evidenceRef}
        WHERE email_alias_key = public.office_mailbox_commitment(${ids.pilot}, 'unrelated.holder@example.invalid')`;
      await admin`CREATE UNIQUE INDEX office_test_unrelated_uq ON membership_import_rows (tenant_id, evidence_ref)`;
      await assert.rejects(unrelated.submit(), {
        name: 'PostgresError',
        code: '23505',
        constraint_name: 'office_test_unrelated_uq',
      });
      await untouched(unrelated.registration);
      await admin`DROP INDEX office_test_unrelated_uq`;

      // An account in the other tenant holds the mailbox exactly, or in another letter case.
      for (const [subject, held] of [
        ['exact.subject@example.invalid', 'exact.subject@example.invalid'],
        ['folded.subject@example.invalid', 'Folded.Subject@Example.invalid'],
      ] as const) {
        const { registration } = await issueScope(admin, issuer, { email: subject });
        await advanceTo(admin, call, cast, registration, 'proof_verified', subject);
        await admin`INSERT INTO "user" (id, tenant_id, role, name, email, "emailVerified", "createdAt", "updatedAt")
          VALUES (${randomUUID()}, ${ids.other}, 'user', 'Synthetic', ${held}, true, now(), now())`;
        const before = await fulfillmentEffects(admin, registration, subject);
        const approval = { registrationId: registration, expectedRevision: 2 };
        await assert.rejects(execute(cast.decider, 'approve_and_fulfill', approval), assertNeutral);
        assert.deepEqual(await fulfillmentEffects(admin, registration, subject), before);
        assert.deepEqual(
          [
            ...(await admin`SELECT state, revision FROM office_registrations WHERE id = ${registration}::uuid`),
          ],
          [{ state: 'proof_verified', revision: 2 }]
        );
      }
    } finally {
      await closeOfficeRegistrationPool();
      delete process.env.OFFICE_REGISTRATION_DATABASE_URL;
    }
  }));
