# Test lanes

The advisory inventory lists tracked test files by lane. R-14 requires a lane or an entry in `scripts/ci/test-lane-exclusions.json` giving a reason, owner and end condition.

**The text on the way is what somebody read. The check cannot judge the quality of the reading, other workflows, scripts and imports, moved tags or branches, or runner and repository settings. Another workflow that uses the concurrency group of a lane can cancel that lane, and the lane keeps its credit. It does not prove case execution. A Vitest filter active only when VITEST is set and a describe already skipped by a helper can escape detection. Node files count by name or command list even if every case is skipped.**

`way.mjs` follows every YAML `uses` from each workflow in `LANE_STEPS`, including reusable workflows and local action manifests. It holds the whole workflow, every tracked file under each local action, and three scripts in `scripts/ci/` whose answers choose what these workflows run (`main-coverage-reuse.mjs`, which can leave out the coverage lane, `main-e2e-reuse.mjs` and `legacy-validation-surface.mjs`). An external reference adds no files. Its form is `owner/repository`, an optional path, `@` and a name without spaces; owner, repository and path hold only letters, digits, `_`, `.` (not in the owner) and `-`, and no part is `..`. A name of 40 hexadecimal digits counts as a full commit. The inventory prints a reference with any other name under LIMIT and does not judge whether Git accepts that name. Any other `uses` is refused.

Run `node --test scripts/ci/test-lanes/way.test.mjs` for the fast comparison. SHA-256 covers every byte, including comments and trailing spaces, with only CRLF changed to LF. After reading a change, run `node scripts/ci/test-lanes/membership.mjs --record PATH` for that repository-relative path and include `scripts/ci/test-lane-way-digests.json` in the same pull request. Remove obsolete entries when a file leaves every way. On GitHub a pull request starts the check when it changes a workflow, a local action, one of the three scripts or the digests; the nightly run compares them again. When a change breaks the setup action itself, the run is red before the comparison. A mismatch withdraws credit only from lanes that reach the file, or that use the action from which it was deleted.

`lane-steps.mjs` finds the named step exactly once in its job. `lane-commands.mjs` checks the trimmed command. The full inventory (`node scripts/ci/test-lanes/membership.mjs`) takes several minutes. It uses Playwright's list, Vitest case selection, the contract shard plan and the database inventory. Playwright and Vitest omit files where they see only skipped cases. Vitest settings outside `KNOWN_SETTINGS` are refused. Database exclusions need an entry here too unless `COVERAGE_RUNS` names the file.

A file that no earlier lane selects goes to a nightly lane by itself:

- `nightly/browser-regression`: every other browser spec, in the projects `ks-sq`, `mk-mk` and `pilot-mk`, as a step of `e2e-nightly.yml`. The pilot tenant's own specs (`pilot/c1-*`) run only in `pilot-mk`. A describe block that closes a switch of a whole tenant carries the tag `@closes-switch` and runs in a pass of its own, one test at a time. `pnpm --filter @interdomestik/web run e2e:regression` runs the same passes by hand over all specs.
- `nightly/browser-one-door`: the two specs whose cases skip themselves on every tenant host, in the lanes `front-door` and `smoke-ida` of `run-e2e-lane.mjs`, in the smoke step of `e2e-nightly.yml`.
- `nightly/repository-tools`: the tests of `scripts/`, `tools/`, `packages/qa` and `apps/web/scripts`, in `test-lanes.yml`. Only the `.ts` files get the TypeScript loader.

Also not seen: a single skipped case inside a selected file, and a case that skips itself while it runs. For the last, `OPT_IN` looks in the text of a browser spec for the settings known today, and the one-door specs count only in their own lane.

The lanes and the check are advisory, and no gate may lean on them. Making one required is a decision under R-10, with a trial on the last twenty merges, and needs credit from executed cases first.
