#!/usr/bin/env bash
set -euo pipefail

image='docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7'
checkout_sha=$(git rev-parse --verify HEAD)
[[ $checkout_sha =~ ^[a-f0-9]{40}$ && $(uname -s) == Linux && $(uname -m) == x86_64 ]] || exit 1
if [[ ${GITHUB_ACTIONS:-} == true ]]; then
  [[ $checkout_sha == "${GITHUB_SHA:-}" && ${REQUIRE_STAGING_PG17_FRESH_RELEASE:-} == 1 ]] || exit 1
fi
fixture_password=$(openssl rand -hex 24)
fixture_marker=$(openssl rand -hex 24)
[[ $fixture_password =~ ^[a-f0-9]{48}$ && $fixture_marker =~ ^[a-f0-9]{48}$ &&
  $fixture_marker != "$fixture_password" ]] || exit 1
unset DATABASE_URL DATABASE_URL_RLS SEED_TARGET_CONFIRM
for variable in "${!PG@}"; do unset "$variable"; done
scratch=$(mktemp -d)
tap="$scratch/result.tap"
container=''
cleanup() {
  local result=$? remaining
  trap - EXIT
  if [[ -n $container ]]; then
    if docker rm --force --volumes "$container" >/dev/null &&
      remaining=$(docker ps --all --no-trunc --filter "id=$container" --format '{{.ID}}') &&
      [[ -z $remaining ]]; then
      printf '%s\n' 'Protected A1 PG17 fixture disposal verified.'
    else
      printf '%s\n' 'Protected A1 PG17 fixture disposal failed.' >&2
      result=1
    fi
  fi
  rm -rf -- "$scratch" || result=1
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

openssl req -x509 -newkey rsa:2048 -nodes -days 1 -subj '/CN=127.0.0.1' \
  -addext 'subjectAltName=IP:127.0.0.1' -addext 'basicConstraints=critical,CA:TRUE' \
  -keyout "$scratch/server.key" -out "$scratch/server.crt" 2>/dev/null
container=$(POSTGRES_PASSWORD="$fixture_password" docker run --detach --pull=never \
  --platform linux/amd64 --memory 1g --cpus 2 --tmpfs /var/lib/postgresql/data \
  --publish 127.0.0.1::5432 --env POSTGRES_USER=a1_fixture_admin --env POSTGRES_PASSWORD \
  --env POSTGRES_DB=postgres --env POSTGRES_INITDB_ARGS=--auth-host=scram-sha-256 \
  --mount "type=bind,source=$scratch,target=/fixture,readonly" --entrypoint bash "$image" \
  -ec 'install -d -m 700 -o postgres /tls
       install -m 600 -o postgres /fixture/server.key /tls/server.key
       install -m 644 /fixture/server.crt /tls/server.crt
       exec docker-entrypoint.sh postgres -c ssl=on -c ssl_cert_file=/tls/server.crt         -c ssl_key_file=/tls/server.key -c "interdomestik.fixture_marker=$1"' bash "$fixture_marker")
[[ $container =~ ^[a-f0-9]{64}$ ]] || exit 1
ready=false
for _ in {1..45}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U a1_fixture_admin -d postgres >/dev/null; then
    ready=true
    break
  fi
  sleep 1
done
[[ $ready == true ]] || exit 1
address=$(docker port "$container" 5432/tcp)
[[ $address =~ ^127\.0\.0\.1:[1-9][0-9]{0,4}$ && ${address#*:} -le 65535 ]] || exit 1
export A1_PG17_ADMIN_URL="postgresql://a1_fixture_admin:${fixture_password}@${address}/postgres"
export A1_PG17_MARKER="$fixture_marker"
export A1_PG17_CHECKOUT_SHA="$checkout_sha"
export A1_PG17_TLS_CA="$scratch/server.crt"
printf 'Protected A1 PG17 fixture: checkout=%s\n' "$checkout_sha"

test_result=0
pnpm --filter @interdomestik/database exec tsx --test --test-concurrency=1 --test-reporter=tap test/pg17/a1-reset-protected.test.ts | tee "$tap" || test_result=$?
[[ $test_result == 0 ]] || exit 1
awk '
  /^# (tests|pass|fail|cancelled|skipped|todo) [0-9]+$/ { count[$2] = $3; seen[$2]++ }
  END {
    split("tests pass fail cancelled skipped todo", keys, " ")
    for (i in keys) if (seen[keys[i]] != 1) exit 1
    if (count["tests"] < 10 || count["pass"] != count["tests"] || count["fail"] != 0 ||
        count["cancelled"] != 0 || count["skipped"] != 0 || count["todo"] != 0) exit 1
  }
' "$tap"
printf '%s\n' 'Protected A1 PG17 proof passed with zero skips.'
