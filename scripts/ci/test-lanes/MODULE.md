# Test lanes

`node scripts/ci/test-lanes/membership.mjs` prints how many test files each lane runs. The rule (R-14): every tracked test file runs in a lane, or stands in `scripts/ci/test-lane-exclusions.json` with a reason, an owner and the condition that ends the exception. `membership.test.mjs` refuses anything else.

The selections are read from the workflows and configurations that run them: a lane that loses its command is an error, not an empty lane. Database tests keep their own inventory in `scripts/ci/db-lanes`, which already refuses a file without a lane.

A file that no earlier lane selects goes to a nightly lane by itself:

- `nightly/browser-regression`: every other browser spec, in the projects `ks-sq`, `mk-mk` and `pilot-mk`, as a step of `e2e-nightly.yml`. The pilot tenant's own specs (`pilot/c1-*`) run only in `pilot-mk`. A describe block that closes a switch of a whole tenant carries the tag `@closes-switch` and runs in a pass of its own, one test at a time. `pnpm --filter @interdomestik/web run e2e:regression` runs the same passes by hand over all specs.
- `nightly/browser-one-door`: the two specs whose cases skip themselves on every tenant host, in the lanes `front-door` and `smoke-ida` of `run-e2e-lane.mjs`, in the smoke step of `e2e-nightly.yml`.
- `nightly/repository-tools`: the tests of `scripts/`, `tools/`, `packages/qa` and `apps/web/scripts`, in `test-lanes.yml`. Only the `.ts` files get the TypeScript loader.

A browser spec whose cases are all set aside (`@quarantine`, `@legacy`, a skipped top-level block or an opt-in setting that no browser workflow gives, also below `e2e/gate`) counts as running nowhere and must be listed. A single skipped case inside a running file is not seen here.

The lanes and the check are advisory. Making one required is a decision under R-10, with a trial on the last twenty merges.
