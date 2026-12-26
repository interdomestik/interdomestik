# Readiness check of a target

It shows from the target's own answers whether one environment, staging or production, meets part 8 of [DIRECTION](../engineering/DIRECTION.md) and the [database baseline](../engineering/DB-BASELINE.md). It changes nothing. The check itself opens no connection: a person with access collects three answers, and the script judges the files.

## 0. Mark the database once

A database does not know its project. Right after a project is created, its owner opens the SQL editor of that project, reads the reference in the address of the page, and runs this with it (20 letters):

```sql
comment on database postgres is 'interdomestik project PROJECT_REF';
```

Both queries return the mark, and the check refuses an answer without it or with another one. The mark is a statement of the owner, not of the provider: read the address again before you run it. A copy of a database carries the mark of its source, so a restored project is marked again.

## 1. Collect

| Answer                      | How                                                                                                             | File            |
| --------------------------- | --------------------------------------------------------------------------------------------------------------- | --------------- |
| Database settings           | Run `scripts/release-readiness/target-settings.sql` as the owner role, for example in the provider's SQL editor | `settings.json` |
| What the tenant login sees  | Log in as `interdomestik_runtime_rls` itself and run `scripts/release-readiness/tenant-reads.sql`               | `reads.json`    |
| Settings of the application | Copy the line that begins with `[startup-settings]` from the log of the running version                         | `start.txt`     |

Save each result cell unchanged, outside the repository. The answers hold names, counts and public identities. They hold no password, address or personal data.

## 2. Judge

Use a checkout of the exact released commit, because the check compares the applied migrations with it.

```sh
node scripts/release-readiness/check-target.mjs --target production --pilot-tenant tenant_mk --project PROJECT_REF \
  --settings settings.json --tenant-reads reads.json --start-report start.txt --opening
```

The hosts that sign-in may trust are not written here: the check reads the application's own list for the target (`apps/web/src/lib/auth/deployment-hosts.ts`) from the same checkout. A wrong, a missing and an additional host all fail.

Only all three answers together can end in `PASS`. Without `--opening` a missing answer is a `REVIEW`, with it a `FAIL`. Each control is `PASS`, `FAIL` or `REVIEW`. The last line and the exit code say `PASS` only when nothing failed and nothing waits for a review. A `REVIEW` line needs a named person: the list of accounts, and each policy that does not name the tenant setting.

## 3. What no query shows

The owner checks these in the provider's pages ([baseline, part 10](../engineering/DB-BASELINE.md)): Data API off, sign-up of the provider off, encrypted connections enforced, pooler sizes, backups with point-in-time recovery and their retention, compute size. The certificate check of the application's own connections (DB-21) is not covered here either.

## Start of a release

A production release prints the settings line and stops when a required value is missing, malformed, shared between two secrets, or belongs to another host or project, when the two database addresses name different databases, or when the public tenant is not the pilot entity `tenant_mk`. It names the setting and the reason, never the value. Staging prints the same line and starts. The rules are in `apps/web/src/lib/startup-settings`.

## Restore drill

```sh
node scripts/release-readiness/restore-drill/run.mjs --scenario lost-server --output drill.json
node scripts/release-readiness/restore-drill/run.mjs --scenario operator-error --output drill-error.json
```

The drill needs Docker and about two minutes. It builds its own disposable database with synthetic data, confirms payments with documents, loses the server or undoes a wrong statement, restores a separate server, and measures the recovery point and the recovery time against the approved objectives. Payments are compared one by one, and the loss of documents counts from the oldest one that did not come back. Every container and volume gets a random label of the run; the drill uses and removes only what carries it.

The record is written into `tmp/readiness` of the checkout, after the cleanup. When something could not be removed, the record names it and says `"passed": false`. Control-C or a stop signal also removes everything of the run and leaves no record; a step that is running, such as the seed, ends first. Start the drill with `node` as shown: the `tsx` command kills a run that does not answer a signal at once, and like a forced kill that leaves containers behind. `docker ps -a --filter label=restore-drill.owner` shows them.

The drill proves the procedure. The provider's backup, the stored files of the real project and its keys need the drill of page [J17](../pilot/rehearsal/J17-restore.md) on the isolated recovery project.

## Speed and concurrent sessions

`scripts/rehearsal/performance` belongs to page [J19](../pilot/rehearsal/J19-load-speed.md). The roster and the result are files in `tmp/readiness` of the checkout; every other place is refused. A local run is always a `TRIAL`: it cannot close the gate. A hosted run is also a `TRIAL` unless it covers every journey for both entities with thirteen accounts and ten waves in which all sessions overlap. The script refuses every target except a local server and, started by the owner with `--owner-run`, the staging door.

All sessions of one run share the measuring machine. Watch its processor: a machine that is busy with thirteen slowed browsers measures itself. Compare with one wave of a single session per role, and split the roster over several machines when the two differ. A result from a busy machine is no evidence about the site, neither good nor bad.
