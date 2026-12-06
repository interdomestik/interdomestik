#!/usr/bin/env bash
set -euo pipefail

# Pin the Linux amd64 child manifest of the official postgres:17.12 image.
image='docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7'
checkout_sha=$(git rev-parse HEAD)
if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_OS:-} != Linux || ${RUNNER_ARCH:-} != X64 ||
  $checkout_sha != "${GITHUB_SHA:-}" || ${REQUIRE_STAGING_PG17_FRESH_RELEASE:-} != 1 ]]; then
  printf '%s\n' 'PG17 proof requires its exact GitHub x64 checkout and required-suite flag.' >&2
  exit 1
fi
fixture_password=$(openssl rand -hex 24)
fixture_marker=$(openssl rand -hex 24)
[[ $fixture_marker != "$fixture_password" ]] || exit 1

container=''
tap=$(mktemp)
cleanup() {
  local result=$? remaining
  trap - EXIT
  rm -f -- "$tap"
  if [[ -n $container ]]; then
    if docker rm --force --volumes "$container" >/dev/null &&
      remaining=$(docker ps --all --no-trunc --filter "id=$container" --format '{{.ID}}') &&
      [[ -z $remaining ]]; then
      printf '%s\n' 'PG17 fixture disposal: verified.'
    else
      printf '%s\n' 'PG17 fixture disposal was not verified.' >&2
      result=1
    fi
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

container=$(POSTGRES_PASSWORD="$fixture_password" docker run --detach --platform linux/amd64 \
  --memory 1g --cpus 2 \
  --tmpfs /var/lib/postgresql/data --publish 127.0.0.1::5432 \
  --env POSTGRES_USER=postgres --env POSTGRES_PASSWORD \
  --env POSTGRES_DB=postgres "$image" -c "interdomestik.fixture_marker=$fixture_marker")
[[ $container =~ ^[a-f0-9]{64}$ ]] || exit 1

ready=false
for _ in {1..45}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres -d postgres >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
[[ $ready == true ]] || exit 1
address=$(docker port "$container" 5432/tcp)
[[ $address =~ ^127\.0\.0\.1:[0-9]{1,5}$ ]] || exit 1

unset DATABASE_URL_RLS SEED_TARGET_CONFIRM
for variable in "${!PG@}"; do unset "$variable"; done
export DATABASE_URL="postgresql://postgres:${fixture_password}@${address}/postgres"
fixture_database() {
  local mode="$1"
  pnpm --filter @interdomestik/database exec tsx test/pg17/staging-pg17-container.fixture.ts "$mode"
}
if INTERDOMESTIK_PG17_FIXTURE_MARKER= fixture_database prepare >/dev/null 2>&1 ||
  INTERDOMESTIK_PG17_FIXTURE_MARKER="$fixture_password" fixture_database prepare >/dev/null 2>&1; then
  printf '%s\n' 'PG17 fixture accepted an unbound run marker.' >&2
  exit 1
fi
export INTERDOMESTIK_PG17_FIXTURE_MARKER="$fixture_marker"
fixture_database prepare || exit 1
printf '%s\n' 'PG17 fixture: missing and mismatched run markers refused; initial posture verified.'
printf 'PG17 fixture: checkout=%s\n' "$checkout_sha"

test_result=0
pnpm --filter @interdomestik/database exec tsx --test --test-concurrency=1 \
  --test-reporter=tap test/pg17/staging-fresh-release.test.ts \
  test/pg17/staging-reset-transaction.test.ts | tee "$tap" || test_result=$?

# Count the parent test and all named subtests. A skip or a missing summary cannot pass.
summary_result=0
awk '
  /^# (tests|pass|fail|cancelled|skipped|todo) [0-9]+$/ {
    count[$2] = $3
    seen[$2]++
  }
  END {
    split("tests pass fail cancelled skipped todo", keys, " ")
    for (i in keys) if (seen[keys[i]] != 1) exit 1
    if (count["tests"] != 15 || count["pass"] != 15 || count["fail"] != 0 ||
        count["cancelled"] != 0 || count["skipped"] != 0 || count["todo"] != 0) exit 1
  }
' "$tap" || summary_result=$?

fixture_database cleanup || exit 1
[[ $test_result == 0 && $summary_result == 0 ]] || exit 1
printf '%s\n' 'PG17 proof: 15/15 passed with zero skips.'
