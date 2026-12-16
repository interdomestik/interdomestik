#!/usr/bin/env bash
set -euo pipefail

image='docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7'
checkout_sha=$(git rev-parse HEAD)
if [[ ${GITHUB_ACTIONS:-} != true || ${RUNNER_OS:-} != Linux || ${RUNNER_ARCH:-} != X64 ||
  ! $checkout_sha =~ ^[a-f0-9]{40}$ || $checkout_sha != "${GITHUB_SHA:-}" ||
  ${REQUIRE_STAGING_PG17_FRESH_RELEASE:-} != 1 ]]; then
  printf '%s\n' 'PG17 recovery requires its exact GitHub x64 checkout and required-suite flag.' >&2
  exit 1
fi
fixture_password=$(openssl rand -hex 24)
fixture_marker=$(openssl rand -hex 24)
[[ $fixture_marker =~ ^[a-f0-9]{48}$ && $fixture_password =~ ^[a-f0-9]{48}$ &&
  $fixture_marker != "$fixture_password" ]] || exit 1
unset DATABASE_URL DATABASE_URL_RLS SEED_TARGET_CONFIRM
for variable in "${!PG@}"; do unset "$variable"; done

tap=$(mktemp)
container=''
cleanup() {
  local result=$? remaining
  trap - EXIT
  rm -f -- "$tap" || result=1
  if [[ -n $container ]]; then
    if docker rm --force --volumes "$container" >/dev/null &&
      remaining=$(docker ps --all --no-trunc --filter "id=$container" --format '{{.ID}}') &&
      [[ -z $remaining ]]; then
      printf '%s\n' 'PG17 recovery fixture disposal: verified.'
    else
      printf '%s\n' 'PG17 recovery fixture disposal was not verified.' >&2
      result=1
    fi
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

container=$(POSTGRES_PASSWORD="$fixture_password" docker run --detach --platform linux/amd64 \
  --memory 1g --cpus 2 --tmpfs /var/lib/postgresql/data --publish 127.0.0.1::5432 \
  --env POSTGRES_USER=a1_recovery_fixture --env POSTGRES_PASSWORD --env POSTGRES_DB=postgres \
  --env POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
  "$image" -c "interdomestik.fixture_marker=$fixture_marker" -c shared_preload_libraries=pg_stat_statements \
  -c logging_collector=on -c log_statement=all -c log_parameter_max_length=-1 \
  -c log_parameter_max_length_on_error=-1 -c log_rotation_age=0 -c log_rotation_size=0)
[[ $container =~ ^[a-f0-9]{64}$ ]] || exit 1
ready=false
for _ in {1..45}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U a1_recovery_fixture -d postgres >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
[[ $ready == true ]] || exit 1
address=$(docker port "$container" 5432/tcp)
[[ $address =~ ^127\.0\.0\.1:[1-9][0-9]{0,4}$ && ${address#*:} -le 65535 ]] || exit 1
export DATABASE_URL="postgresql://a1_recovery_fixture:${fixture_password}@${address}/postgres"
export INTERDOMESTIK_PG17_FIXTURE_MARKER="$fixture_marker"
export A1_PG17_RECOVERY_CHECKOUT_SHA="$checkout_sha"
printf 'PG17 recovery fixture: checkout=%s\n' "$checkout_sha"

test_result=0
pnpm --filter @interdomestik/database exec tsx --test --test-concurrency=1 --test-reporter=tap test/pg17/staging-runtime-recovery.test.ts | tee "$tap" || test_result=$?

[[ $test_result == 0 ]] || exit 1
awk '
  /^# (tests|pass|fail|cancelled|skipped|todo) [0-9]+$/ { count[$2] = $3; seen[$2]++ }
  END {
    split("tests pass fail cancelled skipped todo", keys, " ")
    for (i in keys) if (seen[keys[i]] != 1) exit 1
    if (count["tests"] < 1 || count["pass"] != count["tests"] || count["fail"] != 0 ||
        count["cancelled"] != 0 || count["skipped"] != 0 || count["todo"] != 0) exit 1
  }
' "$tap"
printf '%s\n' 'PG17 recovery proof passed with zero skips.'
