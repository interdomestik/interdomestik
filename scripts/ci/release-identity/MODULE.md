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
  child does not keep the lock). Liveness is re-checked before every journal write and before the
  effect.
- **Journal.** `N.begin` and `N.end` are written as temp file, `fsync`, `link()`, directory
  `fsync`. `link()` never overwrites: a second writer of a name gets `EEXIST`. A directory-sync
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
- **Hosted actions.** Every hosted action (any environment other than `scratch`, or no executor)
  returns `HOSTED_ACTION_REFUSED` before any signature check, journal entry or nonce write.

## Tests

`scripts/ci/release-identity-*.test.mjs` run in the standard contract shards. The child-process
runner and the signing fixtures are scratch-only (`release-identity-test-*.mjs`); the signing key is
ephemeral and in memory.
