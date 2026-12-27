# Database test lanes

Run `node scripts/ci/db-lanes/inventory.mjs` from the repository to print the tracked file inventory. CI reads the same inventory before launching the advisory tests. Stage new tests before checking their selection locally.

The Database Lanes workflow sources `advisory-steps.sh` for PG execution, inventory and unit execution, and the job summary. The workflow owns step conditions and environment inputs. `audit-workflow-model.mjs` parses the workflow job model and checks the audit workflow files against the PR base.

The inventory records the explicit RLS and journal parity selectors in `ci.yml` for broad validation. It follows literal package-script forwarding and reports unsupported selectors before falling back to advisory selection. Release-gate and coverage credit requires an unconditional job, test step, and prerequisite job chain.

For a ready pull request to main, the inventory reads the required audit wiring and contract selectors from its base commit and reproduces the full or product selection for the tested merge. The branch-protection `audit` context enforces the planned matrix. Changes to the audit or advisory configuration, selector sources, or dependency inputs leave all contracts in the advisory fallback. Drafts, nightly and manual runs, and unrecognized or unavailable base inputs also retain the full fallback. Contract and release-gate files without credit use the advisory unit step, which uses the existing contract shards and runs release-gate tests from the repository root.

The lead prepush DB lane invokes the same `node scripts/ci/db-lanes/run.mjs unit` entry point. It uses static credit when the environment provides `GITHUB_EVENT_NAME`, `GITHUB_BASE_REF`, `GITHUB_HEAD_REF`, `GITHUB_SHA`, `BASE_SHA`, `HEAD_SHA`, and `PR_DRAFT` and the checked-out merge matches those values. A detached candidate head with only `PREGATE_BASE_SHA` cannot establish that identity and runs the full contract fallback. An unreadable or malformed checked-out `ci.yml` also leaves all contracts in fallback.

Coverage credit also requires a Vitest configuration and suite whose registrations and cases can be proven unconditional, along with inclusion in Vitest's coverage listing. Unproven suites use the advisory Vitest lane if its project selects the file. A tracked, unexcluded suite with no matching lane is reported by path. On broad pull requests, the Database Lanes workflow reports execution. The database and release-gate runners count passing, failed, skipped, TODO, cancelled, and retried cases by file. The advisory contract reporter counts executed cases per file and names every selected file with zero. The orphan check and lane outcomes are advisory until admitted under R-10 with owner approval.

The advisory job runs database-package TypeScript tests with Node. Top-level tests run without a database unless they use a live fixture or a database test suffix. Tests under `packages/database/test/pg/` and `packages/database/test/rls/` without protected credit run on the job's loopback-only, journal-built PG service. Use `.rls.test.ts`, `.postgres.test.ts`, `.pg.test.ts`, or `.integration.test.ts` for new database suites in `apps/web/src/` or `packages/domain-*/src/`. Discovery scans tracked test sources for database and environment markers. A manifest entry can also identify a tracked test that accesses the database only through a fixture. Use the existing fixture appropriate to the suite and assert the effective role where required. Each exclusion specifies the file, reason, owner, and removal condition.

When protected RLS credit is unavailable, the legacy Node proofs that need PostgreSQL use `advisory/node-pg`. The advisory runner reuses the staff RLS provisioner for the restricted login on the disposable PG service. Staff detail proofs receive staff fixture settings in `advisory/vitest-staff-rls`. The eleven opt-in pilot sales, public intake, and identity contracts receive their fixture settings in a separate serial web invocation within `advisory/vitest-pg`. The owner, restricted, and independent auth clients all use the same disposable database.

`conditional/pg17-staging-fresh` records the two PG17.12 staging qualification suites. They run on relevant pull requests to main and on the nightly main schedule in the standalone disposable workflow. The existing required audit and the PG advisory runner keep their own selectors.

## Follow-up (WP-16.2)

Done in `scripts/ci/test-lanes`: it compares the tracked browser specs and the tests of repository tools with the lanes that are wired to run them (not with executed cases), and refuses a file without a lane or a listed reason.

## Restricted pool evidence

Serial application realms publish distinct one-connection clients. A supervisor
binds the selected file or explicit child to its own receipt. Only isolated
race selections may declare their named capacity before importing the database.
Administrative fixture clients remain independent of application transactions.
The transaction check resolves driver types and follows imports and callback
bindings. Exact source locations identify fixture-only controls and intentional
denials. Neither earns restricted transaction credit. Each published pool must
hold its declared number of backends while one more reservation waits, then
resume on a held backend. Reset ends the publication lifecycle.
