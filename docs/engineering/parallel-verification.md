# Parallel verification on M5

Use a dedicated, idle M5 checkout of the candidate, with no local env files. Use the normal
Mac job queue and keep ram-guard enabled. Node 24, pnpm 10.28.2, Bash 5, the pinned Chromium
revision, local Docker and the normal loopback tenant names must be ready. The Docker engine
must have the amd64 PostgreSQL image pinned in `.github/workflows/ci.yml` locally. The runner
uses `--pull=never`. Ports 55438, 5432, 3310 and 3311 must be free. Run from the repository root
outside the serial Mac wrapper, which already owns 55438. Use a fresh directory for each run.

```sh
pnpm install --frozen-lockfile
env -i HOME="$HOME" USER="$USER" PATH="$PATH" TMPDIR="$TMPDIR" \
  VERIFY_PARALLEL=1 node scripts/ci/verify-parallel.mjs
```

If Chromium is in a dedicated cache, pass its absolute `PLAYWRIGHT_BROWSERS_PATH` to `env`.
For just the two browser projects use `VERIFY_PARALLEL=1 pnpm e2e:gate` in the same clean
environment. Leave the flag unset on M4. The prototype records a shell-bound PRE-CHECK on M5
with the normal begin and stamp commands. Only the enrolled serial machine can produce
GATE-EVIDENCE. The separate security guard remains a separate command.

## What to compare

- Save the outer transcript and wall time, the reported peak child RSS and swap before and
  after the run. Each step logs its status and duration. Separate logs under
  `.tmp/verify-parallel/run-*/` survive a sibling failure. Both branches finish before cleanup.
  A failure prevents the stamp. Only the first failing branch in schedule order supplies the
  process exit status when several fail.
- The required RLS sequence runs alone on 55438, with the existing billing serialization and
  pool-of-one proof. CPU checks use 5432. Webpack starts with coverage and runs the normal
  web build including the standalone stamp and size check. Both databases are migrated and
  reset with the canonical seed before setup. The servers refuse stale builds.
- After setup, Playwright lists the complete serial gate selection, including security specs,
  in `.tmp/playwright/local-mac/<head>/discover-*/report.json`. The runner requires both
  projects and compares each `gate-*/report.json` test count with its own discovered count,
  including skips. A missing project or a count mismatch stops the run before smoke.
- Both projects leave `CI` unset as on the serial Mac. The MK expiry fixture checks app port
  3311 and all four database URLs against the prepared loopback service on 5432. It never
  bootstraps a spare in this mode. Each project has its own state, role directory and traces,
  one worker and zero retries. Setup, gate and the single smoke run on KS inherit one fresh
  signing key per invocation through their process environments.
- Expect roughly 8–12 GiB aggregate child RSS during the busiest overlap and 4–7 GiB during
  browsers as planning estimates. Webpack has a 6144 MiB old-space limit and two build CPUs.
  Coverage has two workers and one domain workspace at a time. At most three top-level jobs
  overlap after the unchanged contract shards. Each database has a 1 GiB container limit.
  The five-second RSS sample can miss spikes and double-count shared pages. It excludes the
  Docker VM, OS and other applications. These estimates are unmeasured and are not hard caps.
  Keep the 16–17 GB M4 serial pending the owner's review of M5 timings and memory pressure.
