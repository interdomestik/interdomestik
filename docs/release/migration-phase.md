# Owner-run shared database migration

The DATA-03 pilot uses this CLI for all staging and production schema migrations. The owner controls the direct database-owner credential, the runner checkout, the verification key, and the deploy and writer fence. WP-15 owns later CD integration. The disposable Drizzle migrator continues to apply its entire journal.

## Pin the runner, policy and release inputs

1. In an owner-controlled directory, make a detached checkout at the full independently reviewed runner commit. Verify the commit against the review record and verify a clean tree. Install the checkout's frozen dependencies in that trusted directory with migration and deployment credentials absent. Run the commands below from this checkout, using its Node, pnpm, tsx, verifier and `packages/database/drizzle/contract-phases.json`. Keep the checkout and its dependencies under owner control.
2. Verify the exact reviewed release candidate commit independently. Use `git archive "$candidate_commit" packages/database/drizzle | tar -x -C "$candidate_export"` from the candidate repository to export the reviewed journal and SQL to a private directory. Supply `"$candidate_export/packages/database/drizzle"` as `candidate_drizzle` below. Run only the pinned runner with credentials. Its `inspect` command reads the export as data and reports the journal hash, hash of the ordered journal entries and their SQL hashes, owner registry hash, and phase entry identities.
3. Put the following values in an owner-controlled JSON config outside both checkouts and set `RELEASE_PHASE_CONFIG` to its path. Use `version` 1, `environment` (`staging` or `production`), `commitSha` (the reviewed candidate SHA), and `journalSha256`, `ledgerSha256` and `registrySha256` from `inspect`. Set `endpoint` to the enrolled direct `db.<project-ref>.supabase.co:5432` host and port, and pin `caSha256` (decoded CA PEM bytes), `backendMarkerSha256` (exact enrolled marker text without a trailing newline), `publicKeySha256` (exact OpenSSH public key file bytes), `expectedRolsuper` (false), `expectedRolbypassrls` (the reviewed migration role setting), and the Vercel `teamId` and `projectId`. Maintain separate config and enrollment for each environment. Set `attemptDirectory` to the absolute path of a persistent owner-owned directory outside the checkouts on the owner runner. Create it once with `mkdir -m 700 "$attempt_directory"` and use the same store for every candidate and invocation for that environment. Preserve the current store across runner moves and leave all active receipts retired if the store is lost.
4. Provision the database through the existing owner enrollment process. The CLI expects the enrolled `runtime_attestation.backend_marker` and its schema to be owner-controlled. The migration role must own the database, the `public` schema and its objects subject to the seven-function enrollment below, and any existing Drizzle ledger and sequence. Restrict schema creation and ledger mutation to the migration authority. Supply the direct TLS URL as `RELEASE_MIGRATION_URL` and its CA PEM in `RELEASE_DATABASE_CA_BASE64` through the owner credential mechanism. Supply deployment-read `VERCEL_TOKEN` for contract and `VERCEL_AUTOMATION_BYPASS_SECRET` if the immutable deployment requires it. Keep credentials out of candidate checkouts, arguments, evidence and logs.

## Enroll the 0114 function owners

Qualify the independently reviewed admission runner on PostgreSQL 16 with the exact `0114–0115` candidate before using it for a shared expand. A candidate containing `0114` requires a qualified database major even before that entry is applied. PostgreSQL 17 enrollment follows WP-15 qualification and a reviewed CLI version policy.

Confirm that `interdomestik_wp12_guard` and `interdomestik_wp12_receipt_writer`, when present, have no LOGIN, INHERIT, BYPASSRLS, SUPERUSER, CREATEROLE, CREATEDB or REPLICATION, no outgoing membership, and no effective CREATE on `public`. Each role may have zero incoming memberships or one automatic creator edge from bootstrap role OID 10 to the verified release login with ADMIN true, INHERIT false and SET false. Check the raw membership rows and confirm the final shape on the enrolled cluster. The seven functions run with these dedicated owners so their database privileges stay scoped to the reviewed document guards and receipt path.

Through `0113`, confirm neither role has ownership dependencies anywhere in the cluster. From `0114` onward, confirm the six reviewed guard functions and the one receipt function are their full ownership inventory. Keep the verifier's receipt execution grant and existing access controls. During the closed release window, exclude independent changes to the roles, memberships or ownership dependencies, including changes from sibling databases. Record the qualified runner and candidate commits and the enrollment evidence with the release. A later journaled change to any of the seven identities, owners or definitions requires a separately reviewed R-37 decision and an expected state keyed to that entry.

Retain the exact `0113` manifest for recovery at that boundary. Before first use, rehearse the previous reviewed runner accepting the pre-`0114` prefix and atomically refusing the `0114–0115` suffix. After `0114` commits, keep the fence and use the admission runner to verify the target and recover forward if needed. Reverting the runner leaves the last committed database state intact. Preserve the two roles, the migration ledger and the attempt records. Before B1 merges or a shared release crosses `0116`, qualify the separately pinned integrated runner and B1 candidate on `0114–0116` with the reviewed ACL pins and compatible-writer fence.

## Run expand

Set `RELEASE_PHASE_CANDIDATE_ROOT` to the absolute candidate export root. For expand, contract and recovery, set `RELEASE_PHASE_RUNNER_ROOT` to the absolute owner-controlled directory outside both checkouts containing the config, manifest, public key, receipt, signature and persistent attempt directory. Keep both roots under owner control throughout the invocation. The CLI checks that each input stays inside its root after resolving symlinks.

From the pinned runner checkout:

```sh
pnpm exec tsx scripts/ci/migration-phase/run.mjs "$candidate_drizzle" inspect
pnpm exec tsx scripts/ci/migration-phase/run.mjs "$candidate_drizzle" > "$RELEASE_PHASE_MANIFEST"
```

The second command defaults to expand. Keep its stdout manifest as exact bytes in an owner-controlled file. Expand commits through the entry immediately before the first pending contract. Each contract invocation applies one boundary, and a later expand applies the compatible suffix through the next pending boundary. WP-07 expects the grants entry at `0111`, expand at `0112_wp07_rate_check_expand` and contract at `0113_wp07_rate_check_contract`. The owner registry also pins the reviewed bytes of both phase entries. A journal or SQL byte change requires a new pin, rehearsal, manifest and approval.

For an expand that crosses the WP-16.1 checkpoint or `0111`, keep the target closed as described in the [sponsor release record](../../packages/database/wp16-1-sponsor-grants-release-record.md). Pin `sponsorBaselineAclSha256` and `sponsorFinalAclSha256` in the owner config from the approved starting and expected ending sponsor ACL and role posture. Each pin hashes the UTF-8 bytes of `JSON.stringify({ posture, acl })` in that field order, using the runner's `inspectReleaseRuntime` and `inspectReleaseSponsorAcl` reports with `search_path` set to `pg_catalog, pg_temp`. The owner verifies the WP-15 baseline and restricted-role checks before reopening traffic.

The expand manifest's `sponsorEvidence.file` is relative to `attemptDirectory`. Keep that JSON Lines file with the manifest and verify it against `sponsorEvidence.sha256`. It contains the checkpoint records and the ACLs at the journal boundaries before and after `0111`. The CLI persists the records before committing the expand transaction. On failure, retain the attempt files and verify the recorded `transactionId` and ledger before relying on an ACL report for rollback.

## Sign a contract attempt under the deployment and writer fence

Generate a dedicated Ed25519 key inside a FIDO2 token that supports Ed25519 and PIN verification. The macOS commands below use Homebrew OpenSSH with libfido2. Generate the key outside both checkouts on the owner signing system. The private key remains in the token. OpenSSH writes a token handle in `phase-token` and the public key in `phase-token.pub`. Keep the handle owner-only on the signing system. Transfer the public key and detached signatures to the runner. Pin the SHA-256 of the exact public key file and set `RELEASE_PHASE_PUBLIC_KEY` to its independently installed path. The runner uses `/usr/bin/ssh-keygen` for SSHSIG verification. [OpenSSH signing and FIDO2 options](https://man.openbsd.org/ssh-keygen.1) · [Homebrew OpenSSH](https://formulae.brew.sh/formula/openssh)

```sh
umask 077
signing_ssh_keygen="$(brew --prefix openssh)/bin/ssh-keygen"
"$signing_ssh_keygen" -t ed25519-sk -O verify-required -f "$owner_signing_dir/phase-token"
shasum -a 256 "$owner_signing_dir/phase-token.pub"
```

Deploy the reviewed, expand-compatible build and check its immutable Vercel deployment and canonical alias. Before collecting evidence, establish exclusive control over deploys, rollbacks and alias changes. Wait for any that could restore a predecessor to finish. Fence predecessor writes from direct endpoints, worker processes, schedulers and queued or retried work. Drain in-flight transactions and resolve any prepared transactions. Keep the deploy and writer fence through a confirmed contract commit or verified recovery. A fresh production system can use a verified empty writer inventory. The staging hold supplies no drain evidence.

Before contract, pin the reviewed immutable Vercel hostname in the owner config's `deploymentHosts` array. Use lowercase hostnames such as `release-fixture.vercel.app`. The receipt must name an exact member of that array. The CLI fetches the attestation over HTTPS without following redirects.

Prepare a fresh receipt for one invocation, with these fields.

| Field                     | Value                                                                                                                                                                                                                                                                                                         |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `environment`  | 1 and the environment from the owner config                                                                                                                                                                                                                                                                   |
| `manifestSha256`          | SHA-256 of the exact manifest file. The manifest binds the backend, reviewed commit, journal, exact expand prefix, and both entries' full tags, hashes and timestamps.                                                                                                                                        |
| `attempt`                 | A new 32-byte hex nonce from `openssl rand -hex 32`. Set `RELEASE_PHASE_ATTEMPT` to this value for the invocation.                                                                                                                                                                                            |
| `deployment`              | `id` (the immutable Vercel deployment attempt ID), `hostname` (its immutable `*.vercel.app` hostname), `imageDigest`, `buildDigest` (the source image and Vercel output digests as `sha256:<hex>`), `aliasUid` and `aliasUpdatedAt` (the canonical alias UID and provider update time in epoch milliseconds). |
| `drain`                   | `fenceId`, `evidenceSha256` (digest of the retained drain and deploy-fence evidence), and the inventories `webEndpoints`, `workers`, `schedulers`, `queues` as arrays of stable IDs. `outstandingWrites`, `inFlightTransactions` and `preparedTransactions` must each be 0.                                   |
| `observedAt`, `expiresAt` | Epoch milliseconds. Observe after the last alias update and expire within ten minutes of observation.                                                                                                                                                                                                         |

Inspect the provider's alias history or deployment audit as part of the evidence. Any redeployment or alias assignment after observation invalidates the receipt, including a move away and back. The CLI compares the live alias UID, update time and destination immediately before applying contract, along with the immutable deployment and build attestation. If the provider omits the alias revision or the operator cannot establish that the fence held, obtain fresh evidence before proceeding. [Vercel alias API](https://vercel.com/docs/rest-api/aliases/get-an-alias)

Set `RELEASE_PHASE_RECEIPT` and `RELEASE_PHASE_SIGNATURE` to the exact receipt and armored SSHSIG files. Sign on the owner system over the approved bytes, including whitespace, using the `release-phase@interdomestik.com` namespace. Enter the token PIN when prompted and touch the token to complete the signature.

```sh
"$signing_ssh_keygen" -Y sign -f "$owner_signing_dir/phase-token" -n release-phase@interdomestik.com \
  < "$RELEASE_PHASE_RECEIPT" > "$RELEASE_PHASE_SIGNATURE"
```

On the runner, verify the signature format and signer before invoking contract.

```sh
printf 'release-owner namespaces="release-phase@interdomestik.com" %s\n' \
  "$(cat "$RELEASE_PHASE_PUBLIC_KEY")" > "$owner_config_dir/release-allowed-signers"
/usr/bin/ssh-keygen -Y verify -f "$owner_config_dir/release-allowed-signers" -I release-owner \
  -n release-phase@interdomestik.com -s "$RELEASE_PHASE_SIGNATURE" < "$RELEASE_PHASE_RECEIPT"
pnpm exec tsx scripts/ci/migration-phase/run.mjs "$candidate_drizzle" contract
```

After authenticating the receipt, the runner durably reserves its signed nonce in `attemptDirectory` before checking the candidate, manifest or database. It also records attempts that reach the locked database in `drizzle.__release_contract_attempts` before contract SQL. The approval stays spent after a connection, ledger or ACL refusal. Keep the owner store and the database nonce records. Retire the receipt if authentication or reservation could not complete. A retry at expand requires a new nonce and signed receipt after the owner rechecks the writer and deployment fence.

## Recovery and predecessor builds

Before contract, restore a predecessor only with evidence that the exact predecessor build can write against expand. Once contract may have started, keep the fence and recover forward or use an attested contract-compatible build. Preserve same-week rate publications. The separately authorized WP-15 sales pause and restore continue to govern sales admission.

For an uncertain commit, keep the original manifest and fence. Run the verification-only command from the pinned checkout. It must acquire the same database lock, which waits for the original transaction/session to end. If the lock times out, wait and run recovery again. An exact contract ledger and matching schema return `verified-committed`. `RECOVERY_AT_EXPAND` means the exact expand prefix and schema remain. Recheck the fence and obtain a fresh approval before retrying contract. Any other ledger or schema divergence stops recovery.

```sh
pnpm exec tsx scripts/ci/migration-phase/run.mjs "$candidate_drizzle" recover
```

## Guarded PG16 rehearsal

Use a fresh, exclusively assigned PostgreSQL 16 cluster and set `DATABASE_URL` to its superuser connection at `127.0.0.1` with an explicit port. Set `RELEASE_PHASE_DISPOSABLE_CLUSTER=1` to authorize fixture role creation and cleanup. The `0114` ownership suite runs first because a full journal build creates the same fixed roles. CI supplies a separate fresh service for the ownership suite because it migrates the E2E database before running journal parity. Rehearse from the independently reviewed runner checkout on M5. Run the WP-07 rehearsal against the exact #2161 candidate export containing the renumbered pair. Keep the candidate commit, `inspect` output and test result together.

```sh
mac_job=/Users/arbenlila/development/rc31-scratch/verify-scripts/mac-job
runner_head=$(git rev-parse HEAD)
REQUIRE_JOURNAL_SCHEMA_PARITY=1 REQUIRE_RELEASE_PHASE_WP07=1 RELEASE_PHASE_DISPOSABLE_CLUSTER=1 \
  RELEASE_PHASE_CANDIDATE_ROOT="$candidate_export" \
  RELEASE_PHASE_WP07_CANDIDATE="$candidate_drizzle" RELEASE_PHASE_WP07_COMMIT="$candidate_commit" \
  "$mac_job" run pre-check release-phase-pg16 "$PWD" "$runner_head" -- pnpm db:journal:parity
```

### Runtime grant boundaries

For an expand that crosses `0116_wp15_runtime_grants` or a later registered
replacement, provide `runtimeGrantsAclSha256` in the owner config. Each migration
tag maps to an object with `baseline` and `final` SHA-256 pins. Each pin hashes
the UTF-8 bytes of `JSON.stringify({ posture, acl })` in that field order, using
`inspectReleaseRuntime` and `inspectReleaseRuntimeAcl` with
`search_path = pg_catalog, pg_temp`. Routine evidence includes `prosecdef`.
The two lock-only trigger functions, `sponsor_reject_update_fn()` and
`exchange_rate_reject_mutation_fn()`, also record the SHA-256 of their full
definitions alongside their owners and ACLs. Regenerate both pins with the
reviewed runner when preparing the 0116 expand.

Owner decision 2026-12-12: "1". The repository's migration and code pins, ACL
baselines and finals included, are re-measured on the exact candidate head by the
reviewed measurement tooling on M5 or Z620, never by hand. An independent GPT R-02
review verifies that they match the measurement and the code, the Claude lead
approves them, and the merge record notifies the owner. This does not cover the
owner-held release config, signing or any widening of a guard or admission, which
stay with the owner (`RULES.md`, R-01).
Use the runner's `registrySha256` from `inspect`, which binds the contract policy
and the ordered runtime-grants registry. The runner refuses an unknown pin tag
or a pending unregistered migration that references the provisioner with
`RUNTIME_GRANTS_BOUNDARY_UNREGISTERED`.

The runner records both boundaries under
the migration tag and the expand transaction ID. A missing or wrong pin, or a
failure to record the evidence, rolls back the expand. A role-less scratch can
apply the journal without ACL pins.

Apply 0116 only on a verified unused first build with an empty writer inventory,
or on a serving target where the compatible push, notification preference, CRM
task and billing writers are already deployed. For a serving target, drain and
fence all predecessor deployments and jobs, then keep the target closed through
final attestation. After 0116, application rollback requires a build with the
compatible writers. Grant recovery uses a new registered migration that replaces
the provisioning function with the corrected complete list and reapplies it.
On staging option 1, the owner calls the journaled provisioner after creating
the runtime role in the same transaction.

The release CLI rehearsal uses PostgreSQL 16. Release of the integrated suffix
requires WP-15 release-runner admission for 0114's seven function ownership transfers to two roles.
PostgreSQL 17 production release also requires WP-15 runner admission.
The PostgreSQL 17 database proofs cover journal application and provisioning
after role creation.
