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
- **Limits.** A resolving fence names at most 32 unresolved generations (`MAX_UNRESOLVED`); the
  envelope (16 KiB), the entry (16 KiB, worst case about 10 KiB) and the journal (4096 names) are
  sized so that the largest valid recovery always fits. A claim that would leave the journal without
  room for a recovery is refused before it is made (`JOURNAL_TOO_LARGE`): a recovery is admitted
  only if, after it fails or is interrupted, a retry of two entries still fits, and a retry of the
  unconcluded 32-generation recovery needs only its own entries. Any claim on a store holding more
  than 32 unresolved generations is refused (`TOO_MANY_UNRESOLVED`; that store needs owner action).
  **Exception to "a failed resolver stays unresolved":** a resolver that names the maximum of 32
  generations is not tracked as unresolved if it fails or is interrupted, including after its
  executor returned and before its `.end`. Its begin stays in the hash chain, the door stays closed,
  the same 32 generations stay unresolved and still fit one envelope, and the next fence repeats the
  fence effect (closing the door again) while resolving them. This is acceptable only for the
  scratch door, while journal space remains. A commit is reported only after the stored journal still reads and folds.

## Tests

`scripts/ci/release-identity-*.test.mjs` run in the standard contract shards. The child-process
runner and the signing fixtures are scratch-only (`release-identity-test-*.mjs`); the signing key is
ephemeral and in memory.
