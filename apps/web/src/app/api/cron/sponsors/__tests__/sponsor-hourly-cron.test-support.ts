import { NextRequest } from 'next/server';
import { expect, type Mock } from 'vitest';

import type { Scope } from '../../../../../../../../packages/database/test/sponsor-test-fixture';
import {
  addEntry,
  addMail,
  addTerm,
  CRON_BEARER,
  type Admin,
  type RouteClock,
} from './sponsor-routes.test-support';

export type SendEmailOutcome =
  typeof import('@interdomestik/domain-communications/email').sendEmailOutcome;

const mailRows = (admin: Admin, id: string) =>
  admin`select * from sponsor_mail_outbox where id = ${id}`;

const mailResult = (admin: Admin, id: string) =>
  admin`select state, attempts, last_error_code, lease_until, terminal_at is not null as terminal
    from sponsor_mail_outbox where id = ${id}`;

const handoff = (id: string) => ({
  idempotencyKey: id,
  timeoutMs: 20_000,
  automatedCatcher: false,
  deadlineMs: expect.any(Number),
  deadlineNow: expect.any(Function),
  canDispatch: expect.any(Function),
});

export async function verifyHourlyCron(
  admin: Admin,
  scope: Scope,
  liveTerm: string,
  { day, hourlyNow, dueAt, liveEnd }: RouteClock,
  transport: Mock<SendEmailOutcome>
) {
  const { GET } = await import('../route');
  const runCron = () =>
    GET(
      new NextRequest('http://localhost/api/cron/sponsors', {
        headers: { authorization: `Bearer ${CRON_BEARER}` },
      })
    );
  // The journal term is immutable. Seed an already aged origin using the DB-relative dates.
  const agedTerm = await addTerm(admin, scope, day(-800), day(-400));
  const { id: heldId } = await addEntry(admin, scope, agedTerm, scope.user);
  const terminalId = scope.sponsor_mail_outbox;
  await admin`update sponsor_handover_intents set next_attempt_at = ${liveEnd}
    where id = ${scope.sponsor_handover_intents}`;
  await admin`update sponsor_mail_outbox set state = 'sent', terminal_at = ${day(-400)},
    attempts = 1, roster_entry_id = ${heldId} where id = ${terminalId}`;

  const heldRoster = () => admin`select * from sponsor_roster_entries where id = ${heldId}`;
  const rosterBefore = await heldRoster();
  const mailBefore = await mailRows(admin, terminalId);
  expect(rosterBefore).toHaveLength(1);
  expect(mailBefore).toHaveLength(1);
  const queued = await addMail(admin, scope, heldId, {
    attempts: 2,
    last_error_code: 'send_failed',
    next_attempt_at: dueAt,
  });
  // Only an abandoned pre-dispatch claim is reclaimable.
  const abandoned = await addMail(admin, scope, heldId, {
    kind: 'renewal_notice',
    attempts: 1,
    state: 'claimed',
    lease_until: dueAt,
    next_attempt_at: dueAt,
  });
  const dispatching = await addMail(admin, scope, heldId, {
    attempts: 1,
    state: 'dispatching',
    lease_until: dueAt,
    next_attempt_at: dueAt,
  });
  const dispatchingBefore = await mailRows(admin, dispatching);
  expect(dispatchingBefore).toHaveLength(1);
  const eligible = await addEntry(admin, scope, liveTerm, scope.user);
  const delivery = await addMail(admin, scope, eligible.id, { next_attempt_at: dueAt });
  // This member chose Macedonian in a tenant whose own language is Albanian.
  await admin`insert into user_locale_preferences (user_id, tenant_id, locale)
    values (${scope.user}, ${scope.tenant}, 'mk')`;

  const response = await runCron();
  expect.soft(response.status).toBe(200);
  expect.soft(await response.json()).toMatchObject({
    success: true,
    timestamp: hourlyNow,
    tenants: expect.arrayContaining([
      expect.objectContaining({
        tenantId: scope.tenant,
        failed: false,
        retention: { state: 'skipped', reason: 'sponsor_retention_dormant' },
        mail: { claimed: 3, outcomes: { sent: 1, skipped: 2 } },
      }),
    ]),
  });
  // Both fixtures are due for destructive retention.
  expect.soft(await heldRoster()).toEqual(rosterBefore);
  expect.soft(await mailRows(admin, terminalId)).toEqual(mailBefore);
  expect.soft(await mailRows(admin, dispatching)).toEqual(dispatchingBefore);
  for (const [id, attempts] of [
    [queued, 3],
    [abandoned, 2],
  ] as const) {
    expect.soft(await mailResult(admin, id)).toEqual([
      {
        state: 'skipped',
        attempts,
        last_error_code: 'aged_mail',
        lease_until: null,
        terminal: true,
      },
    ]);
  }
  // Only the fresh delivery reaches the transport.
  expect.soft(transport).toHaveBeenCalledExactlyOnceWith(
    'resend',
    `${scope.user}@example.test`,
    {
      subject: 'Го напуштивте спонзорираното членство',
      text: expect.any(String),
      html: expect.any(String),
    },
    handoff(delivery)
  );
  expect
    .soft(await mailResult(admin, delivery))
    .toEqual([
      { state: 'sent', attempts: 1, last_error_code: null, lease_until: null, terminal: true },
    ]);

  await verifyAmbiguousDelivery(admin, scope, liveTerm, dueAt, transport, runCron);
  return eligible.id;
}

async function verifyAmbiguousDelivery(
  admin: Admin,
  scope: Scope,
  liveTerm: string,
  dueAt: string,
  transport: Mock<SendEmailOutcome>,
  runCron: () => Promise<Response>
) {
  const next = await addEntry(admin, scope, liveTerm, scope.staff);
  const failedDelivery = await addMail(admin, scope, next.id, { next_attempt_at: dueAt });
  transport.mockClear();
  transport.mockResolvedValueOnce({
    ok: false,
    retryable: true,
    code: 'timeout',
    detail: 'resend timeout',
  });
  const failed = await runCron();
  // Unknown provider acceptance fails the tenant's mail step and is held for reconciliation.
  expect.soft(failed.status).toBe(500);
  expect.soft(await failed.json()).toMatchObject({
    success: false,
    tenants: expect.arrayContaining([
      expect.objectContaining({
        tenantId: scope.tenant,
        failed: true,
        failedSteps: ['mail'],
        mail: { claimed: 1, outcomes: { unconfirmed: 1 } },
      }),
      expect.objectContaining({ tenantId: 'tenant_mk', failed: false }),
    ]),
  });
  expect.soft(transport).toHaveBeenCalledExactlyOnceWith(
    'resend',
    `${scope.staff}@example.test`,
    // No stored language: the tenant's own.
    expect.objectContaining({ subject: 'Dolët nga anëtarësia e sponsorizuar' }),
    handoff(failedDelivery)
  );
  expect.soft(await mailResult(admin, failedDelivery)).toEqual([
    {
      state: 'unconfirmed',
      attempts: 1,
      last_error_code: 'acceptance_unknown',
      lease_until: null,
      terminal: true,
    },
  ]);
  const held = await mailRows(admin, failedDelivery);
  const repeated = await runCron();
  expect.soft(repeated.status).toBe(200);
  expect.soft(await repeated.json()).toMatchObject({
    success: true,
    tenants: expect.arrayContaining([
      expect.objectContaining({ tenantId: scope.tenant, mail: { claimed: 0, outcomes: {} } }),
    ]),
  });
  expect.soft(await mailRows(admin, failedDelivery)).toEqual(held);
  expect.soft(transport).toHaveBeenCalledOnce();
}
