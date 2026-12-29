# Runtime grants for 0133

This inventory continues the [runtime grant register](runtime-grants.md).

## 0133 notification delivery outcomes relations

| Relation                         | SELECT                                                                                           | INSERT                         | UPDATE                                         | DELETE | Evidence                                                                         |
| -------------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------ | ---------------------------------------------- | ------ | -------------------------------------------------------------------------------- |
| `notification_delivery_outcomes` | `tenant_id, id, kind, channel, state, cause_code, attempts, created_at, updated_at, finished_at` | `tenant_id, id, kind, channel` | `state, cause_code, lease_token, finish_lease` | —      | Forced access-tenant row security. The trigger validates and stamps transitions. |

## 0133 notification delivery outcomes routines

| Public routine                          | EXECUTE | Evidence                                                |
| --------------------------------------- | ------- | ------------------------------------------------------- |
| `guard_notification_delivery_outcome()` | —       | Trigger only. Runtime and privacy roles cannot execute. |

Migration 0133 replaces the runtime ACL to provision the outcome table. The claim delivery marker uses the existing `last_error_code` field and grant. The release configuration needs catalog attestations before and after the migration.

The unique index pairs `tenant_id` with `id`. The insert trigger stamps `created_at` and `updated_at` at insert time. The SQL-managed list index keeps descending creation time and descending UUID text under the `"C"` collation.

### 0133 claim delivery cutover

1. Close and drain old scheduled and targeted claim dispatchers, individual renewal senders, the failed-delivery list and count, and redrive. With those paths closed, run this read-only query as the PostgreSQL maintenance login with `BYPASSRLS` or `SUPERUSER` across all tenants. Any nonzero count stops cutover until a person has decided every matching row. The renewal count includes `resend_pre_acceptance` recorded by older senders after an HTTP 200.

```sql
select
  (select count(*) from public.notification_deliveries d
   where d.state in ('claimed', 'failed')
      or (d.state = 'queued' and (d.attempts <> 0 or d.transport is not null
        or d.last_error_code is not null or exists (
          select from public.audit_log a
          where a.tenant_id = d.tenant_id and a.entity_id = d.id
            and a.action = 'notification.delivery_redriven'
        )))) as claim_hold,
  (select count(*) from public.membership_renewal_notices
   where authorized_at is not null and state not in ('sent', 'skipped')) as authorized_renewals,
  (select count(*) from public.notification_deliveries
   where state = 'queued' and attempts > 0) as queued_with_attempt;
```

2. Apply 0133 while access is closed. Reopen dispatch, the list and count, and redrive only after all active deployments use the marker-aware reader and writer.
3. Before rolling back the application, close and drain these paths again. Keep dispatch, the list and count, and redrive closed for the duration of the rollback. Reopen only once every active reader and writer is marker-aware again. Keep redrive closed until rows with `dispatch_authorized`, `acceptance_unknown`, or `finish_missing` are reconciled.

A database backstop for separate review is a `BEFORE UPDATE` trigger rejecting `failed → queued` when the old row carries one of those codes. It would need no new runtime grant or change to the retained Drizzle schema file. It would still require a separate SQL migration and managed-object review. The cutover above is required for 0133.

### 0133 measurements on Z620

Run these focused checks on the disposable PostgreSQL fixtures.

```sh
REQUIRE_RLS_INTEGRATION=1 pnpm --filter @interdomestik/database exec node --import tsx --test --test-concurrency=1 test/wp11-delivery-outcomes.rls.test.ts test/wp11-delivery-outcomes-owner.rls.test.ts test/wp11-notification-consumer-rls.test.ts
REQUIRE_JOURNAL_SCHEMA_PARITY=1 pnpm --filter @interdomestik/database exec node --import tsx --test --test-concurrency=1 test/pg/journal-schema-parity.test.ts test/pg/privacy-read-release.test.ts
```

The restricted-role tests cover shared UUIDs, trigger timestamps, grants, lease transitions, the legacy hold and marker-aware consumers. The journal parity test checks the SQL-managed list index and reports the live catalog values for the three functions and the trigger in `scripts/ci/sql-managed-objects.d/0133.json`. The privacy release test reports the four privacy roles' rights fingerprint at ledger count 134. Copy the measured `privacy_map_gaps()` definition hash into the 0133 privacy anchor as well.

Run `pnpm --filter @interdomestik/database exec node --import tsx --test --test-name-pattern='full journal' test/pg/seed-golden-first-build-baseline.test.ts` with the stock PG16 and the PG17.12 Supabase-shaped seed fixtures. Its mismatch report includes the observed schema fingerprint for `src/seed-first-build/baseline.ts`. Use the PG17.12 value in `test/pg17/staging-fresh-release.fixture.ts` too.

Run the following read-only command as the release migration owner on the idle, disposable PG17.12 fixture with its runtime role provisioned. Use the result at ledger count 133 for `baseline` and the result at count 134 for `final` under `runtimeGrantsAclSha256.0133_wp11_delivery_outcomes` in the release configuration.

```sh
pnpm --filter @interdomestik/database exec tsx -e '
  import { withDisposableClient } from "./src/disposable-client";
  import { inspectReleaseRuntimeAcl } from "./src/release-runtime-acl";
  import { inspectReleaseRuntime } from "./src/release-runtime-posture";
  import { sha256 } from "./src/release-migration-journal";

  void withDisposableClient(process.env.DATABASE_URL ?? "", { applicationName: "wp11_acl_measurement" }, client =>
    client.begin(async sql => {
      await sql`set transaction read only`;
      await sql`set local search_path = pg_catalog, pg_temp`;
      const [{ count }] = await sql`select count(*)::int as count from drizzle.__drizzle_migrations`;
      if (count !== 133 && count !== 134) throw new Error("Expected ledger through 0132 or 0133");
      const posture = await inspectReleaseRuntime(sql);
      const acl = await inspectReleaseRuntimeAcl(sql);
      console.log(count, sha256(JSON.stringify({ posture, acl })));
    })
  ).catch(() => { process.exitCode = 1; });
'
```
