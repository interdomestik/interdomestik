#!/usr/bin/env bash
set -euo pipefail

# The same Linux amd64 manifest as the hosted PG17 proof, in an independent container.
image='docker.io/library/postgres:17.12@sha256:e711be2c7ff64c9eb8883fc87571621be6caa2f943d825a49e5d20ac5b0221d7'
fixture_password=$(openssl rand -hex 24)
fixture_marker=$(openssl rand -hex 24)
container=''
cleanup() {
  local result=$? remaining
  trap - EXIT
  if [[ -n $container ]]; then
    if docker rm --force --volumes "$container" >/dev/null &&
      remaining=$(docker ps --all --no-trunc --filter "id=$container" --format '{{.ID}}') &&
      [[ -z $remaining ]]; then
      printf '%s\n' 'A1 PG17 fixture disposal verified.'
    else
      printf '%s\n' 'A1 PG17 fixture disposal failed.' >&2
      result=1
    fi
  fi
  exit "$result"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

container=$(POSTGRES_PASSWORD="$fixture_password" docker run --detach --pull=never \
  --platform linux/amd64 --memory 1g --cpus 2 --tmpfs /var/lib/postgresql/data \
  --publish 127.0.0.1::5432 --env POSTGRES_USER=a1_fixture_admin --env POSTGRES_PASSWORD \
  --env POSTGRES_DB=postgres "$image" -c "interdomestik.fixture_marker=$fixture_marker")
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
[[ $address =~ ^127\.0\.0\.1:[0-9]{1,5}$ ]] || exit 1

unset DATABASE_URL DATABASE_URL_RLS SEED_TARGET_CONFIRM
for variable in "${!PG@}"; do unset "$variable"; done
export A1_PG17_ADMIN_URL="postgresql://a1_fixture_admin:${fixture_password}@${address}/postgres"
export A1_PG17_MARKER="$fixture_marker"
A1_PG17_CHECKOUT_SHA=$(git rev-parse --verify HEAD)
export A1_PG17_CHECKOUT_SHA
pnpm exec tsx --test --test-concurrency=1 test/pg17/a1-reset-disposable.test.ts test/pg17/a1-reset-receipt.test.ts
