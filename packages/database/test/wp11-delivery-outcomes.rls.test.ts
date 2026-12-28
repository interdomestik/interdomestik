import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import type { Sql, TransactionSql } from 'postgres';

import { withE2eRuntimeGrants } from './e2e-runtime-role.fixture';
import { sponsorCheckpointGrants } from '../src/release-sponsor-checkpoint';
import { runSequentially } from './in-order';
import {
  migrateJournalBeforeNotificationDeliveries,
  migrateJournalThrough,
} from './journal-prefix.support';
import { migrateJournal, scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { quoteIdentifier } from './rls-test-connection';
import { restricted, runtimeRole } from './wp11-notification-deliveries-rls.fixture';

type Scope = <T>(tenant: string, work: (tx: TransactionSql) => Promise<T>) => Promise<T>;
const home = 'outcome-home';
const foreign = 'outcome-foreign';
const denied = { code: '42501' };
const badTransition = { code: '23514' };

async function reserve(tx: TransactionSql, tenant: string, id: string) {
  return tx`insert into notification_delivery_outcomes (tenant_id,id,kind,channel)
    values (${tenant},${id},'password_reset','email')
    on conflict (tenant_id,id) do nothing returning id,state,attempts,created_at,updated_at`;
}

async function authorize(tx: TransactionSql, id: string, token: string) {
  return tx`update notification_delivery_outcomes set state='dispatching',lease_token=${token}
    where id=${id} returning id,state,attempts`;
}

async function proveRights(scope: Scope) {
  const id = randomUUID();
  const [inserted] = await scope(home, tx => reserve(tx, home, id));
  assert.equal(inserted.state, 'reserved');
  assert.equal(inserted.attempts, 0);
  assert.deepEqual(inserted.updated_at, inserted.created_at);
  assert.equal((await scope(home, tx => reserve(tx, home, id))).length, 0);
  assert.equal(
    (await scope(foreign, tx => tx`select id from notification_delivery_outcomes where id=${id}`))
      .length,
    0
  );
  assert.equal((await scope(foreign, tx => authorize(tx, id, randomUUID()))).length, 0);
  await assert.rejects(
    scope(foreign, tx => reserve(tx, home, randomUUID())),
    denied
  );
  await runSequentially(
    [
      'select lease_token, finish_lease, lease_until from notification_delivery_outcomes',
      'update notification_delivery_outcomes set created_at = now() where false',
      'update notification_delivery_outcomes set tenant_id = current_user where false',
      'delete from notification_delivery_outcomes where false',
      'truncate notification_delivery_outcomes',
      "insert into notification_delivery_outcomes (tenant_id,id,kind,channel,state) values ('outcome-home', gen_random_uuid(), 'password_reset','email','sent')",
    ],
    async statement => {
      await assert.rejects(
        scope(home, tx => tx.unsafe(statement)),
        denied,
        statement
      );
    }
  );
}

async function proveSharedId(scope: Scope) {
  const id = randomUUID();
  const read = (tenant: string) =>
    scope(
      tenant,
      tx => tx`select tenant_id, state from notification_delivery_outcomes where id=${id}`
    );
  const finish = (tenant: string, proof: string) =>
    scope(
      tenant,
      tx => tx`update notification_delivery_outcomes set state='sent',finish_lease=${proof}
      where id=${id} returning tenant_id,state`
    );
  await scope(home, async tx => {
    await tx`select pg_sleep(0.01)`;
    assert.equal((await reserve(tx, home, id)).length, 1);
    const [stamp] = await tx`select created_at > transaction_timestamp() as after_start,
      updated_at = created_at as same_stamp from notification_delivery_outcomes where id=${id}`;
    assert.equal(stamp.after_start, true);
    assert.equal(stamp.same_stamp, true);
  });
  assert.equal((await scope(foreign, tx => reserve(tx, foreign, id))).length, 1);
  assert.deepEqual([...(await read(home))], [{ tenant_id: home, state: 'reserved' }]);
  assert.deepEqual([...(await read(foreign))], [{ tenant_id: foreign, state: 'reserved' }]);
  const homeProof = randomUUID();
  const foreignProof = randomUUID();
  assert.equal((await scope(home, tx => authorize(tx, id, homeProof))).length, 1);
  assert.deepEqual([...(await read(foreign))], [{ tenant_id: foreign, state: 'reserved' }]);
  assert.equal((await scope(foreign, tx => authorize(tx, id, foreignProof))).length, 1);
  await assert.rejects(finish(foreign, homeProof), badTransition);
  assert.deepEqual([...(await finish(home, homeProof))], [{ tenant_id: home, state: 'sent' }]);
  assert.deepEqual([...(await read(foreign))], [{ tenant_id: foreign, state: 'dispatching' }]);
  assert.deepEqual(
    [...(await finish(foreign, foreignProof))],
    [{ tenant_id: foreign, state: 'sent' }]
  );
}

async function proveTransitions(admin: Sql, scope: Scope) {
  const id = randomUUID();
  await scope(home, tx => reserve(tx, home, id));
  await assert.rejects(
    scope(home, tx => tx`update notification_delivery_outcomes set state='sent' where id=${id}`),
    badTransition
  );
  await assert.rejects(
    scope(
      home,
      tx =>
        tx`update notification_delivery_outcomes set state='failed',cause_code='schedule_expired' where id=${id}`
    ),
    badTransition
  );
  const token = randomUUID();
  const results = await Promise.allSettled([
    scope(home, tx => authorize(tx, id, token)),
    scope(home, tx => authorize(tx, id, token)),
  ]);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.equal(results.filter(result => result.status === 'rejected').length, 1);
  const finish = (proof: string) =>
    scope(
      home,
      tx =>
        tx`update notification_delivery_outcomes set state='sent',finish_lease=${proof} where id=${id}`
    );
  await assert.rejects(finish(randomUUID()), badTransition);
  // Age the lease in the fixture while restoring the invoker guard in the same transaction.
  await admin.begin(async tx => {
    await tx`alter table notification_delivery_outcomes disable trigger notification_delivery_outcomes_guard`;
    await tx`update notification_delivery_outcomes set
      created_at = statement_timestamp() - interval '5 minutes',
      updated_at = statement_timestamp() - interval '4 minutes',
      lease_until = statement_timestamp() - interval '2 minutes' where id=${id}`;
    await tx`alter table notification_delivery_outcomes enable trigger notification_delivery_outcomes_guard`;
  });
  await assert.rejects(finish(token), badTransition);
  const [held] = await scope(
    home,
    tx =>
      tx`update notification_delivery_outcomes set state='unconfirmed',cause_code='finish_missing'
      where id=${id} returning state,attempts,updated_at,finished_at`
  );
  assert.equal(held.state, 'unconfirmed');
  assert.equal(held.attempts, 1);
  assert.deepEqual(held.finished_at, held.updated_at);
  await assert.rejects(
    scope(home, tx => authorize(tx, id, randomUUID())),
    badTransition
  );
}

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

async function applyOutcomesMigration(admin: Sql, journal: string) {
  await admin`insert into "user" (id, tenant_id, name, email, "emailVerified", "createdAt", "updatedAt")
    values ('legacy-user', ${home}, 'Test user', 'legacy-outcomes@example.test', false, now(), now())`;
  await admin`insert into claim (id, tenant_id, "userId", title, category, "companyName", case_lifecycle_state)
    values ('legacy-claim', ${home}, 'legacy-user', 'Test claim', 'vehicle', 'Test company', 'submitted')`;
  await admin`insert into notification_deliveries
    (id, tenant_id, idempotency_key, kind, channel, recipient_user_id, claim_id, facts,
      state, attempts, lease_until, terminal_at, last_error_code, last_error_detail)
    values
      ('legacy-claimed', ${home}, 'claimed', 'claim_submitted', 'email', 'legacy-user',
        'legacy-claim', '{}', 'claimed', 1, now(), null, null, null),
      ('legacy-failed', ${home}, 'failed', 'claim_submitted', 'email', 'legacy-user',
        'legacy-claim', '{}', 'failed', 1, null, now(), 'smtp_rejected', 'old detail'),
      ('legacy-touched', ${home}, 'touched', 'claim_submitted', 'email', 'legacy-user',
        'legacy-claim', '{}', 'queued', 1, null, null, null, null),
      ('legacy-fresh', ${home}, 'fresh', 'claim_submitted', 'email', 'legacy-user',
        'legacy-claim', '{}', 'queued', 0, null, null, null, null)`;
  await migrateJournal(admin, journal);
  const rows = await restricted(
    admin,
    home,
    tx => tx`select id from notification_deliveries
    where state='failed' and last_error_code='acceptance_unknown' and lease_until is null
      and terminal_at is not null and last_error_detail is null order by id`
  );
  assert.deepEqual(
    rows.map(row => row.id),
    ['legacy-claimed', 'legacy-failed', 'legacy-touched']
  );
  const fresh = await restricted(
    admin,
    home,
    tx => tx`select state, last_error_code
    from notification_deliveries where id='legacy-fresh'`
  );
  assert.deepEqual([...fresh], [{ state: 'queued', last_error_code: null }]);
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
      const journal = fileURLToPath(new URL('../drizzle/', import.meta.url));
      await migrateJournalBeforeNotificationDeliveries(admin, journal);
      await runSequentially(sponsorCheckpointGrants, async ([table, column]) => {
        await admin`grant update (${admin(column)}) on public.${admin(table)} to ${admin(runtimeRole)}`;
      });
      await migrateJournalThrough(admin, journal, '0132_wp12_recipient_proof');
      await admin`insert into tenants (id,name,legal_name,country_code)
        values (${home},${home},${home},'MK'),(${foreign},${foreign},${foreign},'MK')`;
      await applyOutcomesMigration(admin, journal);
      const runtime: Scope = (tenant, work) => restricted(admin, tenant, work);
      await proveRights(runtime);
      await proveSharedId(runtime);
      await proveTransitions(admin, runtime);
      await proveMapAndWrongRole(admin);
      await withE2eRuntimeGrants(admin, e2e =>
        proveRights((tenant, work) =>
          admin.begin(async tx => {
            await tx.unsafe(`set local role ${quoteIdentifier(e2e)}`);
            await tx`set local row_security = on`;
            await tx`select set_config('app.current_access_tenant_id', ${tenant}, true)`;
            return work(tx);
          })
        )
      );
    } finally {
      if (!existing) {
        await admin.unsafe(`drop owned by ${role}`);
        await admin.unsafe(`drop role ${role}`);
      }
    }
  });
});
