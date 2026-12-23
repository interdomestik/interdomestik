# MODULE — `packages/database`

## Member sign-in fence

Auth owns the forced-RLS `member_sign_in_fences` relation. Presence closes one Better Auth ID.
The deferred foreign key permits reservation before profile creation in a single transaction.
Office provisioning must require that reservation at commit when introduced in PR 3.
This migration grants no reservation or activation capability to runtime or provider roles.
Database guards protect the mailbox and reject account and session writes for closed users,
including reassignment. Revert before provisioning with an empty relation only. Once populated,
retain both the guards and a fence-aware application on any rollback.

Module contract, adopted from the review of 2026-11-13 (run A). Paths that begin with `A/` or `inputs/` cite the review record, which is kept outside this repository. Written by a helper on Opus 5.5 from the R1 reports and the code at `ef1bd0ef5`; reviewed by the main session on Fable 5.2, which re-read: the tenant transaction and its settings, the two pools, the rule against a second transaction inside the first, the build invariant and the list of row-policy tests. The counts of call sites and the other invariants are those of the R1 reports and were not re-read. Rules of `AGENTS.md` that bind this area: R-06, R-12, R-13, R-16, R-17, R-35. Line numbers into `docs/engineering/DIRECTION.md` are those of 2026-11-17, 01:00Z; the work-package numbers are the stable reference. **Corrected in R3 (2026-11-17)** after the independent review of R2b (comment R2b-C03): every statement of this file was checked against the pinned commit and the active finding records by a helper on Opus 5.5 (`A/raw/R3/modules/modcheck.md`), and the main session re-read the lines behind each correction it took. "Owned" means the package whose exported commands should write a table; `packages/database` declares every table and owns commands for the pilot category of `tenant_settings` (R-16).

## Responsibility

Declares the schema (46 schema files, 99 `pgTable` calls — MEASURED, `rg -c 'pgTable\(' packages/database/src/schema/*.ts` — for 97 table names, because `claim_messages` and `claim_counters` are declared twice, DATA-09), owns the two connection pools, and is the only place that opens a tenant transaction with the row-security settings. It also owns migrations, seeds, the seed-target guard and the pilot switch settings.

### WP-10 pilot role management, expand

Migration `0126_k1_pilot_role_writer` installs a dormant, singleton tenant and branch binding and a dedicated role writer. The five pilot roles are `member`, `agent`, `staff`, `branch_manager` and `tenant_admin`. The database checks the locked primary role of the actor and a live Better Auth session. The dedicated command login trusts the server to supply the authenticated session ID. The command owner has a column-scoped session grant that excludes the token. A platform operator also needs a live, individually issued delegation for this tenant and session with the `pilot_role_management` purpose. A successful role change and its unique operation receipt commit together. Retry a confirmed deadlock or serialization rollback once with the same key and fresh checks. After an unknown commit, a matching receipt confirms the result and an absent receipt is inconclusive.

The release owner alone writes `pilot_role_binding.legacy_role_writers_closed` during the later fenced production contract phase. Binding activation scans both role stores and verifies that the recorded branch is the sole active branch of the entity. CI and E2E leave the binding empty outside isolated boundary proofs. Staging seeds and predecessor rehearsals run before activation against the unbound database. Production excludes fixture seeds. Once armed, the setting closes direct role writes from sponsor provisioning, lead conversion, checkout reconciliation, Better Auth signup and seeds. Approved pilot enrollment uses the roster command. The checkout receipt records a failed reconciliation for follow-up. Pilot user deletes are refused, including deletes that would cascade to `user_roles`. Existing profile writes can continue.

Provision `K1_ROLE_COMMAND_DATABASE_URL` with a login that inherits only `interdomestik_k1_role_call`. The action uses this connection for the two fixed role routines with two-second lock and eight-second statement timeouts. Both routines resolve an operator's operating tenant from the live delegation bound to their actor and session. Give the roster login `interdomestik_k1_roster_call` and the separate approval issuer `interdomestik_k1_approval`. The roster command locks the open sales setting, approved import list, active legal entity and exact pending import row. For prior-paid lists it requires Read Committed and calls a Boolean helper owned by the enrolled release migration principal after locking the list against revision inserts. The helper admits the latest approved revision for the exact list identity. It refuses when the migration principal cannot see through forced RLS. At 0126 the WP-07 journal has zero policies. The 0127 runtime policies confer no K1 authority. The issuer can record one approval per tenant and import row and binds the row and identity in the SHA-256 digest of the PostgreSQL JSON array `[tenant, branch, legalEntityId, listId, decidedDigest, importRowId, userId, name, normalizedEmail]`. The command consumes the identity approval and binds the import row to the new classified member in the same transaction.

The migration-generation command includes the K1 table declarations alongside the shared schema. The K1 declarations stay outside the application schema barrel. The K1 action calls the command through the database package entry point. The connection preflight module opens the dedicated command transaction. `pilot-role-connection.ts` verifies the effective login before the command runs in that transaction.

The release migration CLI verifies the binding on every ledger inspection. Omit `k1BindingSha256` in the independently controlled owner config for a predecessor or empty expand. Before 0126, a binding table must be absent or provably empty. After owner activation, require the lowercase SHA-256 of UTF-8 `JSON.stringify([true, tenantId, branchId])` measured from the separately approved identities. The manifest binds that expectation to the release. Admit only the exact singleton with legacy writers closed, an active tenant and its sole active branch, with multi-branch disabled. Verification never arms or disarms K1.

For both empty and armed 0126, require four ordinary, standalone K1 tables and read the binding from the parent alone. Verify every policy on the relations used by K1, including restrictive policies with unrelated names, alongside the journal, routines, triggers and privileges. The PG17.12 CLI proofs exercise predecessor, inheritance, policy and branch drift, armed contract and recovery inspections and a separate compatible candidate tree.

Migration 0036 targets PUBLIC on stock PostgreSQL and the two client roles on a Supabase-shaped cluster. Select the K1 policy pin from the presence of `anon` and `authenticated` in the role catalog. Refuse a partial pair. Preserve quoted policy text when normalizing schema qualifiers.

Rollback during expand is an application rollback with the binding still empty. Retain the database objects and receipts. After activation, rehearse only a separately approved contract-compatible release under the owner’s writer fence, against the same ledger and armed binding pin. An empty-only predecessor is ineligible. Keep the permanent binding and receipts intact.

The seed runner uses the internal `src/seed-receipt.ts` module to build and print receipts. The module uses no database client.

`runGoldenFirstBuild` in `src/seed-golden/index.ts` handles golden runs without `--reset`. It binds
the admin and writer to one effective target and admits only the reviewed staging endpoint on hosted
runs before importing the writer through the seed-target guard. The internal `src/seed-first-build/`
modules receive the checked writer or its transaction. The golden entry point keeps claim issuance
and validation private. Both transactions pin `search_path = public` locally before any session
check or row probe.
They verify the effective path, absence of a temporary schema, and public resolution of every
inventory relation. Every no-reset decision requires a writer that can see all rows and uses the
origin replication role. Before probing rows the runner verifies that the receipt, user, tenant, and
claim counter relations are ordinary local tables, and refuses foreign tables and inheritance edges
involving public tables. A full release ledger, the reviewed PostgreSQL-major schema fingerprint
(including inheritance edges), and exact populated and empty table checks qualify the journal baseline
in the claim transaction. The claim commits before
fixtures start. The fixture transaction repeats the writer-session checks, locks and verifies the claim
row, and commits the fixtures and the token-bound receipt update together.
Both transactions set and verify `synchronous_commit = on` locally. The first build preserves the two
journal tenants and runs no fixture cleanup. Every golden run without `--reset` that writes fixtures
must verify the journal baseline. With no receipt, users, or tenants, the runner blocks with
`not-journal-baseline` because migration 0008 establishes both journal tenants. An ordinary receipt
qualifies for a skip only when a user row is visible.

The baseline keeps deeply frozen row projections in `src/seed-first-build/baseline-rows.ts`.
The PostgreSQL-major fingerprints and table metadata live in `src/seed-first-build/baseline.ts`.

The hosted operation requires an exclusive writer from preflight through the final commit. Stop the
app, keep the owner credential exclusive, and disable Data API exposure per the owner runbook.
The claim coordinates cooperating seed processes. After an interruption or receipt failure, the
owner reconciles the receipt and fixtures read-only before retrying, resetting, or using an older
CLI. Roll back the code by reverting the change after that reconciliation. This introduces no schema
migration.

The golden no-reset decision blocks on read errors. The legacy path for golden with `--reset` and
other modes still treats some receipt and data-read failures as empty on disposable targets. The CLI
obtains the legacy receipt writer through the same process-bound guard as the fixture writers.

The WP-16.1 release journal path splits the owner migration run at `0104_wp07_rate_verification_age` to verify the ten direct column grants required by migration 0105. Abandonment verifies the original checkpoint transaction and reads the reversal intents under the same target lock. It requires every prior reversal to be confirmed aborted. A committed reversal consumes the original attempt, and the runner publishes the reversal receipt after verifying the reversal's own commit.

The WP-15 evidence store must durably append each pending intent before its reversal commits and retain all intents across retries, restarts and receipt publication. `readReversalIntents` must return all retained reversal IDs for the target and grant attempt, including delayed appends and intents retained after recorder errors. It must return an empty list only when no intents exist and propagate storage errors. The runner requires the current reversal ID in the returned list before committing.

The runner records the ACL and guards at the verified journal boundaries immediately before and after migration `0111`, which owns the sponsor runtime ACL, legacy ID-grant reconciliation, and the three runtime ID-update guards. Journal parity exercises the release path on a disposable PostgreSQL 16 database.

The owner CLI supplies its confined journal, locked transaction and expand boundary to the sponsor runner. The checkpoint and the journal entries commit together on this path. The CLI retains checkpoint and ACL records in the owner evidence store and binds their digest to the expand manifest.

For the DATA-03 pilot, staging and production schema migrations run only through the owner-operated [release migration CLI](../../docs/release/migration-phase.md). Reserve the shared migration credential for that entry point. Run it from an independently pinned, reviewed checkout with its verifier, registry and trusted dependencies. Supply the reviewed candidate journal and SQL as data. The owner runner durably reserves the authenticated nonce before checking the candidate, manifest or database. It also records attempts reaching the locked database in `drizzle.__release_contract_attempts` alongside the migration ledger. Disposable migration uses `src/migrate.ts`. The PostgreSQL journal-parity lane exercises the owner CLI against disposable databases.

The release runner's internal `scripts/ci/migration-phase/safe-codes.json` lists the only error messages it may print verbatim. Other errors are reported as `MIGRATION_PHASE_FAILED`.

The internal `src/release-migration-journal.ts` reads and validates the candidate journal against the pinned phase registry. `src/release-migrations.ts` re-exports the journal reader and coordinates phase execution. The journal-parity lane runs the synthetic phase and WP-07 candidate suites using shared journal, CLI and approval fixtures.

The internal `src/release-foreign-owner-admissions.ts` pins the exact `0114` entry and its seven function definitions. On the qualified PostgreSQL owner CLI path, the public catalog probe checks the two dedicated owners, their memberships and cluster-wide ownership dependencies. The runner requires zero of the pinned identities through `0113` and all seven once the verified ledger includes `0114`. The generic migration kernel retains the zero-foreign-owner probe; the release path admits PostgreSQL 17 only. No package export or migration supplies admission policy. A new foreign-owner admission stays an owner decision.

The internal `src/release-migration-path.mts` confines journal and runner inputs to their declared roots after resolving symlinks. Contract deployment attestation uses the exact immutable HTTPS hostnames pinned in the owner configuration and refuses redirects.

## WP-08 dormant payment facts

`membership_payments` binds a single numbered cash receipt or bank invoice to the existing port sale, its tenant, legal entity, channel and amount. The custody, settlement, reconciliation and office close tables record separate facts for Billing. The existing charge ledger and pilot gate are unchanged. The append-only runtime grants carry FORCE RLS for the approved staff collector and admin or tenant-admin verifier. Actor and office are checked against current database facts. Finance cannot verify its own issuance. Cash hand-in binds the collector and a distinct tenant administrator in the payment office. An individual bank invoice also binds the receiving account. The finance principal records an immutable manual statement credit or reversal. A different finance principal verifies the original credit against the invoice. Reversal and verification share a transaction lock on the original item. Company sale binding and period activation require their own reviewed commands. Migrations run through the release pipeline (R-12).

The office close covers membership cash for one Europe/Skopje business day. Finance records a bank deposit slip or its linked correction. A different finance actor verifies the exact item. The office lock orders cash writes and the close. The database derives the totals and writes either a balanced close with the full receipt snapshot or an open variance. Each recorded decision includes its audit event. The runtime role submits bounded requests and reads their receipts through the transient ingress. The privileged routines are callable only inside that scope. Direct writes to the close and deposit evidence tables are reserved for the non-login database capability. The current close policy is version 1 and remains usable for cash already collected after new sales close.

## Public API

Under test runners, `./testing/tenant-authority` can mint a synthetic session authority with a branch and access tenant for restricted-role integration tests. The default remains a test-purpose authority.

`package.json:7-30` declares 22 subpath exports (recounted in R3) (root `./src/index.ts`, plus `./schema`, `./db`, `./tenant-authority`, `./tenant-security`, `./ingress`, `./testing/tenant-authority`, …). The entries other code should use: `withTenantAuthority` (`src/tenant-authority-context.ts:12-18`), `withTenantContext` / `withTenantDb` (`src/tenant.ts:23-55`), `dbAdmin` and `dbRls` (`src/db.ts:244-251`), `withTenant` (`src/tenant-security.ts:22-37`). Transaction-scoped advisory locks live here so their raw statements stay inside the database package: `./branch-policy-lock`, `./sponsor-locks` and `./claim-evidence-object-lock` (`lockClaimEvidenceObjects`, one lock per stored evidence object of a tenant, taken in ascending order of the 64-bit lock ids; it refuses a transaction that is not READ COMMITTED, since its callers' re-read must see the previous holder's commit).

The `./free-start-drafts` subpath exports `withPrincipalTenantContext` for actor-scoped operations. It opens one transaction from a registered session authority and sets the actor ID, role, and branch from that authority for the lifetime of the transaction. The actor writer stays inside the wrapper.

`@interdomestik/database/pilot-switch` exposes `readPilotSwitch`, `assertNewSalesOpen` and the `changePilotSwitch` command for the `tenant_settings` category `pilot`. The switch reader uses the caller's tenant transaction. The writer derives the access tenant and acting principal from the supplied authority and records the change in the same transaction.

`@interdomestik/database/free-start-drafts` exposes `readFreeStartDraftIntakeOpen` for create and update admission using the same session context as the draft repository.

The lead-approved `@interdomestik/database/seed-target-classification` export exposes the pure `readDisposableTargetClass` for deployment classification. Both runtime database URLs must be explicitly disposable, and production target evidence is refused. Seed commands retain their separate refusal for `NODE_ENV=production`.

## WP-18 S2a prior-paid import evidence

Migration `0127_wp18_import_decisions` exposes the Billing-owned `membershipImportReceipts` schema and forces RLS. The existing runtime provisioner admits only scoped assignment and contract-year reads, list submission and four decision columns, alias-only rows, seats, receipts and prior-paid revision reads and approval inserts. Existing WP-09 policies still apply. Only an actor with the original live assignment sees their receipt. A distinct delegated tenant admin decides once. Revision 1 requires that admin's approved decision receipt. No runtime revocation, assignment or year maintenance is admitted.

Top-level transactions write each parent before its receipt and the approved receipt before revision 1. Transaction IDs check freshness only. Deferred invoker triggers require matching audit and receipt evidence, complete ordered uploads and approval revisions before commit. Rejected claims remain reserved. Application rollback disables callers and preserves evidence and grants. Restoring dormancy needs a separately authorized forward migration and reprovisioning. Run the restricted WP-18 and K1 proofs on a disposable journal build.

## Owned tables

WP-09 PR 1 declares the dormant Billing import assignments, lists, rows, contract years, seats, employer exits, notice obligations and token hashes in new schema modules. Migration `0118_wp09_import_assignment_capacity` enables and forces access-tenant RLS and grants no role any privilege on these tables: no runtime call path uses them yet. Billing owns the records and their future commands. The restricted-role proofs run in the database `test:rls` lane on a disposable journal-built database.

WP-07 migration `0119_wp07_dormant_membership_periods` declares Billing's dormant
`membership_periods` table. Drizzle declares the tenant/member foreign key, tenant-qualified
period identity and finite date check. The SQL-managed inventory declares forced RLS and the
GiST exclusion for overlapping windows of the same tenant and member. The migration clears
default grants on the new table. Journal parity verifies the declarations. The restricted-role
and concurrent-writer proofs run in `test:rls` on a disposable journal-built database.

The policies use the session principal settings from `withPrincipalTenantContext` and refuse unset, empty and whitespace-only tenant and actor settings. Staff see and write only under a current `import` assignment for the exact entity and target: they submit lists, add rows to their own pending list and reserve its seats. A tenant admin sees a list, its rows and seats only under a current `decision` delegation for the exact entity and target, issued for another admin, and decides only as someone other than the submitter and verifier. The deferred constraint trigger `membership_import_lists_complete` commits a list only with all of its rows, and a company list only with exactly one seat per row; positions are unique and bounded by `row_count` and a row takes one seat, so a committed list admits no further row or seat and no decision races either. Issuing and revoking assignments and delegations and recording exits have no INSERT or UPDATE policy, so the runtime role is refused whatever its grants; the writer PR adds them with the entity-administration authority under its own design, Astra review and R-37. `wp09_update_scope_guard` limits an update to the decision columns of a list, the revocation of an assignment and the current limit of a contract year. Seats, notice obligations and tokens have read and insert policies only; exit events have a read policy only. Protected references are opaque (`kind:` plus a UUID or SHA-256 hex), review facts are the empty object and the stable-identity pair stays unavailable until O3 approves an allow-list and identifier classes. The writer PR adds its exact runtime grants (`SELECT`, `INSERT`, and column updates for assignment revocation, the list decision and the current limit) through the runtime-grants function. The CHK-12 registry lists the SQL-managed FORCE RLS, supporting indexes, the two trigger functions and four triggers, cross-module foreign keys and the agreement-window exclusion.

WP-07 B1 migration `0120_wp07_prior_paid_list_revisions` declares Billing's dormant
`membership_prior_paid_list_revisions` journal. The schema barrel exposes the Drizzle declaration
`membershipPriorPaidListRevisions` from `src/schema/membership-prior-paid-list-revisions.ts`.
Each revision binds to the exact prior-paid individual or company import list by tenant, legal
entity, list ID, origin and digest. It also records a user from the same tenant and a finite event
time. A list can have one revision 1 approval with no predecessor or reason, and one terminal
revision 2 revocation with a short reason code. The revocation must reference revision 1 of that
same list and digest. The constraints admit no later revision.

The migration enables and forces RLS with no policies and revokes PUBLIC and default non-owner
grants. It refuses effective application-role access to the table or its columns, including through
role membership. At 0120 the journal has no runtime reader or writer. The disposable journal-built tests in
`test/wp07-prior-paid-list-revisions.test.ts` run in `test:rls`. They verify both event shapes, reject
malformed or foreign evidence, and verify the applicable journal access restrictions.

Migration `0106` adds the WP-12 tables declared at the schema barrel tail. `claim-correspondence` declares `claim_authorities`, `claim_correspondence` and `claim_correspondence_documents`, and `claim-case-fields` declares `claim_case_fields`. Their composite foreign keys to `claim` use the unique `(tenant_id, id)` index created by WP-11's migration `0105`. The correspondence integration suites cover these tables under the restricted role.

Custom SQL migration `0109` adds `claim_documents_access_claim_id_idx`, a partial B-tree on `(access_tenant_id, claim_id, id)` for rows with `access_tenant_id IS NOT NULL`. The index is tracked in `scripts/ci/sql-managed-objects.json` and supports WP-19's explicit-access document listing, cursor pagination and count by claim.

Custom SQL migration `0110` adds two immediate CHECKs for canonical relative object keys on `claim_documents.file_path` and `documents.storage_path`. Both checks are registered in `scripts/ci/sql-managed-objects.json`. PostgreSQL validates existing rows during migration. An incompatible row aborts the migration atomically, and both rows and storage objects retain their original coordinates.

WP-12.1 activation requires PR B in addition to these validated checks. Document GETs must bind `claim_documents` to the claims storage family by table of origin and derive the family of `documents` rows from entity type. For local and grant-authorized reads, the original bucket must equal the configured bucket for that family and the key must have the authorized home-tenant and family prefix. Before privileged reads, use the TypeScript canonical storage-path validator to recheck the full original key, including every suffix segment. These checks precede any allowed audit entry, proxy response, signing, or download. Claim AI must preserve an explicitly supplied bucket for exact validation and default only when the bucket is absent. Policy AI must use the joined document path for downloads or require `request_json.fileUrl` to match it exactly.

Custom SQL migration `0115` (`case_tenant_binding`) binds the home tenant of each direct case child to `claim (tenant_id, id)`. The added foreign keys use the existing `claim_tenant_id_id_uq` index alongside the ID-only foreign keys. AI extraction consents and transition evidence also bind their referenced documents to the same home tenant and case through `claim_documents_tenant_claim_id_uq`. `MATCH SIMPLE` allows a handoff without a case and transition evidence without a source document. All 14 foreign keys are SQL-managed and validated by the journaled migration. `access_tenant_id` continues to govern delegated access under the existing policies.

This package _declares_ every table — the schema module is the only declaration site for the 97 tables, and R1 names 91 as tenant tables (`A/modules/tenancy.md:213-218`, TEN-01) — and it carries the migrations, the seeds and the row policies. Declaring is stewardship of the schema; the owner of a table is the domain package named in that package's `MODULE.md`, and the owner map of CHK-16 is the list (R-16). The R2b text said "all of them", which made every table owned twice (review comment R2b-C03). Two tables that no contract named are assigned by this review: `share_packs` to the documents area, and `case_scoped_access_grants` to `domain-claims` (TEN-03: the only code that inserts a grant, `packages/domain-claims/src/claims/jurisdiction-handoff-store-insert.ts:31`, has no production caller today; the claims contract lists the table since the closing pass). Every domain package and `apps/web` write through the exported transaction handle (902 of 996 Drizzle call sites take a transaction handle; 52 take `db`/`dbRls`, 42 take `dbAdmin` — MEASURED in `A/modules/tenancy.md:84-100`). The schema is not the whole truth: 33 indexes, 11 triggers, 12 functions and 1 exclusion constraint exist only in SQL (DATA-05; recounted in R3, `A/raw/R3/corrections/c13-recounts.json`), which is why the build check compares with the schema **and** a registry of those objects (R-12, CHK-12).

This package owns commands for the `pilot` category of `tenant_settings` (WP-10).

## Invariants

- A tenant transaction sets `row_security = on` and the two tenant GUCs before the callback — enforced in code, `src/tenant.ts:34-44`.
- The database role of a tenant transaction comes only from deployment configuration, never from a caller — `src/tenant.ts:17,29`, with the identifier regex-validated (`src/rls-role-assertion.ts`, cited by `A/modules/tenancy.md:150`).
- `withTenantAuthority` refuses anything that is not a registered authority token — `src/tenant-authority-context.ts:16`.
- An absent or malformed pilot switch is closed at revision 0. A flip uses a revision comparison under the row lock or a first-insert conflict check. Opening requires a super admin's approval reference. The writer and audit row commit together under the access tenant.
- **Code inside a tenant transaction must use that transaction and never open a second one.** Each call opens its own transaction (`src/tenant.ts:23-47`) and on the hosting platform each pool holds one connection (`src/db.ts:40-41`), so a nested call cannot complete. `NOT ENFORCED` by any check; two pilot paths break it (DATA-13): `apps/web/src/app/[locale]/(app)/member/membership/_core.ts:57,82` calling `apps/web/src/lib/entity-disclosure.core.ts:76`, and `apps/web/src/features/admin/verification/server/mutations/verify-attempt.ts:92,166` calling `apps/web/src/lib/notifications/recipient-role.ts:18`.
- Migration 0121 stores office requests for an attributed agent to contact a member. The table holds request, tenant, member, attribution and notice identifiers, plus the contact outcome. Forced policies admit the current office scope or the exact sole active attribution. The migration owns the partial open-request index, the attribution FK's RESTRICT action and the immutable transition trigger. The release reconciler grants the runtime role SELECT, INSERT and UPDATE on the three outcome columns. A rollback of the feature removes its callers while leaving the protected records in place.
  Owner-approved release-pipeline ACL fingerprints for 0121 (2026-12-09, SHA-256 of the runtime-grants ACL readback under `search_path = pg_catalog, pg_temp`): stock PG17.12 `6af5601046a0b8907423d42ae3941866ff22e5fddbca9f04ac4c5ff33859a7ed` → `14a26ce6c07be2e37030a67c90e77de2d287b7d146ceafebbe1848428d1141a0`; Supabase-shaped `7800f04b5325815658c2aadfea282f1fa3edd216ebfd564fb43688de6f0525c7` → `843a4987ebcff45191511db948590a28dd82fd3f01c1ea76f080a1bdf0a4fef3`. Later repository ACL fingerprints follow the pin exception in `docs/engineering/RULES.md`, R-01, **Merging by the lead**.
- A built database equals the declared schema — checked by `test:journal-parity` (WP-04, CHK-12): a database built from the journal alone is compared with the snapshot rendered by PostgreSQL plus the registry of SQL-only objects, with the reviewed differences pinned in `test/journal-schema-parity.support.ts`. It runs in CI at the end of the E2E gate job's "Prepare E2E Database" step, on the job's loopback database, with `REQUIRE_JOURNAL_SCHEMA_PARITY=1` so that a missing database fails instead of skipping (approved by the owner). The four `.sql` files that were outside the journal (DATA-14) are carried by the journaled `drizzle/0100_*.sql`, which refuses a pre-existing object that is not equivalent.
  The registry starts with `scripts/ci/sql-managed-objects.json`. Add new entries to the last shard listed in `scripts/ci/sql-managed-objects.mjs`, currently `scripts/ci/sql-managed-objects.d/0127.json` for S2a (0127) and SI (0128–0131). Keep each shard in key order. The loader rejects duplicate keys and returns the union in code-unit order.
- Role is one of a fixed set — `NOT ENFORCED` (`src/schema/auth.ts:19`, no CHECK/enum; `A/modules/data-layer.md:115`).
- Claim amounts in a declared currency — `NOT ENFORCED` (`src/schema/claim-core.ts:53-54`; `A/modules/data-layer.md:125`).
- The document access log is append-only — `NOT ENFORCED`, comment only (`src/schema/documents.ts:78-105`; `A/modules/data-layer.md:133`).
- Migration order — enforced by `db:migrations:check-journal` (`scripts/check-drizzle-migration-journal.mjs`): every `.sql` file under `drizzle/` is journaled, and timestamps increase with the index except the one pinned historical inversion (DATA-02).
- No schema push outside the journal — checked by `scripts/ci/schema-push-search.test.mjs` (CHK-12), a mistake-prevention check: it catches an accidental schema-push invocation and does not claim to stop a deliberately disguised one. Enforcement rests on the journal parity check above, migration 0100, CHK-13's disposable-target guard and the removed `push`/`db:push` scripts. Package scripts and shell scripts are read as the shell reads them, and no command in them may push a schema (`supabase … db … push`, `drizzle-kit … push`, a package script named `push` or `db:push`). In Node, TypeScript and workflow files every mention of `supabase` or `drizzle-kit` is pinned by the sha256 of its line (`scripts/ci/schema-push-mentions.json`), and `scripts/database-command.mjs` (the one `push-local` invocation, `--local` only) is pinned byte for byte. Known limits: shell parameter expansions, redirections glued to a word, interpreters inlined in a package script, and test bodies (CHK-12 skips every test file). CHK-13 (`scripts/ci/own-database-client-scripts.json`) inventories database clients in script files and in the pg16 test files, but not in workflow YAML, under `packages/*/scripts/` (which CHK-12 does count for push-tool mentions) or in other test files: a database client such as `psql` in those places is in neither inventory.
- One stored evidence object `(tenant_id, bucket, file_path)` is the document of at most one claim — `NOT ENFORCED` by the database (the unique index `claim_documents_tenant_claim_id_uq` includes the row id). An application guarantee for the two writers that take client-named upload paths, draft update and submit in `domain-claims`: both take `lockClaimEvidenceObjects` and re-read inside their write transaction (READ COMMITTED, checked by the lock). A database constraint needs an audit of existing rows first (owner follow-up).
- (Full list: `A/modules/data-layer.md:109-140`, 21 rows.)

## Tenant boundary

Tenant context enters only as a `TenantAuthority` token or a resolved `TenantContext` (`src/tenant-context-resolution.ts` via `src/tenant.ts:27`), is set as `app.current_tenant_id` / `app.current_access_tenant_id` inside the transaction (`src/tenant.ts:37-41`), and is backed by row policies. Statement-level scoping is a convention, not a wrapper: 11.0% of call sites use the scoped helper, 68.7% a hand-written `eq(table.tenantId, …)`, 20.3% carry no tenant token and rely on policies alone (MEASURED, `A/modules/tenancy.md:88-92`). Bypass paths: R1 ruled out client-supplied tenant, session tampering, proxy, caches, share packs and file download; `dbAdmin` is UNVERIFIED for 13 of 19 using files, and raw SQL for all but 8 sites (`A/modules/tenancy.md:146-170`). **No confirmed leak** (`A/modules/tenancy.md:172`). The identity library does not use the tenant pool: it binds the privileged one (`apps/web/src/lib/auth/schema.ts:6`).

## Live and not live

Live: the tenant pool and `withTenantAuthority`; the journal migrator; the seed-target guard (`src/seed-target-guard.ts:210,217` — refuses a non-local target without `SEED_TARGET_CONFIRM=plan070:<target>`, and so admits any confirmed remote target; it knows production by one constant, `:10` — DATA-04); for destructive scripts, `assertDisposableTarget` (`:236`) admits only a loopback database or the confirmed CI container (WP-04, R-13), and `src/disposable-client.ts` is the one client factory a destructive script may use: it classifies the URL with the driver's `PG*` environment before it opens a connection. Not live: a second migration runner, 23 files / 2,303 lines, wired to nothing (DATA-11, `src/migrate.ts` is the live one); `supabase/migrations/` for storage, applied by no workflow (`docs/engineering/DB-BASELINE.md:122`). No repository-visible step migrates any deployed database (DATA-03).

## A new tenant table (added after the drill of R3)

Declare it in a schema file with its tenant column, its policy and `.enableRLS()`; the model is `src/schema/claim-information-requests.ts:35-102`: `using` compares the tenant column with the setting `app.current_tenant_id`, and `withCheck` also proves that the parent row is of the same tenant. `pnpm db:generate` then writes the migration with `ENABLE ROW LEVEL SECURITY` and `CREATE POLICY` (model: `drizzle/0093_s4_claim_information_requests.sql:19,26`), its snapshot and its journal entry (R-12). The journaled `public.interdomestik_apply_runtime_grants(target name)` function is the single source for runtime grants. A migration that adds a relation used by the runtime or changes its privileges replaces the function with the full grant list, calls it if `interdomestik_runtime_rls` exists, and registers the migration tag for release ACL attestation. See `runtime-grants.md` for the grant inventory and evidence. Two tests cover a tenant table: `test/rls-coverage.test.ts` checks that RLS is enabled, and a table-specific test in the `test:rls` lane proves the policy.

`exchange_rate_books` and `exchange_rates` are owned by the membership billing payment port. Legal entities are created through the admin path by seeds and migrations. The book provisioning trigger runs with the inserting role's privileges. Migration `0101` backfills existing entities before forcing RLS on both tables and sets the runtime privileges when the role exists. The book lock requires column-level `UPDATE` on `id`. A trigger rejects updates, deletes and truncation on both tables.

Migration `0102` declares the membership billing port's plan versions, sale kinds and channels, sale claims, sales and ledger entries. The billing module owns the commands and invariants. `test/exchange-rates.fixture.ts` shares `test/exchange-rates-database.fixture.ts`, the journal-built scratch database fixture, with the billing restricted-role lane.

Migration `0104` declares the membership billing port's `exchange_rate_verifications` and `exchange_rate_verification_limits` in `src/schema/exchange-rate-verifications.ts`. The journal snapshot tracks both tables. The SQL-managed registry tracks their FORCE RLS, the two invoker trigger functions and the three new triggers. Both tables enable and force access-tenant RLS. Runtime can select and insert verifications and can only select limits. The verification insert trigger takes the book lock before the entity lock and stamps evidence at `READ COMMITTED`. The verification mutation trigger reuses the rate append-only function.

The individual sale age trigger runs after `membership_sales_individual_insert` and `membership_sales_void_state`, before charge posting. It uses the database-stamped `sold_at` and returns the existing named stale-rate violation to 0103. The guarded release operation serializes limit writes with sales through the book lock and appends the audit receipt in the same transaction. `src/scripts/set-rate-verification-limit.ts` is the sole production caller of the internal writer. Billing tests import `test/exchange-rates-release.fixture.ts` by relative path. The `test/exchange-rates.fixture.ts` fixture takes its release client from `test/exchange-rates-release-client.fixture.ts`. PostgreSQL restricted-role proofs run in the database and billing `test:rls` lanes, with the split-tenant action receipt covered by the web PostgreSQL Vitest invocation. The database verification suite calls `test/exchange-rate-verification-mutations.proof.ts` for mutation denials.

The WP-07 rate-book expand adds date-scoped uniqueness alongside the weekly key, FORCE RLS check windows and append-only check events, and a nullable verification link for historical evidence. Runtime may read its tenant's windows and read or insert its tenant's check events. Release provisioning inserts finite, non-overlapping approved windows under the exclusive book lock. The invoker event and verification guards serialize starts and terminal outcomes under that same lock at `READ COMMITTED`. The shared pricing predicate checks the exact sale-day head, active window, latest start, positive outcome, absence of a dispute for the rate ID, and the tenant's age limit. The individual sale age trigger evaluates it at the stamped sale instant. The contract drops weekly uniqueness and refuses new unlinked verifications. Keep sales paused until the compatible writers are deployed, old writers are drained, and release validates the approved window and current positive check.

After an uncertain commit, the release pipeline first runs the same CLI with `--check-receipt` and the original operation arguments. The lookup uses a read-only `READ COMMITTED` transaction under the same tenant binding as the write. Both paths refuse a session login or effective role that is a superuser, has `BYPASSRLS`, owns either `audit_log` or `exchange_rate_verification_limits`, or is a member of either table's owner role. The lookup returns a matching receipt with the prior and applied limits, a conflicting receipt, or `absent` with the current limit. Before relying on `absent`, the operator must establish that the original release transaction has ended by confirming its connection is closed or that the transaction no longer appears in `pg_stat_activity`. The operator must then re-run the lookup. If it still reports `absent`, the operator must re-decide with the current limit in view. Blindly retrying a set could reopen sales after a later removal.

If production creates `interdomestik_runtime_rls` after migration `0104`, the external release bootstrap must apply these migration ACLs for both tables.

```sql
REVOKE ALL ON public.exchange_rate_verifications, public.exchange_rate_verification_limits
  FROM interdomestik_runtime_rls;
GRANT SELECT, INSERT ON public.exchange_rate_verifications TO interdomestik_runtime_rls;
GRANT SELECT ON public.exchange_rate_verification_limits TO interdomestik_runtime_rls;
```

WP-11 adds five tables, each declared in its own module exported before the WP-12 modules in `src/schema/index.ts`:

- `notification_deliveries` and `claim_response_requests`;
- `user_locale_preferences`: the recipient locale, one row per user;
- `support_handoff_first_responses`: the first public response time, one row per handoff;
- `notification_preview_restrictions`: the sticky preview flag, one row per inbox notification that WP-11 created.

No WP-11 column is added to an existing table. The owning domain is `domain-communications` for deliveries, locale preferences and preview restrictions, and `domain-claims` for response requests and first responses.

Their foreign keys and the composite unique indexes they target, on `claim`, `claim_messages`, `notifications` and `support_handoffs`, are SQL-managed:

- They are declared only in migration `0105`, not in Drizzle.
- Each is registered in `scripts/ci/sql-managed-objects.json`.
- Each deletes with its parent (`ON DELETE CASCADE`), so seed and test cleanups need no extra step.
- The exception is `claim_response_requests.answered_by`, which is set to null when its user is deleted.

The five tables force RLS. The runtime role has no `DELETE` on any of them. It has no `UPDATE` on first responses or preview restrictions, so a restriction never changes once written.

## Tests to run

The case-tenant binding tests cover restricted writes, preserved delegated document access, parent rekey concurrency, and journal installation and upgrade. Before applying the migration to a populated environment, record per-table mismatch counts for the case keys and the two document keys with an authorized cross-tenant read-only connection. Review case-typed polymorphic attachments separately. Resolve discrepancies using verified ownership before validation. A failed validation rolls back the migration. Application rollback retains the validated keys. Any schema reversal requires a reviewed forward migration and suspension of affected writes until the keys are restored.

`test/sponsor-test-fixture.ts` provides the restricted-role sponsor fixture. `test/sponsor-seed.test-support.ts` owns the synthetic sponsor rows and tenant seeding shared with the billing and web RLS proofs.

`test/pilot-switch.test.ts` covers the reader and command with a fake transaction. `test/pilot-switch-rls.test.ts` is in the `test:rls` lane and proves tenant isolation, revision conflicts and atomic audits under the restricted role.

From `package.json:31-48`: `pnpm --filter @interdomestik/database test:unit`; `test:rls` (an explicit list of 24 test files at `:42`, the row-security and tenant-authority suite; the other 124 of the 148 files run in no workflow, TEST-03); `test:migration-runtime-role`; `test:journal-parity` (needs a disposable PostgreSQL 16 server); `type-check`; `seed:assert-e2e`. `test:rls` runs in CI (`.github/workflows/ci.yml:196`, `pnpm db:rls:test`, with `REQUIRE_RLS_INTEGRATION=1` and `REQUIRE_RLS_COVERAGE=1`) and `seed:assert-e2e` in the same job; no workflow step runs this package's `test:unit`, `test:migration-runtime-role` or `type-check` (the unit's search of the workflows, which agrees with TEST-03); `A/modules/data-layer.md:246` records that no workflow has a migration step (DATA-03).

## Do not reach into

`@interdomestik/database/db` for `dbAdmin` from a domain package or a feature — there is a test for it (`test/no-domain-db-admin-import.test.ts`, `package.json:42`). The `db` alias of the tenant client (`src/db.ts:254-255`) — it is kept only for backwards compatibility and is one of the three coexisting tenant-entry generations (TEN-05). The caller-built `{ tenantId }` form of `withTenantContext` (8 calls in 7 files, `A/modules/tenancy.md:95`).

## Open findings

DATA-02 to DATA-09, DATA-11, DATA-12 (`A/modules/data-layer.md:239-252`), DATA-13 and DATA-14 (`docs/engineering/DB-BASELINE.md:18,89`), TEN-01…TEN-05 (`A/modules/tenancy.md:215-221`), SEC-12 (S3 since R3) and SEC-13 (`docs/engineering/DB-BASELINE.md`, part 12). Work packages: WP-04 and WP-15 for the build path, the role settings and the seed guard (`docs/engineering/DB-BASELINE.md:210-220`); WP-17 for the rehearsal and storage.

## Office vehicle transition evidence

Migration `0122_office_vehicle_transition_evidence.sql` adds named runtime INSERT columns and revoke-only mutation (`UPDATE (id, evidence_status)`; the guard stamps `updated_at`) for the existing `claim_transition_evidence` relation, which is now forced under row-level security (the table owner is no longer exempt; the provisioner asserts `relforcerowsecurity`). The runtime trigger checks the registered actor, home tenant, vehicle category (trimmed and lowercased as in intake), finalized case document and attestation kind and status, and writes the audit row of every runtime record or revocation in the same statement. It preserves the existing row-lock-only UPDATE(id) contract and rejects unrelated proof kinds. The claims domain owns record and revoke commands. The trigger records `document-sha256:<digest>` of the exact document version reviewed (frozen storage coordinates and recorded file facts) in the existing `reference_id` column, which the runtime role cannot name. The transition reader locks the source documents (shared, in id order) before the evidence rows and accepts a vehicle proof only while it names a document and that digest still matches the current document row; a row without a document never counts. The command compares the version the staff member was shown with the locked document before it accepts an attestation. A trigger on `claim_documents` revokes and audits the active vehicle proof when a covered fact changes, so restoring the old value does not revive it. No table or column is added and no historical data are rewritten.

Residual, by lead decision (not introduced by 0122): the runtime role's direct `UPDATE` grant on the claim lifecycle columns is inherited from earlier migrations and applies to every transition, so the vehicle precondition is enforced by the claims transition command and not at the database lifecycle-write boundary. Follow-up: a separate package guards the lifecycle write itself.

## Explicit re-grant of a case authority

Migration `0123_claim_authority_regrant_after_revocation.sql` replaces the full unique index `claim_authorities_claim_kind_uq` (`tenant_id, claim_id, kind`) with a partial unique index of the same name `WHERE revoked_at IS NULL` (order #112.6). A new authority of the same tenant, case and kind is a NEW row once every earlier row of that kind carries `revoked_at`; a revoked or expired row is never reactivated, and expiry alone does not free the slot (the authorised actor revokes it explicitly first). The same index name keeps the writer's unique-violation to `conflict` mapping. `claim_authorities_correlation_uq` stays over all history, and no row, column, grant or function changes. Rollback is a forward correction: once a replacement row exists the old full index cannot be rebuilt over the retained history, so the correction stops the claims domain creating replacements and keeps every row and audit record. The TS schema module (tenant-guard protected) and `meta/0123_snapshot.json` deliberately keep declaring the full index, so `drizzle-kit generate` emits nothing new; the difference is a reviewed drift pinned in `REVIEWED_DRIFT` (`test/journal-schema-parity.support.ts`). Proofs: `test/claim-authority-regrant-migration.test.ts` (migration over existing rows, index behaviour), `test/claim-authority-regrant-writer.test.ts` (real writer under the restricted runtime role) and `test/claim-correspondence-concurrency.test.ts` (one winner under both isolation levels).

## WP-12.1 pilot evidence

`test/claim-correspondence-inbound-pilot.test.ts` runs the restricted-role proofs in `test:rls` with one shared fixture setup. Its fixtures cover decision, branch, storage verification, publication, reservation, vault and receipt scenarios. The S4 `test/claim-information-requests.test.ts` suite in the same lane runs its direct tenant-isolation assertions through `claim-information-request-rls.proof.ts`.

Migration `0114_wp12_1_inbound_documents` adds release-controlled enrollment, immutable visibility decisions, exact-set seals and received links. Pilot decisions reserve their document ID and object key for both document tables before any storage write. Publication serializes with ownership changes and freezes the published row's authority-bearing fields. Pilot enrollment starts empty. Retain the reservations, guards and receipt records on application rollback.

The reservation covers IDs starting with `wp12-inbound-` and paths matched by `claim_inbound_reserved_path`, including alternate spellings of the reserved PDF basename. For a reserved `claim_documents` insert, the publication guard locks the home claim and requires active, unpaused enrollment for the same tenant and claim. It returns `P1211` without that enrollment, including for direct SQL writes. Claim-document coordinates remain frozen. Every `documents` insert or update rejects reserved IDs and paths, including the update arm of an upsert. The runtime writer has read-only access to enrollment.

Decision reads and writes, document publication and new received links intersect the staff branch on the current home-tenant user row with any session branch restriction. Staff writes lock that row through commit. New `approved-to-show` decisions lock the issuing user's live home-tenant administrator row through commit. These write guards take the actor lock after the case lock and run with the existing trigger owner's authority. Publication requires a storage-verification receipt keyed to the immutable decision. The SQL verifier can append a receipt only for matching decision coordinates, size and digest. The runtime role has scoped read access to receipts. PR B supplies the application verifier.

**Activation preconditions**

Keep pilot enrollment empty until all four prerequisites have landed and passed their release proofs. Before the first case is enrolled, storage-path PR B must deliver its read-side checks and a tenant- and principal-bound PostgreSQL receipt verifier that works with the Supabase Data API disabled. The guard admission must explicitly cover both uses, receive independent R-37 review and have explicit owner authorization. After server readback of the exact private bucket and key, the verifier may record a receipt only when the stored byte count and SHA-256 match the immutable decision. PostgreSQL must refuse first publication without the receipt for that decision. The restricted writer must be unable to create or alter a receipt or assume the verifier role. Prove refusal for a missing or mismatched receipt under the actual restricted role and successful publication through the actual verifier with the Data API disabled. Keep the release-controlled issuance pause, drain and per-case legacy-credential disposition before enrollment.

`./claim-evidence-object-lock` exports the insert helpers for decisions and received links. They use only the runtime role's permitted columns. Use `withPrincipalTenantContext` around the case lock and the write when the operation requires the session actor. The owning claims command checks the case and actor before inserting a decision or received link.

The required journal-parity command first completes the stock PostgreSQL 17.12 journal and release proofs. It then runs the same five golden seed suites through `test/pg/seed-golden-suite-runner.ts`. The wrapper creates one task-owned pinned PostgreSQL container for the golden suites; it never opens the inherited stock URL. Its live ownership receipt binds the actual endpoint and server marker. API-role DDL and first identity/posture capture commit in one transaction; a forced post-DDL capture failure must leave no survivor. It rejects pre-existing roles, joins child and scratch cleanup, checks role identities/posture, removes only its own trio, and verifies owned container disposal. The original golden preflight and protected P0001 values remain unchanged.

## Membership renewal notices

Migration `0124_wp14_membership_renewal_notices.sql` adds `membership_renewal_notices`, the delivery record of the 30-day membership renewal notice (WP-14; Billing owns it). One row per member and membership period, with exactly one source: a subscription (`subscription_id`, used until WP-07 writes periods) or a `membership_periods` row (`period_id`). A notice is unique per tenant, source and period end; there is no caller-chosen idempotency key, and the enqueue targets exactly that constraint. The record is queued, claimed under a lease, then sent, skipped or failed, with attempts, backoff time, lease and authorization times and a stored error code; it holds no address or message text. FORCE RLS scopes every command to the access tenant. The runtime role has SELECT of every column except the lease capabilities (`lease_token`, `finish_lease`; column-scoped, so they cannot be read, filtered on, ordered by or returned), INSERT, UPDATE of the delivery columns (the capabilities are write-only) and no DELETE. The insert policy admits only a fresh queued notice from the subscription source (the period branch, whose foreign key binds tenant and period but not the member, is opened by the reviewed WP-07 writer migration, not before). A `BEFORE INSERT OR UPDATE` trigger (`membership_renewal_notice_guard`, SECURITY INVOKER, `search_path = pg_catalog`, EXECUTE revoked from PUBLIC) holds an explicit transition table. On insert every server-owned field is set by the database whatever the caller sent: id, `created_at`, state `queued`, attempts 0, first attempt time = the database time, and no lease, authorization, terminal time or code. On update the change must be one of the worker's transitions, each with its exact column changes: claim (queued to claimed, attempts +1, a fresh 10-minute lease), takeover (an unauthorized claim whose lease expired, attempts +1, new lease), authorize (the holder of the live lease records the authorization; the database overwrites the authorization time with its own clock and the deadline must lie in the future and inside the lease), hold (after authorization the provider's answer, ambiguous or a definite rejection, is recorded once as a code with the live token; the notice stays claimed and authorized. After authorization the runtime role can move a notice only to sent or to this held state, never back to queued or failed, whatever token or code it presents; a held notice is never replaced, requeued, failed or sent, and an authorized claim whose lease expired cannot be finished: they wait for reconciliation, which has no path yet and is not granted to runtime), finish sent (from a live authorized claim with the claim's token presented in the write-only `finish_lease` column, and no recorded outcome), release of a live unauthorized claim (requeue or fail with the token and a definite code; the database sets the backoff, 15 minutes doubling to 24 hours), failed claim attempt (attempts +1, same backoff, or failed at the eighth), and skip (only while unauthorized, with a code). Every other update raises, including reopening a finished notice, queued to failed without a claim, parking a queued notice, replacing an unexpired lease, editing a transport deadline or clearing an authorization without a recorded outcome. Written times must lie within two minutes of the database clock. Nothing here is a SECURITY DEFINER routine: the provisioner forbids runtime EXECUTE of one, so the capability is the unreadable token, not a privilege split. The migration extends the existing `interdomestik_apply_runtime_grants` provisioner with one forced relation and one grant, by exact-anchor replacement that fails if either anchor is not found once, and keeps its owner, ACL, security and search-path posture. It is a registered `acl-replacement` boundary, so a release needs the owner-approved ACL pair for this tag. The table is empty and nothing writes it until the tenant switch `tenant_settings(communications, membership_renewal_notice)` is enabled. Rollback is forward: stop the job (the switch stays closed) and keep the rows.

The pool-of-one test observer checks the existing client publication in isolated
proof processes. Vehicle children register two independently guarded clients
against the original restricted target. Fixture cleanup closes both clients
before resetting the observer. Runtime connection selection is unchanged.

## A1 staging PG17.12 reset core (dormant)

`src/staging-pg17-reset/` holds the seed-only reset core for the staging database (A1 PR1). It is not exported from `package.json` and has no production caller: its only entry point, `runDisposablePg17Reset` (`src/staging-pg17-reset/index.ts`), is used by the disposable PG17.12 lane `test:a1-reset:pg17`, and `requireScratchUrl` refuses any target other than a disposable scratch URL bound to the approved marker. The staging dispatcher (`scripts/ci/staging-db-reset*.mjs`) stays credential-free and on `RESET_MANIFEST_HOLD`; executing a reset on a real database needs the later protected admission (A1 PR3) and the owner's exact-run approval.

Invariants:

- **Approval and evidence first.** The request binding must equal the approval binding. One disposable client and one bound transaction read the preserved catalog, routine authority and row provenance (OID-free fingerprints, redacted errors) before any DDL.
- **Closure before DDL.** The drop plan is the full `pg_depend`/`pg_shdepend` closure of the managed objects. A dependent in a protected namespace, or an unexpected object such as an extra Drizzle sequence, is refused before the first DDL statement.
- **Replay and seal.** The journal is replayed in order through the current head (127 entries, `0126`). The preserved catalog must be unchanged afterwards, except for exactly the four K1 roles from `0126`, which are checked for their exact posture. The replay fingerprint is verified with the default interval style, because provenance switches the transaction to `iso_8601`. Peers are re-checked before `COMMIT`.
- **Commit uncertainty.** `COMMIT` is sent once. A lost acknowledgement, or a close error after `COMMIT`, is reported as `COMMIT_UNCERTAIN` and is never retried. Any failure before `COMMIT` rolls back. A failed rollback is reported as `CLEANUP_FAILED`.
- **Protected inputs.** The SHA-256 of each file in `src/staging-pg17-reset/` is pinned by the protected tenant guard admission (`scripts/ci/tenant-guard/a1-reset-admission.mjs`, A1-DG #2401). Changing any of these files needs a reviewed successor admission and a ruleset repin.

Verification: `pnpm --filter @interdomestik/database test:a1-reset:pg17` on the pinned PG17.12 image (registered as a PG17 lane by `scripts/ci/db-lanes/pg17-staging-lane.mjs`), plus the non-PG unit tests of the module.

### A1 staging reset

The disposable and protected paths share a reset transaction. Protected callers must
obtain a single-use reservation from the independent control authority before
opening a reserved direct TLS connection. They publish backend identity and the
full transaction ID before taking reset locks. Recovery uses a separately admitted
read-only login and verifies the ledger against the pinned executor's role and OID.
Qualify that login with `pg_read_all_data` membership (`INHERIT TRUE, SET FALSE,
ADMIN FALSE`) and `BYPASSRLS`. This gives the classifier SELECT on every replayed
table, including `membership_bank_accounts`, and gives readback access to sequence
state. Scope the provider lease to the approved database and prove that the reader
cannot write or assume the executor.
The protected execution and reader entry points are internal.
