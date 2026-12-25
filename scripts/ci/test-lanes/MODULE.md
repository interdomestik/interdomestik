# Test lanes

`node scripts/ci/test-lanes/membership.mjs` prints how many test files each lane runs. The rule (R-14): every tracked test file runs in a lane, or stands in `scripts/ci/test-lane-exclusions.json` with a reason, an owner and the condition that ends the exception. `membership.test.mjs` refuses anything else.

A file gets credit only where the lane surely runs it. Two questions decide that, and no file name or source text stands in for the answer:

- Does the step run? `lane-steps.mjs` names the step of each lane with the only condition, prerequisites and matrix that are accepted, and `membership.mjs` the only command it may hold. Any other `if`, shell, folder or command is an error until it is reviewed there.
- Does the step's own runner select the file? `playwright test --list` with the lane's arguments (a file whose cases are all marked as skipped does not count), `vitest list` in each package of the coverage gate, the shard plan of the contract tests, and the inventory of `scripts/ci/db-lanes` with its exclusions. A test that the database lanes exclude has to stand on the list here too, unless `COVERAGE_RUNS` names it.

The check therefore starts the runners and takes two to three minutes.

A file that no earlier lane selects goes to a nightly lane by itself:

- `nightly/browser-regression`: every other browser spec, in the projects `ks-sq`, `mk-mk` and `pilot-mk`, as a step of `e2e-nightly.yml`. The pilot tenant's own specs (`pilot/c1-*`) run only in `pilot-mk`. A describe block that closes a switch of a whole tenant carries the tag `@closes-switch` and runs in a pass of its own, one test at a time. `pnpm --filter @interdomestik/web run e2e:regression` runs the same passes by hand over all specs.
- `nightly/browser-one-door`: the two specs whose cases skip themselves on every tenant host, in the lanes `front-door` and `smoke-ida` of `run-e2e-lane.mjs`, in the smoke step of `e2e-nightly.yml`.
- `nightly/repository-tools`: the tests of `scripts/`, `tools/`, `packages/qa` and `apps/web/scripts`, in `test-lanes.yml`. Only the `.ts` files get the TypeScript loader.

Two things are not seen: a single skipped case inside a running file, and a case that skips itself while it runs. For the second, `OPT_IN` names the settings known today, and the one-door specs count only in their own lane.

The lanes and the check are advisory. Making one required is a decision under R-10, with a trial on the last twenty merges.
