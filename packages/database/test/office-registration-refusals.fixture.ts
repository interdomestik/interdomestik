import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { ids } from './k1-role-writer.fixture';
import { submissionFor } from './office-late-lock.fixture';
import {
  advanceTo,
  approveIdentityClass,
  attestOperators,
  issueScope,
  office,
  officeCast,
  officeCommand,
  seedOffice,
  withOfficeLogin,
  type OfficeActor,
  type OfficeCast,
} from './office-registration.fixture';
import {
  proveK1RoleTypes,
  proveK1RosterTypes,
  proveRuntimeTypes,
  proveSearchPaths,
  proveTemporaryTypes,
} from './office-temporary-types.fixture';
import { migrateJournal, withScratchDatabase } from './pg/scratch-database';

export type RefusalLogins = Readonly<{
  admin: postgres.Sql;
  issuer: postgres.Sql;
  call: postgres.Sql;
  url: URL;
  cast: OfficeCast;
  colleague: OfficeActor;
}>;

const tenantRefused = { code: 'PO103', message: 'Office tenant refused' };
const scopeRefused = { code: 'PO103', message: 'Office scope revoked or expired' };
const unapproved = { code: 'PO101', message: 'Office identity class not approved' };

type Asked = Readonly<{ tenant: string | null; actor: OfficeActor; registration: string }>;
type Ask = (logins: RefusalLogins, asked: Asked) => PromiseLike<unknown>;

const write =
  (operation: string, expectedRevision: number, reasonCode?: string): Ask =>
  ({ call }, { tenant, actor, registration }) => {
    const request = {
      registrationId: registration,
      expectedRevision,
      ...(reasonCode ? { reasonCode } : {}),
    };
    return officeCommand(call, actor, operation, request, randomUUID(), tenant as string);
  };

/** Every entry of the office login that names a registration, its operator and its one refusal. */
const entries: readonly (readonly [string, 'recorder' | 'reviewer' | 'decider', object, Ask])[] = [
  ['submit', 'recorder', tenantRefused, write('submit', 0)],
  ['verify_proof', 'reviewer', tenantRefused, write('verify_proof', 1)],
  ['reject', 'decider', tenantRefused, write('reject', 1, 'evidence_unreadable')],
  ['approve_and_fulfill', 'decider', tenantRefused, write('approve_and_fulfill', 2)],
  ['suspend', 'decider', tenantRefused, write('suspend', 3, 'evidence_withdrawn')],
  [
    'receipt',
    'recorder',
    tenantRefused,
    ({ call }, { tenant, actor, registration }) => call`
      SELECT public.office_registration_receipt(${tenant}::text, ${actor.id}, ${actor.session},
        ${randomUUID()}::uuid, 'submit', ${call.json({ registrationId: registration })}::jsonb)`,
  ],
  [
    'preview',
    'recorder',
    scopeRefused,
    ({ call }, { tenant, actor, registration }) => call`
      SELECT public.office_registration_preview(${tenant}::text, ${actor.id}, ${actor.session},
        ${call.json({ registrationId: registration })}::jsonb)`,
  ],
  [
    'binding',
    'recorder',
    scopeRefused,
    ({ call }, { tenant, actor, registration }) => call`
      SELECT public.office_registration_binding(${tenant}::text, ${actor.id}, ${actor.session},
        ${registration}::uuid)`,
  ],
];

const pending = async ({ admin, issuer, call, cast }: RefusalLogins, name: string) => {
  const email = `refusal.${name}@example.invalid`;
  const { scope, registration } = await issueScope(admin, issuer, { email });
  await advanceTo(admin, call, cast, registration, 'pending', email);
  return { scope, registration };
};

/** Runs `prove` while no tenant has an approved identity class. */
async function whileUnapproved(admin: postgres.Sql, prove: () => Promise<void>) {
  await admin`DELETE FROM office_identity_approvals`;
  try {
    await prove();
  } finally {
    await approveIdentityClass(admin);
  }
}

/** Unknown, foreign and tenantless requests get one answer from the operator's own login. */
async function proveOneTenantAnswer(logins: RefusalLogins) {
  const { admin, cast } = logins;
  const { registration } = await pending(logins, 'tenant');
  const refuseAll = () =>
    runSequentially(entries, async ([name, capacity, refused, ask]) => {
      const actor = cast[capacity];
      await runSequentially(
        [
          { tenant: ids.pilot, actor, registration: randomUUID() },
          { tenant: ids.other, actor, registration: randomUUID() },
          { tenant: ids.other, actor, registration },
          { tenant: null, actor, registration },
        ],
        async asked => {
          await assert.rejects(async () => ask(logins, asked), refused, `${name} ${asked.tenant}`);
        }
      );
    });
  await refuseAll();
  await whileUnapproved(admin, async () => {
    await refuseAll();
    // Only the named operator of an own registration learns that the class is not approved.
    await runSequentially(entries, async ([name, capacity, , ask]) => {
      const asked = { tenant: ids.pilot, actor: cast[capacity], registration };
      await assert.rejects(async () => ask(logins, asked), unapproved, name);
    });
  });
}

/** A caller the scope does not name learns nothing about it, whatever its condition. */
async function proveUnnamedCaller(logins: RefusalLogins) {
  const { admin, issuer, cast, colleague } = logins;
  const { scope, registration } = await pending(logins, 'unnamed');
  const refuseUnnamed = (condition: string) =>
    runSequentially(entries, async ([name, capacity, refused, ask]) => {
      const absent = null as unknown as string;
      const strangers = [
        colleague,
        { ...colleague, id: 'nobody' },
        { ...colleague, id: absent },
        // Without a session the named operator is not identified either.
        { ...cast[capacity], session: absent },
      ];
      // Another named operator holds no other capacity; binding alone admits all three.
      if (name !== 'binding')
        strangers.push(capacity === 'recorder' ? cast.reviewer : cast.recorder);
      await runSequentially(strangers, async actor => {
        const asked = { tenant: ids.pilot, actor, registration };
        await assert.rejects(async () => ask(logins, asked), refused, `${name} ${condition}`);
      });
    });
  await refuseUnnamed('live');
  await whileUnapproved(admin, () => refuseUnnamed('unapproved'));
  const shiftRecorder = (by: number) => admin`UPDATE office_operator_role_versions
    SET version = version + ${by} WHERE user_id = ${office.recorder}`;
  await shiftRecorder(1);
  try {
    await refuseUnnamed('changed provenance');
    // Control: the named reviewer is told which provenance failed.
    await assert.rejects(
      officeCommand(logins.call, cast.reviewer, 'verify_proof', {
        registrationId: registration,
        expectedRevision: 1,
      }),
      { code: 'PO103', message: 'Office recorder provenance refused' }
    );
  } finally {
    await shiftRecorder(-1);
  }
  await issuer`SELECT public.office_scope_revoke(${scope}::uuid, 'withdrawn', NULL)`;
  await refuseUnnamed('revoked');
  await runSequentially(entries, async ([name, capacity, , ask]) => {
    const asked = { tenant: ids.pilot, actor: cast[capacity], registration };
    await assert.rejects(async () => ask(logins, asked), scopeRefused, name);
  });
}

/** The release owner's routines name no registration operator; unknown and foreign still agree. */
async function proveIssuerAnswers({ issuer, admin }: RefusalLogins) {
  const closed = { code: 'PO101', message: 'Office registration is closed' };
  await runSequentially([ids.other, randomUUID()], async tenant => {
    await assert.rejects(issueScope(admin, issuer, { tenant }), closed);
    await assert.rejects(attestOperators(issuer, [office.colleague], tenant), closed);
  });
  await runSequentially([ids.foreign, randomUUID()], async user => {
    await assert.rejects(issueScope(admin, issuer, { recorder: user }), {
      code: 'PO103',
      message: 'Office operator roles refused',
    });
    await assert.rejects(attestOperators(issuer, [user]), {
      code: 'PO103',
      message: 'Office baseline user refused',
    });
  });
}

/** Refusals keep the submitted state: no receipt, audit row or revision is written. */
async function proveNoEffects(logins: RefusalLogins) {
  const { admin, colleague } = logins;
  const email = 'refusal.effects@example.invalid';
  const { registration } = await issueScope(admin, logins.issuer, { email });
  const request = await submissionFor(admin, registration, email);
  await assert.rejects(officeCommand(logins.call, colleague, 'submit', request), tenantRefused);
  const [row] = await admin`SELECT g.state, g.revision,
      (SELECT count(*)::int FROM office_registration_receipts WHERE registration_id = g.id) AS receipts
    FROM office_registrations g WHERE g.id = ${registration}::uuid`;
  assert.deepEqual({ ...row }, { state: 'authorized', revision: 0, receipts: 0 });
}

const proofs = [
  ["an unknown registration answers like another tenant's registration", proveOneTenantAnswer],
  ['a caller the scope does not name learns nothing about it', proveUnnamedCaller],
  ['the release owner routines answer unknown and foreign names alike', proveIssuerAnswers],
  ['a refused caller leaves no effect', proveNoEffects],
  ['a temporary type never runs as a command owner', proveTemporaryTypes],
  ['a temporary type of the K1 role login never runs as the K1 owner', proveK1RoleTypes],
  ['a temporary type of the K1 roster login never runs as the K1 owner', proveK1RosterTypes],
  ['a temporary type of a runtime login never runs as the K1 owner', proveRuntimeTypes],
  ['every office and K1 routine names pg_temp last', proveSearchPaths],
] as const;

const proveEach = (t: TestContext, logins: RefusalLogins) =>
  runSequentially(proofs, async ([name, prove]) => {
    await t.test(name, () => prove(logins));
  });

/** Each refusal is its own subtest on its own registration, so one failure leaves the others. */
export async function proveRegistrationRefusals(t: TestContext, migrations: string) {
  await withScratchDatabase(
    'office_refusals',
    async (admin, _, url) => {
      await migrateJournal(admin, migrations);
      const sessions = await seedOffice(admin);
      const colleague = { id: office.colleague, session: sessions.colleague };
      await approveIdentityClass(admin);
      await withOfficeLogin(admin, url, 'scope_issuer', async issuer =>
        withOfficeLogin(admin, url, 'call', async call => {
          await attestOperators(issuer);
          const logins = { admin, issuer, call, url, cast: officeCast(sessions), colleague };
          await proveEach(t, logins);
        })
      );
    },
    { loopbackOnly: true }
  );
}
