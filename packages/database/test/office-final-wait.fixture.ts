import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import type { TestContext } from 'node:test';
import type postgres from 'postgres';

import { runSequentially } from './in-order';
import { inLockOrder, roleCommand } from './k1-role-writer.fixture';
import { delegatedAdminRole } from './office-issuer-late-lock.fixture';
import type { LateLockLogins } from './office-late-lock-logins.fixture';
import {
  assertRefused,
  auditHolder,
  deadlineIn,
  expiredScope,
  expiredSession,
  expireSessionAt,
  lockAudit,
  nearScopeDeadline,
  renewSession,
  whileBlocked,
} from './office-late-lock.fixture';
import {
  advanceTo,
  fulfillmentEffects,
  issueScope,
  office,
  officeCommand,
} from './office-registration.fixture';
import {
  assertOneEffect,
  loginOf,
  waitForDirectQueue,
  type OfficeEffects,
} from './office-wait-assertions.fixture';

type Proof = Awaited<ReturnType<typeof advanceTo>>;
const reason = () => ({ reasonCode: 'evidence_unreadable' });

/** The four writes that follow a submission, each from the state it needs. */
const commands = [
  {
    operation: 'verify_proof',
    from: 'pending',
    actor: 'reviewer',
    revision: 1,
    state: 'proof_verified',
    decision: null,
    added: {},
    facts: ({ ref, paid }: Proof) => ({ evidenceRef: ref, sourcePaidThrough: paid }),
  },
  {
    operation: 'reject',
    from: 'pending',
    actor: 'decider',
    revision: 1,
    state: 'rejected',
    decision: 'rejected',
    added: {},
    facts: reason,
  },
  {
    operation: 'approve_and_fulfill',
    from: 'proof_verified',
    actor: 'decider',
    revision: 2,
    state: 'registered',
    decision: 'approved',
    added: { journal: 1, fences: 1, approvals: 1, periods: 1 },
    facts: () => ({}),
  },
  {
    operation: 'suspend',
    from: 'registered',
    actor: 'decider',
    revision: 3,
    state: 'suspended',
    decision: 'approved',
    added: { journal: 1 },
    facts: reason,
  },
] as const;
type Command = (typeof commands)[number];

/** The exact rows attributable to one registration, with every fulfillment effect. */
async function effectsOf(admin: postgres.Sql, registration: string, email: string) {
  const [row] = await admin<OfficeEffects[]>`SELECT to_jsonb(g) AS registration,
      (SELECT coalesce(jsonb_agg(to_jsonb(k) ORDER BY k.recorded_at, k.operation_key), '[]')
        FROM office_registration_receipts k WHERE k.registration_id = g.id) AS receipts,
      (SELECT coalesce(jsonb_agg(to_jsonb(a) ORDER BY a.id), '[]') FROM audit_log a
        WHERE a.entity_id = g.id::text) AS audits,
      (SELECT coalesce(jsonb_agg(to_jsonb(l) ORDER BY l.id), '[]') FROM membership_import_lists l
        WHERE l.source_key = s.source_key) AS lists,
      (SELECT coalesce(jsonb_agg(to_jsonb(r) ORDER BY r.id), '[]') FROM membership_import_rows r
        JOIN membership_import_lists l ON l.id = r.list_id WHERE l.source_key = s.source_key) AS rows,
      (SELECT coalesce(jsonb_agg(to_jsonb(j) ORDER BY j.revision), '[]')
        FROM membership_prior_paid_list_revisions j WHERE j.list_id = g.list_id) AS journal,
      (SELECT count(*)::int FROM member_sign_in_fences) AS fences,
      (SELECT count(*)::int FROM pilot_role_roster_approvals) AS approvals,
      (SELECT count(*)::int FROM membership_periods) AS periods
    FROM office_registrations g JOIN office_registration_scopes s ON s.id = g.scope_id
    WHERE g.id = ${registration}::uuid`;
  assert.ok(row);
  return { ...row, fulfillment: await fulfillmentEffects(admin, registration, email) };
}

async function arm({ admin, issuer, call, cast }: LateLockLogins, command: Command, name: string) {
  const email = `final.${command.operation}.${name}@example.invalid`;
  const validFor = name === 'scope' ? '8 seconds' : undefined;
  const { scope, registration } = await issueScope(admin, issuer, { email, validFor });
  const proof = await advanceTo(admin, call, cast, registration, command.from, email);
  const actor = cast[command.actor];
  const request = {
    registrationId: registration,
    expectedRevision: command.revision,
    ...command.facts(proof),
  };
  const key = randomUUID();
  return {
    scope,
    actor,
    run: () =>
      officeCommand(call, actor, command.operation, request, key).then(rows => rows[0]?.result),
    effects: () => effectsOf(admin, registration, email),
    applied: {
      outcome: 'applied',
      registrationId: registration,
      state: command.state,
      revision: command.revision + 1,
    },
    replayed: { outcome: 'replayed', registrationId: registration },
  };
}

/** Authority that ends while the final audit INSERT waits refuses and rolls back the command. */
async function proveExpiry(logins: LateLockLogins, command: Command, expiry: 'scope' | 'session') {
  const { admin, observer } = logins;
  const { scope, actor, run, effects } = await arm(logins, command, expiry);
  const before = await effects();
  try {
    let deadline: string;
    if (expiry === 'scope') {
      deadline = await nearScopeDeadline(observer, scope, '1 second');
    } else {
      deadline = await deadlineIn(observer, '1 second');
      await expireSessionAt(admin, actor.session, deadline);
    }
    const outcome = await whileBlocked(observer, auditHolder(observer), run, deadline);
    assertRefused(outcome, expiry === 'scope' ? expiredScope : expiredSession);
    assert.deepEqual(await effects(), before);
  } finally {
    await renewSession(admin, actor);
  }
}

/** Approval's member, sign-in fence, period, journal and roster use, each written once. */
const once = {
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

/** The same wait inside the window applies once, and the exact key replays without effects. */
async function proveTimely(logins: LateLockLogins, command: Command) {
  const { run, effects, applied, replayed } = await arm(logins, command, 'timely');
  const before = await effects();
  const outcome = await whileBlocked(logins.observer, auditHolder(logins.observer), run);
  assert.deepEqual(outcome, { value: applied });
  const committed = await effects();
  assertOneEffect(before, committed, command);
  if (command.operation === 'approve_and_fulfill') assert.deepEqual(committed.fulfillment, once);
  assert.deepEqual(await run(), replayed);
  assert.deepEqual(await effects(), committed);
}

/** A real K1 mutation of the operator queues behind the command, which still clears its tail. */
async function proveQueuedRoleChange(logins: LateLockLogins, command: Command) {
  const { admin, observer, call, k1, approver } = logins;
  const { actor, run, applied, effects } = await arm(logins, command, 'queued');
  const before = await effects();
  const order = { first: await loginOf(call), second: await loginOf(k1) };
  const agent = { target: office.reviewer, role: 'agent' };
  const adminRole = await delegatedAdminRole(approver, office.decider);
  const [change, undo] =
    command.actor === 'reviewer'
      ? [agent, { ...agent, operation: 'revoke' as const }]
      : [{ ...adminRole, operation: 'revoke' as const }, adminRole];
  let queued: Promise<boolean | null> | undefined;
  try {
    const result = await inLockOrder(observer, observer, lockAudit, run, async blocker => {
      queued = roleCommand(k1, change);
      const premature = () => assert.fail('the role change must queue behind the office command');
      await Promise.race([
        waitForDirectQueue(observer, { holder: blocker, ...order }),
        queued.then(premature, premature),
      ]);
    });
    assert.deepEqual(result, applied);
    assertOneEffect(before, await effects(), command);
    assert.equal(await queued, true);
    assert.equal(await roleCommand(k1, undo), true);
  } finally {
    await Promise.allSettled([queued]);
    await renewSession(admin, actor);
  }
}

/** Skopje midnight passes during the audit wait, after every earlier check: nothing is kept. */
async function proveApprovalDay(logins: LateLockLogins) {
  const { admin, observer } = logins;
  const decisionDay = (midnight: string) =>
    admin.unsafe(`CREATE OR REPLACE FUNCTION public.office_decision_day() RETURNS date
      LANGUAGE sql VOLATILE SET search_path = pg_catalog AS $$
        SELECT (clock_timestamp() AT TIME ZONE 'Europe/Skopje')::date${midnight} $$`);
  await admin`CREATE TABLE office_test_audit_midnight (passed boolean)`;
  await admin`GRANT SELECT ON office_test_audit_midnight TO PUBLIC`;
  await decisionDay(' + (SELECT count(*)::int FROM public.office_test_audit_midnight)');
  try {
    const { run, effects } = await arm(logins, commands[2], 'midnight');
    const before = await effects();
    await assert.rejects(
      inLockOrder(
        observer,
        observer,
        lockAudit,
        run,
        () => admin`INSERT INTO office_test_audit_midnight VALUES (true)`
      ),
      { code: 'PO105', message: 'Office decision crossed the Skopje day' }
    );
    assert.deepEqual(await effects(), before);
  } finally {
    await decisionDay('');
    await admin`DROP TABLE office_test_audit_midnight`;
  }
}

/** Each case is its own subtest, so one failing control leaves the others reported. */
export async function proveFinalWaits(t: TestContext, logins: LateLockLogins) {
  await runSequentially(commands, async command => {
    const { operation } = command;
    await runSequentially(['scope', 'session'] as const, async expiry => {
      await t.test(`${operation}: the ${expiry} expires in the audit wait`, () =>
        proveExpiry(logins, command, expiry)
      );
    });
    await t.test(`${operation}: a timely audit wait applies once and replays`, () =>
      proveTimely(logins, command)
    );
    await t.test(`${operation}: a queued K1 role change waits for the final check`, () =>
      proveQueuedRoleChange(logins, command)
    );
  });
  await t.test('approve_and_fulfill: Skopje midnight passes in the audit wait', () =>
    proveApprovalDay(logins)
  );
}
