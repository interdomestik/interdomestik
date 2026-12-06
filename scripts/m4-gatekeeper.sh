#!/bin/bash
set -euo pipefail

SCRIPT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd -P)"

bash "${SCRIPT_DIR}/node-guard.sh"

# ==============================================================================
# M4 Gatekeeper: Deterministic Reset & Seed Contract
# ==============================================================================
# 1. Stops stale app processes
# 2. Waits for Postgres readiness (strict contract)
# 3. Resets DB via migration (not full nukes) for speed & stability
# 4. Seeds deterministic verification data
# 5. Ensures no dirty state leaks between runs
# ==============================================================================

echo "🚧 [Gatekeeper] Starting Deterministic Reset..."

# 0. Load env (Gatekeeper must be runnable in a fresh shell/CI)
ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "${ROOT_DIR}"

source "${SCRIPT_DIR}/e2e-port-guard.sh"
configure_e2e_port

# Proof children require their leased database and cannot recover shared services.
DISPOSABLE_PROOF="${INTERDOMESTIK_CODE_LOGIN_DISPOSABLE_ONLY:-0}"
if [[ "$DISPOSABLE_PROOF" == "1" && -z "${E2E_DATABASE_URL:-}" ]]; then
  echo "[Gatekeeper] Disposable proof requires an explicit database." >&2
  exit 1
fi

# Preserve explicit shell-provided values before sourcing local env files.
INHERITED_DATABASE_URL="${DATABASE_URL:-}"
INHERITED_NEXT_PUBLIC_BILLING_TEST_MODE="${NEXT_PUBLIC_BILLING_TEST_MODE:-}"

if [[ "$DISPOSABLE_PROOF" != "1" && -f ".env.local" ]]; then
  set -a
  # shellcheck disable=SC1091
  source ".env.local"
  set +a
fi

if [ -n "${INHERITED_NEXT_PUBLIC_BILLING_TEST_MODE:-}" ]; then
  export NEXT_PUBLIC_BILLING_TEST_MODE="${INHERITED_NEXT_PUBLIC_BILLING_TEST_MODE}"
fi

# Deterministic DB resolution for gate runs:
# 1) E2E_DATABASE_URL override
# 2) Explicit caller-provided DATABASE_URL
# 3) Local Supabase fallback
#
# NOTE: Keep this precedence aligned with scripts/e2e-webserver.sh.
# If gatekeeper and Playwright web server resolve different DB URLs,
# gate runs can hang waiting on /api/health while checking a different DB.
if [ -n "${E2E_DATABASE_URL:-}" ]; then
  export DATABASE_URL="${E2E_DATABASE_URL}"
elif [ -n "${INHERITED_DATABASE_URL:-}" ]; then
  export DATABASE_URL="${INHERITED_DATABASE_URL}"
else
  # Ignore .env/.env.local DATABASE_URL for deterministic local parity when no
  # explicit override is provided by caller shell or E2E_DATABASE_URL.
  if [ -n "${DATABASE_URL:-}" ]; then
    echo "ℹ️  [Gatekeeper] Ignoring env-file DATABASE_URL for Playwright gate parity"
  fi
  export DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:54322/postgres"
  echo "⚠️  [Gatekeeper] Using local default DATABASE_URL=$(printf '%s' "${DATABASE_URL}" | node "${SCRIPT_DIR}/redact-database-url.mjs")"
fi

# Plan070 U2-a: the web server will log in as the restricted runtime role, which is only
# provisioned on loopback test databases. Refuse any other target before migrate and reseed.
E2E_DATABASE_URL="${DATABASE_URL}" node scripts/e2e-runtime-role-cli.mjs --check-target

if [ -n "${E2E_DATABASE_URL_RLS:-}" ]; then
  export DATABASE_URL_RLS="${E2E_DATABASE_URL_RLS}"
else
  # Keep RLS/admin reads on the same deterministic DB unless explicitly overridden.
  export DATABASE_URL_RLS="${DATABASE_URL}"
fi

if [ -z "${BETTER_AUTH_SECRET:-}" ]; then
  # Any 32+ char secret works for local E2E; keep it deterministic within this run.
  export BETTER_AUTH_SECRET="$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64'))")"
  echo "⚠️  [Gatekeeper] BETTER_AUTH_SECRET not set; generated an ephemeral secret for this run"
fi

ensure_disk_space() {
  # Next.js standalone output tracing can produce multiple GB of files.
  # Avoid ENOSPC by cleaning stale build artifacts before we start.
  echo "🧹 [Gatekeeper] Cleaning stale build artifacts..."
  rm -rf apps/web/.next .turbo || true

  local AVAILABLE_KB
  AVAILABLE_KB="$(df -Pk . | awk 'NR==2 { print $4 }')"
  if [ -z "${AVAILABLE_KB}" ]; then
    return 0
  fi

  # If we're still very low on disk, optionally prune the pnpm store.
  # This is safe but can be slow, so we only do it under pressure.
  if [[ "$DISPOSABLE_PROOF" != "1" && "${AVAILABLE_KB}" -lt $((6 * 1024 * 1024)) ]]; then
    echo "⚠️  [Gatekeeper] Low disk space detected (<6GiB). Pruning pnpm store..."
    pnpm store prune || true
  fi

  # Re-check after cleanup
  AVAILABLE_KB="$(df -Pk . | awk 'NR==2 { print $4 }')"
  if [ "${AVAILABLE_KB}" -lt $((4 * 1024 * 1024)) ]; then
    echo "❌ [Gatekeeper] Not enough free disk space to build reliably (<4GiB)."
    echo "   Tip: free space or run 'pnpm store prune' and re-run."
    exit 1
  fi
}

cleanup_stale_playwright_processes() {
  echo "🧽 [Gatekeeper] Cleaning stale Playwright helper processes..."

  # Stale Playwright test-server instances can survive interrupted runs and
  # block subsequent gate execution before tests even start.
  #
  # Keep patterns narrowly scoped to test-server processes. Broad patterns such
  # as "playwright test e2e/gate" can match the currently running CI command
  # line and terminate the active gate itself.
  local patterns=(
    '@playwright/test/cli.js test-server -c apps/web/playwright.config.ts'
    'playwright test-server -c apps/web/playwright.config.ts'
  )

  for pattern in "${patterns[@]}"; do
    local stale_pids
    stale_pids="$(pgrep -f "${pattern}" 2>/dev/null || true)"
    if [[ -n "${stale_pids}" ]]; then
      echo "   terminating stale processes for pattern: ${pattern}"
      kill ${stale_pids} 2>/dev/null || true
    fi
  done
}

cleanup_stale_supabase_containers() {
  local stale_supabase_containers
  stale_supabase_containers="$(
    docker ps -a --format '{{.Names}}' | grep '^supabase_.*_interdomestik$' || true
  )"

  if [[ -z "${stale_supabase_containers}" ]]; then
    return 0
  fi

  echo "🧹 [Gatekeeper] Removing stale Supabase containers that may still hold host ports..."
  echo "${stale_supabase_containers}" | xargs docker rm -f >/dev/null 2>&1 || true
}

# 0. Kill stale processes
if [[ "${INTERDOMESTIK_TASK_OWNS_PORT:-0}" == "1" ]]; then
  cleanup_stale_playwright_processes
fi

clear_task_e2e_port "[Gatekeeper]"

ensure_disk_space

ensure_supabase_running() {
  # We use local Supabase (db on 54322). If it's not running, start it.
  # First, if DB is already reachable via DATABASE_URL, do not try to start anything.
  if node - <<'NODE'
const postgres = require('postgres');
const url = process.env.DATABASE_URL;
if (!url) process.exit(1);
const sql = postgres(url, { max: 1, idle_timeout: 2, connect_timeout: 2 });
sql`select 1`.then(() => sql.end({ timeout: 1 }).then(() => process.exit(0))).catch(() => process.exit(1));
NODE
  then
    return 0
  fi

  if ! command -v docker >/dev/null 2>&1; then
    echo "❌ [Gatekeeper] Docker is required for local Supabase, but 'docker' is not installed."
    echo "   Tip: install Docker Desktop (or Colima) and re-run."
    exit 1
  fi

  if ! docker info >/dev/null 2>&1; then
    echo "❌ [Gatekeeper] Docker daemon is not running (required for local Supabase)."
    echo "   Tip: start Docker Desktop (or your Docker daemon) and re-run 'pnpm e2e:gate'."
    exit 1
  fi

  if pnpm --filter @interdomestik/database exec supabase status >/dev/null 2>&1; then
    return 0
  fi

  echo "⚠️  [Gatekeeper] Supabase not running. Starting local Supabase..."
  # If a previous Supabase project is holding ports, stop it and retry.
  if ! pnpm --filter @interdomestik/database exec supabase start; then
    echo "⚠️  [Gatekeeper] Supabase start failed (likely port already allocated)."
    echo "   Attempting to stop Supabase project 'interdomestik' and retry..."
    pnpm --filter @interdomestik/database exec supabase stop --project-id interdomestik >/dev/null 2>&1 || true
    pnpm --filter @interdomestik/database exec supabase stop >/dev/null 2>&1 || true
    cleanup_stale_supabase_containers
    pnpm --filter @interdomestik/database exec supabase start
  fi
}

wait_for_postgres() {
  echo "🔍 [Gatekeeper] Waiting for Postgres readiness..."
  local MAX_ATTEMPTS=60
  local ATTEMPT=0

  ensure_supabase_running

  until node - <<'NODE'
const postgres = require('postgres');
const url = process.env.DATABASE_URL;
if (!url) process.exit(1);
const sql = postgres(url, { max: 1, idle_timeout: 2, connect_timeout: 2 });
sql`select 1`.then(() => sql.end({ timeout: 1 }).then(() => process.exit(0))).catch(() => process.exit(1));
NODE
  do
    ATTEMPT=$((ATTEMPT+1))
    if [ $ATTEMPT -ge $MAX_ATTEMPTS ]; then
      echo "❌ [Gatekeeper] Postgres unavailable after ${MAX_ATTEMPTS} attempts."
      echo "   DATABASE_URL=$(printf '%s' "${DATABASE_URL}" | node "${SCRIPT_DIR}/redact-database-url.mjs")"
      echo "   Tip: run 'pnpm --filter @interdomestik/database exec supabase start'"
      exit 1
    fi
    echo "   ... waiting for db (${ATTEMPT}/${MAX_ATTEMPTS})"
    sleep 1
  done

  echo "✅ [Gatekeeper] Postgres is READY."
}

# Run readiness check (assuming local Supabase or Docker wrapper)
# We try lightweight check first
echo "🔍 [Gatekeeper] Checking DB connectivity..."
if [[ "$DISPOSABLE_PROOF" == "1" ]]; then
  # Revalidate the owned healthy services and their target bindings before migration.
  node scripts/ci/code-login-proof-lease.mjs --verify
else
  wait_for_postgres
fi

# 2. Deterministic Reset Strategy: "Migrate Down/Up" or "Seed Reset"
# We adhere to the finding: "Supabase reset" is flaky. 
# We prefer: "Truncate + Seed" (handled by seed:e2e --reset) OR "pnpm db:migrate" on top.

echo "🏗️  [Gatekeeper] Applying Schema (Idempotent Migrate)..."
# This ensures table structure is correct without nuking the container
pnpm db:migrate

echo "🌱 [Gatekeeper] Seeding Deterministic State (Reset Mode)..."
# The --reset flag in our seed script handles TRUNCATE CASCADE
# limiting the blast radius compared to a full DB drop.
if [[ "$DISPOSABLE_PROOF" == "1" ]]; then
  # The legacy seed uses db (the RLS alias). Give only this lease-checked seed process
  # the setup login, then establish the restricted runtime login before building or serving.
  DATABASE_URL_RLS="$DATABASE_URL" REQUIRE_RLS_INTEGRATION=0 pnpm seed:e2e -- --reset
  proof_runtime_url="$(E2E_DATABASE_URL="$DATABASE_URL" node scripts/e2e-runtime-role-cli.mjs --print-url)"
  if [[ "$proof_runtime_url" != "$DATABASE_URL_RLS" ]]; then
    echo "[Gatekeeper] Disposable proof runtime role did not match the lease." >&2
    exit 1
  fi
else
  pnpm seed:e2e -- --reset
fi

echo "🏗️  [Gatekeeper] Building production-like standalone web artifact..."
pnpm --filter @interdomestik/web build

echo ""
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"
echo "✅ [Gatekeeper] State Contract Met."
echo "   - Connection: OK"
echo "   - Schema: Synced"
echo "   - Data: Deterministic (Version: E2E-Golden)"
echo "━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━━"

# 0. Kill stale processes to ensure fresh env/config
clear_task_e2e_port "[Gatekeeper pre-Playwright]"
