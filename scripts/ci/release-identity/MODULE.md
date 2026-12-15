# Release identity (W7a-1, dormant)

The release-identity core: a signed v2 authorization envelope, a durable append-only journal per
release door, a deterministic fold of that journal, and a process-lifetime lock. It is scratch-only.
Nothing here is wired into `cd.yml`, the migration runner, a required check or a provider, and no
hosted action runs: `runDoor` refuses every action unless the caller supplies an executor, and it
accepts an executor only for the `scratch` environment. Live migration integration, provider
observation, rollback qualification, opening authorization and A10 completion are later PRs.

## Files

- `strict-json.mjs` bounded parser that rejects duplicate keys, `__proto__`, non-integers and
  trailing text; canonical encoding used for journal entries and their hashes.
- `schema.mjs`, `envelope.mjs` the strict envelope: exact key set per action, no unknown field.
- `record.mjs` authenticates door records and binds them to fresh v2 authorizations offline.
- `sshsig.mjs` fixed-purpose SSHSIG verification through `/usr/bin/ssh-keygen`. Two fixed
  namespaces (`release-phase@` for envelopes, `release-door@` for door records); a signature for
  one purpose or for the v1 receipt shape is refused for the other.
- `store.mjs` store layout and identity. `journal.mjs` publication and reads. `entry.mjs` entry
  schemas. `fold.mjs` the deterministic state. `claim.mjs` the checks made under the lock.
  `reconcile.mjs` closes unresolved generations. `lock.mjs` the lock. `door.mjs` one invocation.

## Contract

- **Filesystem.** A store lives on one trusted, local, single-host filesystem. Network
  filesystems (NFS, SMB, FUSE mounts) are unsupported: their `flock` and `link()` semantics are
  not proven. The lock file is created once by `initStore`; its inode is never unlinked, renamed
  or replaced, and a runner never creates it. A replaced inode is detected (`DOOR_LOCK_LOST`).
  Both identity checks open `identity.json` in nonblocking mode and require a regular file on
  that descriptor. They read at most 1025 bytes and reject empty, changed-length or over-1-KiB
  inputs before parsing (`STORE_IDENTITY_MISSING_OR_SIZE`).
- **Lock.** The runner opens the lock file and keeps that descriptor for its whole life. A
  short-lived helper (`lockf` on macOS, `flock` on Linux) locks the same open file description as
  its inherited fd 3 and exits; the runner proceeds only after the helper exited with success.
  Exit 75 is `DOOR_BUSY`; every other helper outcome is `DOOR_LOCK_ERROR` and fails closed. There
  is no unlock, no early close and no timeout: the kernel drops the lock when the process dies.
  The descriptor is passed to the helper only, never to another child (a test proves a surviving
  child does not keep the lock). Liveness is re-checked after every awaited step, immediately before every journal write and
  before the effect.
- **Journal.** `N.begin` and `N.end` are written as temp file (every byte, looping on short
  writes and read back before linking), `fsync`, `link()`, directory `fsync`. `link()` never overwrites: a second writer of a name gets `EEXIST`. A directory-sync
  failure is `JOURNAL_SYNC_FAILED` and the state is treated as unknown. Entries are canonical JSON;
  anything else in the journal directory (except `.tmp.*`) refuses the store (`STORE_DIVERGED`).
  Physical power-loss durability is not tested.
- **Fold.** State is a pure function of the entries. `pending` means an operation is unresolved.
  Only a `fence` that names every unresolved generation exactly (`resolves`) may follow, and only a
  committed one clears them. A refused `contract` whose ledger position is not established, an
  `uncertain` end, an abandoned slot and a failed resolver all stay unresolved.
- **Spent nonces.** `reserveAttempt` records each envelope nonce in the store's own `spent/`
  directory before the lock is taken. It is independent of the database nonce reservation, which is
  untouched.
- **Hosted actions and `open`.** Every hosted action (any environment other than `scratch`, a store
  whose bounded identity is not scratch for any action, or no executor) returns
  `HOSTED_ACTION_REFUSED` before any signature verification (an unreadable or incomplete identity
  is refused with its own store code at the same point; the rest of the layout is validated after
  verification), journal entry or nonce write, even when an executor is supplied. `open`
  stays a parseable v2 action and the fold understands it, but it is not executable in this PR:
  `runDoor` refuses it (`OPEN_ACTION_REFUSED`) before dispatch. A store identity mismatch is
  refused before a nonce is spent.
- **Authenticated bytes.** The runner takes one private copy of the envelope and signature on
  entry; that copy is verified, parsed and hashed, never the caller's buffer.
- **Target.** Each begin entry carries the signed target (`doorRecordSha256`, `deploymentId`,
  `configSha256`). A committed contract, or a recovery that concludes `verified-committed`, makes
  the fold hold that target; the next `verify` must match it (`TARGET_MISMATCH`).
- **Resolvers.** A resolving fence binds, in its own end entry, the hash of the exact conclusion
  (`endSha256`) of every generation it closed. Removing or replacing that `.end` later diverges the
  store instead of leaving the head unchanged.
- **Capacity.** Under the lock, count stored entries plus one for each unresolved generation
  missing its `.end`. Each older conclusion published moves one from missing to stored. A claim
  needs its own `.begin` and `.end` within the 4096-entry cap. Ordinary claims also reserve five
  entries for one abandoned conclusion, a recovery and its retry. Admission fails before any
  journal write with `JOURNAL_TOO_LARGE` if the required entries do not fit.
- **Recovery.** A commit clears the set. Refusal or uncertainty adds two entries to the count.
  Interruption after `.begin` or any later step adds at most two, including the resolver's own
  missing conclusion if it joins the set. A fresh recovery therefore reserves one more pair for
  a retry naming the entire resulting set. If the last generation attempted recovery and work
  remains pending, the next fence spends that reservation, including when the failed resolver
  joined the set. It pays for all missing conclusions and its own pair. This funds one retry.
  If that retry also fails, further attempts require remaining space or owner intervention.
- **Limits.** The envelope and each entry are limited to 16 KiB. A resolving fence names at most
  32 unresolved generations (`MAX_UNRESOLVED`). A larger set requires owner action and rejects
  every claim with `TOO_MANY_UNRESOLVED`.
  **Exception to "a failed resolver stays unresolved":** a resolver that names the maximum of 32
  generations is not tracked as unresolved if it fails or is interrupted, including after its
  executor returned and before its `.end`. Its begin stays in the hash chain, the door stays closed,
  the same 32 generations stay unresolved and still fit one envelope, and the next fence repeats the
  fence effect (closing the door again) while resolving them. This is acceptable only for the
  scratch door, while journal space remains. A commit is reported only after the stored journal still reads and folds.

## Signed door records (W7a-2a, dormant)

Door record v1 is canonical UTF-8 JSON with exactly these fields, at most 16 KiB. Each
detached SSHSIG is at most 4 KiB.

- `version` is 1. `environment`, `teamId`, `projectId`, `door` and `storeId` use the v2 scope.
  Only `https://${door}` is the application origin. It must match the independent origin for
  the environment. The deployment `hostname` identifies a provider resource only.
- `commitSha` is a full commit SHA. `buildId` identifies a unique build. `deploymentId`,
  `hostname`, `imageDigest` and `buildDigest` identify the exact immutable deployment and artifacts.
- `configSha256`, `provenanceSha256`, `journalSha256`, `registrySha256`, positive `ledgerCount`
  and ordered `ledgerSha256` describe the expected configuration, provenance and full ledger.
- `predecessorRecordSha256` and `compatibilitySha256` are both SHA-256 digests or both null.
  Only an independently established first release takes the null pair.

`authenticateRecord(material, expected)` takes private copies of `recordBytes` and
`recordSignature` and checks the door signature under `release-door@interdomestik.com`.
It returns the authenticated `record`, `identitySha256` and `target`. Hash the canonical record
including the predecessor and omitting only `compatibilitySha256` for the immutable identity.
Compatibility evidence can refer to this identity before the signer adds its commitment.
The target holds `doorRecordSha256` over the exact completed record bytes without the signature,
plus `deploymentId` and `configSha256`. Historical authentication needs no old authorization.

The trusted verifier supplies `expected.record` independently for every field, including build
identity and provenance, plus `origin`, `firstRelease`, the active `doorKey` pin and a current
`revokedSha256` list of withdrawn identities, records and authorizations. No verification
assertion in the material establishes trust. Missing or inconsistent evidence throws a stable
error code.

`bindRecord(material, expected)` snapshots all four buffers before authentication. It also checks
`envelopeBytes` and `envelopeSignature` under `release-phase@interdomestik.com` with the independent
`phaseKey`, time `now` in milliseconds, requested `action` and expected `target`. The fresh v2
authorization must match the scope and all three target fields. A contract must also agree on the
immutable deployment fields. The result adds `status` of `RECORD_BOUND`, the authenticated
`envelope` and its byte digest `authSha256`. Restore retains the signed `viaDoorRecordSha256`
exactly, including explicit null.

Binding covers contract, verify and restore only. It establishes neither compatibility nor
eligibility, including the qualification of a restore via another record. It makes no claim,
reserves no nonce, writes no journal or release state and runs no SQL, executor or provider call.
The existing scratch, hosted-action, recovery and opening restrictions remain in force.

## W7a-3a immutable preparation

The CD scope admits a single fresh, main-branch preparation dispatch for the exact approved
commit. Both jobs bind the scope receipt and protected approval to that attempt. The producer
builds Vercel output and an OCI candidate in disposable source trees with one compiled identity.
The configuration v1 commitment covers both effective projections, including fingerprints of
client keys and explicit absence of optional keys. Build evidence carries no raw keys,
credentials or pulled environment. Preparation gives neither builder Sentry upload credentials.

The v2 manifest projects the build identity and image digest. Its output digest names the
canonical inventory of the complete deployable tree and producer identity. The consumer checks
the immutable artifact ID and transport digest, restores a private verified tree, then checks the
retained image provenance, SPDX bundle and file-subject inventory bundle against the exact
signing workflow and attempt. It recomputes the configuration, inventory and provenance digests.
Every refusal keeps the release on HOLD. Successful independent verification ends at
`ARTIFACT_VERIFIED`.

The verified evidence supplies the W7a-2a environment, door, commit SHA, build ID, image digest,
build digest, configuration digest and provenance digest. Provider-resolved deployment identity
and the remaining independent expectations are required before authenticating a signed record.

## Tests

`scripts/ci/release-identity-*.test.mjs` run in the standard contract shards. The child-process
runner and the signing fixtures are scratch-only (`release-identity-test-*.mjs`); the signing key is
ephemeral and in memory.
