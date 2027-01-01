import test from 'node:test';
import { scratchServerMissing } from './pg/scratch-database';
import { withMigrationOwner } from './runtime-grants-fixture';
import { proveOutcomeReservation } from './wp11-delivery-outcomes-commands.proof';
import { proveLegacyHold } from './wp11-delivery-outcomes-hold.proof';
import { outcomeJournal, proveRights } from './wp11-delivery-outcomes-rls.fixture';
import { proveSponsorHold } from './wp11-sponsor-hold.proof';
import { restricted, withNotificationRuntime } from './wp11-notification-deliveries-rls.fixture';

test('WP-11 migration 0133 holds both tenants as a plain PostgreSQL owner', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('outcomes-predecessor', async (owner, admin) => {
    await proveLegacyHold(admin, owner, outcomeJournal, false);
    await proveRights((tenant, work) => restricted(admin, tenant, work));
    await withNotificationRuntime(admin, async () => {
      await proveOutcomeReservation(admin);
    });
  });
});

test('WP-11 migration 0135 atomically holds sponsor mail across tenants with invariant rights', async t => {
  const missing = scratchServerMissing('REQUIRE_RLS_INTEGRATION');
  if (missing) return t.skip(missing);
  await withMigrationOwner('outcomes-predecessor', proveSponsorHold);
});
