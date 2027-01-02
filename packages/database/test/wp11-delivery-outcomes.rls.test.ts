import { proveCashMail } from './wp11-cash-mail.proof';
import { proveCutoverCount } from './wp11-cutover-count.proof';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import type { Sql, TransactionSql } from 'postgres';

import { withE2eRuntimeGrants } from './e2e-runtime-role.fixture';
import { sponsorCheckpointGrants } from '../src/release-sponsor-checkpoint';
import { runSequentially } from './in-order';
import {
  migrateJournalAfter,
  migrateJournalBeforeNotificationDeliveries,
  migrateJournalThrough,
} from './journal-prefix.support';
import { scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { quoteIdentifier } from './rls-test-connection';
import {
  foreign,
  home,
  outcomesHoldTag,
  proveLegacyHold,
} from './wp11-delivery-outcomes-hold.proof';
import { proveOutcomeCommands } from './wp11-delivery-outcomes-commands.proof';
import {
  assertForeignOutcomeHidden,
  outcomeJournal,
  proveRights,
} from './wp11-delivery-outcomes-rls.fixture';
import { proveClosedDeliveryCodes } from './wp11-delivery-proof-codes.proof';
import { proveClaimDeliveryAudits } from './wp11-delivery-outcomes-claim.proof';
import { proveLateOutcomeAuthorization } from './wp11-late-outcome-authorization.proof';
import { withOutcomeRuntime } from './wp11-outcome-runtime.proof';
import { proveRestrictedAuthDelivery } from './wp11-auth-delivery.proof';
import {
  restricted,
  runtimeRole,
  withNotificationRuntime,
} from './wp11-notification-deliveries-rls.fixture';

const denied = { code: '42501' };

async function proveMapAndWrongRole(admin: Sql) {
  await admin.begin(async tx => {
    await tx`set local role interdomestik_privacy_owner`;
    await tx`set local row_security = on`;
    assert.equal((await tx`select * from public.privacy_map_gaps()`).length, 0);
  });
  await admin.begin(async tx => {
    await tx`alter table notification_delivery_outcomes add column unclassified text references tenants(id)`;
    const gaps = await tx.savepoint(async read => {
      await read`set local role interdomestik_privacy_owner`;
      await read`set local row_security = on`;
      return await read`select gap from public.privacy_map_gaps() where table_name='notification_delivery_outcomes' order by gap`;
    });
    assert.deepEqual(
      gaps.map(({ gap }) => gap),
      ['text column', 'unread foreign key']
    );
    await tx`reset role`;
    await tx`alter table notification_delivery_outcomes drop column unclassified`;
  });
  await assert.rejects(
    admin.begin(async tx => {
      await tx`set local role interdomestik_privacy_lookup`;
      await tx`select set_config('app.current_access_tenant_id', ${home}, true)`;
      await tx`select id from public.notification_delivery_outcomes`;
    }),
    denied
  );
  const [posture] = await admin`select c.relrowsecurity, c.relforcerowsecurity,
    p.proowner = c.relowner as same_owner, p.prosecdef,
    has_function_privilege(${runtimeRole}, p.oid, 'EXECUTE') as runtime_execute
    from pg_class c join pg_trigger t on t.tgrelid=c.oid join pg_proc p on p.oid=t.tgfoid
    where c.oid='public.notification_delivery_outcomes'::regclass and t.tgname='notification_delivery_outcomes_guard'`;
  assert.deepEqual(
    { ...posture },
    {
      relrowsecurity: true,
      relforcerowsecurity: true,
      same_owner: true,
      prosecdef: false,
      runtime_execute: false,
    }
  );
}

async function proveE2eReservation(tx: TransactionSql, role: string) {
  const [posture] = await tx`select current_user as role, rolsuper or rolbypassrls as bypass
    from pg_roles where rolname = current_user`;
  assert.deepEqual({ ...posture }, { role, bypass: false });
  const id = randomUUID();
  const insert = () => tx`
    insert into public.notification_delivery_outcomes (tenant_id, id, kind, channel)
    values ((select current_setting('app.current_access_tenant_id', true))::text,
      ${id}, 'password_reset', 'email')
    on conflict (tenant_id, id) do nothing
    returning id, kind, channel, state, cause_code as "causeCode", attempts,
      created_at as "createdAt", updated_at as "updatedAt", finished_at as "finishedAt",
      tenant_id as "tenantId"
  `;
  await tx`select pg_sleep(0.01)`;
  const [reservation] = await insert();
  assert.ok(reservation);
  assert.equal(reservation.id, id);
  assert.equal(reservation.tenantId, home);
  assert.equal(reservation.state, 'reserved');
  assert.equal(reservation.attempts, 0);
  assert.deepEqual(reservation.updatedAt, reservation.createdAt);
  const [clock] = await tx`select ${reservation.createdAt}::timestamptz >
    transaction_timestamp() as "afterStart"`;
  assert.equal(clock.afterStart, true);
  assert.equal((await insert()).length, 0);
  return id;
}

async function proveAuthOutcomeHold(kind: 'activation' | 'sign_in_code') {
  const { authorizeDeliveryOutcome, finishDeliveryOutcome, reserveDeliveryOutcome } =
    await import('../../domain-communications/src/notification-deliveries/outcomes');
  const input = { id: randomUUID(), kind, channel: 'email' } as const;
  const deadline = '2099-01-01T00:00:00Z';
  const initial = await withOutcomeRuntime(home, tx => reserveDeliveryOutcome(tx, input));
  assert.ok(initial.inserted);

  await assert.rejects(
    withOutcomeRuntime(home, tx => authorizeDeliveryOutcome(tx, input, deadline)),
    /Missing delivery reservation/u
  );
  assert.equal(
    await withOutcomeRuntime(foreign, tx =>
      authorizeDeliveryOutcome(tx, initial.reservation, deadline)
    ),
    undefined
  );
  const lease = await withOutcomeRuntime(home, tx =>
    authorizeDeliveryOutcome(tx, initial.reservation, deadline)
  );
  assert.ok(lease);
  const held = await withOutcomeRuntime(home, tx =>
    finishDeliveryOutcome(
      tx,
      input.id,
      { state: 'unconfirmed', causeCode: 'acceptance_unknown' },
      lease.leaseToken
    )
  );
  assert.ok(held);
  assert.equal(held.state, 'unconfirmed');
  assert.equal(held.causeCode, 'acceptance_unknown');
  assert.equal(held.attempts, 1);
  assert.deepEqual(await withOutcomeRuntime(home, tx => reserveDeliveryOutcome(tx, input)), {
    inserted: false,
    outcome: held,
  });
  assert.equal(
    await withOutcomeRuntime(home, tx =>
      authorizeDeliveryOutcome(tx, initial.reservation, deadline)
    ),
    undefined
  );
}

async function proveVerificationKindDenied(admin: Sql) {
  await assert.rejects(
    restricted(
      admin,
      home,
      tx => tx`
      insert into public.notification_delivery_outcomes (tenant_id, id, kind, channel)
      values (${home}, ${randomUUID()}, 'email_verification', 'email')
    `
    ),
    { code: '23514', constraint_name: 'notification_delivery_outcomes_kind_ck' }
  );
}

test('WP-11 outcome rights, privacy classification and exact lease under PostgreSQL', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase('wp11_outcomes', async admin => {
    const [existing] = await admin`select 1 from pg_roles where rolname=${runtimeRole}`;
    const role = quoteIdentifier(runtimeRole);
    if (!existing)
      await admin.unsafe(`create role ${role} nologin noinherit nosuperuser nobypassrls`);
    try {
      await migrateJournalBeforeNotificationDeliveries(admin, outcomeJournal);
      await runSequentially(sponsorCheckpointGrants, async ([table, column]) => {
        await admin`grant update (${admin(column)}) on public.${admin(table)} to ${admin(runtimeRole)}`;
      });
      await migrateJournalThrough(admin, outcomeJournal, '0132_wp12_recipient_proof');
      await proveCutoverCount(admin);
      await proveLegacyHold(admin, admin, outcomeJournal, true);
      await migrateJournalAfter(admin, outcomeJournal, outcomesHoldTag);
      await proveRights((tenant, work) => restricted(admin, tenant, work));
      await proveVerificationKindDenied(admin);
      await withNotificationRuntime(admin, async () => {
        await proveOutcomeCommands(admin);
        await proveLateOutcomeAuthorization(admin);
        await proveClaimDeliveryAudits(admin);
        await proveClosedDeliveryCodes(admin);
        await proveCashMail(admin);
        await runSequentially(['activation', 'sign_in_code'] as const, proveAuthOutcomeHold);
        await proveRestrictedAuthDelivery(t);
      });
      await proveMapAndWrongRole(admin);
      await withE2eRuntimeGrants(admin, async e2e => {
        const scope = <T>(tenant: string, work: (tx: TransactionSql) => Promise<T>) =>
          admin.begin(async tx => {
            await tx.unsafe(`set local role ${quoteIdentifier(e2e)}`);
            await tx`set local row_security = on`;
            await tx`select set_config('app.current_access_tenant_id', ${tenant}, true)`;
            return work(tx);
          });
        const id = await scope(home, tx => proveE2eReservation(tx, e2e));
        await scope(foreign, tx => assertForeignOutcomeHidden(tx, id));
        await proveRights(scope);
      });
    } finally {
      if (!existing) {
        await admin.unsafe(`drop owned by ${role}`);
        await admin.unsafe(`drop role ${role}`);
      }
    }
  });
});
