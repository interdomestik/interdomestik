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
  --env POSTGRES_DB=postgres "$image")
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

query() {
  PGPASSWORD="$fixture_password" docker exec --env PGPASSWORD "$container" \
    psql -h 127.0.0.1 -U postgres -d postgres -AXqt -v ON_ERROR_STOP=1 -c "$1"
}

version=$(query 'SHOW server_version_num')
[[ $version == 170012 ]] || exit 1
wp12_roles="'interdomestik_wp12_guard','interdomestik_wp12_receipt_writer','interdomestik_wp12_verifier'"
initial_roles=$(query "SELECT count(*) FROM pg_roles
  WHERE rolname IN ('interdomestik_runtime_rls',${wp12_roles})")
[[ $initial_roles == 0 ]] || exit 1
query 'ALTER ROLE postgres NOREPLICATION;
       CREATE ROLE anon NOLOGIN NOSUPERUSER NOBYPASSRLS;
       CREATE ROLE authenticated NOLOGIN NOSUPERUSER NOBYPASSRLS;
       CREATE ROLE service_role NOLOGIN NOSUPERUSER BYPASSRLS'

unset DATABASE_URL_RLS PGHOST PGHOSTADDR PGPORT PGUSER PGUSERNAME PGDATABASE PGPASSWORD
unset PGOPTIONS PGSERVICE PGSERVICEFILE PGSSLMODE PGSSLROOTCERT
export DATABASE_URL="postgresql://postgres:${fixture_password}@${address}/postgres"
printf 'PG17 fixture: checkout=%s version=%s\n' "$checkout_sha" "$version"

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

scratch_count=$(query "SELECT count(*) FROM pg_database WHERE datname NOT IN ('postgres','template0','template1')")
count_fixture_roles() {
  query "SELECT count(*) FROM pg_roles
    WHERE rolname !~ '^pg_' AND rolname NOT IN ('postgres','anon','authenticated','service_role')"
}

# Migration 0114 creates these three cluster-wide NOLOGIN roles inside the disposable proof.
verified_wp12_roles=$(query "SELECT count(*) FROM pg_roles WHERE rolname IN (${wp12_roles})
  AND NOT rolcanlogin AND NOT rolinherit AND NOT rolbypassrls AND NOT rolsuper
  AND NOT rolcreaterole AND NOT rolcreatedb AND NOT rolreplication")
if [[ $scratch_count != 0 || $verified_wp12_roles != 3 || $(count_fixture_roles) != 3 ]]; then
  printf '%s\n' 'PG17 fixture has unexpected roles, role privileges, or scratch databases.' >&2
  exit 1
fi
query 'DROP ROLE interdomestik_wp12_guard, interdomestik_wp12_receipt_writer, interdomestik_wp12_verifier'
role_count=$(count_fixture_roles)
printf 'PG17 fixture residue: scratch_databases=%s temporary_roles=%s\n' "$scratch_count" "$role_count"
[[ $test_result == 0 && $summary_result == 0 && $scratch_count == 0 && $role_count == 0 ]] || exit 1
printf '%s\n' 'PG17 proof: 15/15 passed with zero skips.'
