# Test lanes

`node scripts/ci/test-lanes/membership.mjs` prints how many test files each lane is wired to run. The rule (R-14): every tracked test file is wired into a lane, or stands in `scripts/ci/test-lane-exclusions.json` with a reason, an owner and the condition that ends the exception. `membership.test.mjs` refuses anything else.

**This shows which files a lane is wired to run, not which cases were executed. A Vitest filter that applies only while VITEST is set, or a describe that a helper has already skipped, is not seen.**

A file gets credit only where a lane is wired to run it. Two questions decide that:

- Does a known way lead to the step? `lane-steps.mjs` names the step of each lane, and `known-forms.mjs` every form in which a workflow may lead to it: the event, the job, each job it needs, each step before it, the actions of this repository, the exact environment and inputs of each place (`known-settings.mjs`), and what each step runs whose answer decides (`run_broad`, the policy behind it, the reuse of coverage). A key, condition, command or value that is not named there is an error with its place, until somebody has read it and added it. `membership.mjs` holds the only command of each step.
- Does the step's own runner select a case of the file? `playwright test --list` with the lane's arguments, `vitest-cases.mjs` in each package of the coverage gate, the shard plan of the contract tests, and the inventory of `scripts/ci/db-lanes` with its exclusions, as far as `lane-steps.mjs` knows its lanes. Playwright and Vitest select no case of a file whose cases they see as skipped, so such a file does not count there. The Node runner is not asked: its files count by their name or by the list in a command, even if every case in them is skipped. `vitest-cases.mjs` compares the settings of a package with Vitest's own; one that is not in `KNOWN_SETTINGS`, such as a name pattern or a shard, is an error. A test that the database lanes exclude has to stand on the list here too, unless `COVERAGE_RUNS` names it.

Judged is how a lane is wired. What a known command, a pinned action or a tool does inside is code under review, not judged here.

The check therefore starts the runners and takes about five minutes.

A file that no earlier lane selects goes to a nightly lane by itself:

- `nightly/browser-regression`: every other browser spec, in the projects `ks-sq`, `mk-mk` and `pilot-mk`, as a step of `e2e-nightly.yml`. The pilot tenant's own specs (`pilot/c1-*`) run only in `pilot-mk`. A describe block that closes a switch of a whole tenant carries the tag `@closes-switch` and runs in a pass of its own, one test at a time. `pnpm --filter @interdomestik/web run e2e:regression` runs the same passes by hand over all specs.
- `nightly/browser-one-door`: the two specs whose cases skip themselves on every tenant host, in the lanes `front-door` and `smoke-ida` of `run-e2e-lane.mjs`, in the smoke step of `e2e-nightly.yml`.
- `nightly/repository-tools`: the tests of `scripts/`, `tools/`, `packages/qa` and `apps/web/scripts`, in `test-lanes.yml`. Only the `.ts` files get the TypeScript loader.

Also not seen: a single skipped case inside a selected file, and a case that skips itself while it runs. For the last, `OPT_IN` looks in the text of a browser spec for the settings known today, and the one-door specs count only in their own lane.

The lanes and the check are advisory, and no gate may lean on them. Making one required is a decision under R-10, with a trial on the last twenty merges, and needs credit from executed cases first.
