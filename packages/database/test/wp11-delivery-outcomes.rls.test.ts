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
import { scratchServerMissing, withScratchDatabase } from './pg/scratch-database';
import { quoteIdentifier } from './rls-test-connection';
import { withMigrationOwner } from './runtime-grants-fixture';
import { foreign, home, proveLegacyHold } from './wp11-delivery-outcomes-hold.proof';
import {
  proveOutcomeCommands,
  proveOutcomeReservation,
} from './wp11-delivery-outcomes-commands.proof';
import { proveClaimDeliveryAudits } from './wp11-delivery-outcomes-claim.proof';
import { restricted, runtimeRole } from './wp11-notification-deliveries-rls.fixture';

type Scope = (tenant: string, work: (tx: TransactionSql) => Promise<void>) => Promise<void>;
const denied = { code: '42501' };
const journal = fileURLToPath(new URL('../drizzle/', import.meta.url));

async function proveRights(scope: Scope) {
  // This deliberately supplies a foreign tenant through SQL to probe WITH CHECK.
  await assert.rejects(
    scope(foreign, async tx => {
      await tx`insert into notification_delivery_outcomes
        (tenant_id,id,kind,channel) values (${home},${randomUUID()},'password_reset','email')`;
    }),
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
        scope(home, async tx => {
          await tx.unsafe(statement);
        }),
        denied,
        statement
      );
    }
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

test('WP-11 outcome rights, privacy classification and exact lease under PostgreSQL', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withScratchDatabase('wp11_outcomes', async admin => {
    const [existing] = await admin`select 1 from pg_roles where rolname=${runtimeRole}`;
    const role = quoteIdentifier(runtimeRole);
    if (!existing)
      await admin.unsafe(`create role ${role} nologin noinherit nosuperuser nobypassrls`);
    try {
      await migrateJournalBeforeNotificationDeliveries(admin, journal);
      await runSequentially(sponsorCheckpointGrants, async ([table, column]) => {
        await admin`grant update (${admin(column)}) on public.${admin(table)} to ${admin(runtimeRole)}`;
      });
      await migrateJournalThrough(admin, journal, '0132_wp12_recipient_proof');
      await proveLegacyHold(admin, admin, journal, true);
      const runtime: Scope = (tenant, work) => restricted(admin, tenant, work);
      await proveRights(runtime);
      await proveOutcomeCommands(admin);
      await proveClaimDeliveryAudits(admin);
      await proveMapAndWrongRole(admin);
      await withE2eRuntimeGrants(admin, async e2e => {
        await proveOutcomeReservation(admin, e2e);
        await proveRights((tenant, work) =>
          admin.begin(async tx => {
            await tx.unsafe(`set local role ${quoteIdentifier(e2e)}`);
            await tx`set local row_security = on`;
            await tx`select set_config('app.current_access_tenant_id', ${tenant}, true)`;
            return work(tx);
          })
        );
      });
    } finally {
      if (!existing) {
        await admin.unsafe(`drop owned by ${role}`);
        await admin.unsafe(`drop role ${role}`);
      }
    }
  });
});

test('WP-11 migration 0133 holds both tenants as a plain PostgreSQL owner', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('outcomes-predecessor', async (owner, admin) => {
    await proveLegacyHold(admin, owner, journal, false);
    await proveRights((tenant, work) => restricted(admin, tenant, work));
    await proveOutcomeReservation(admin, runtimeRole);
  });
});
