#!/usr/bin/env bash
set -euo pipefail

node scripts/ci/wait-for-vercel-health.mjs "${BASE_URL}/api/health"
node scripts/ci/fetch-vercel-health.mjs "${BASE_URL}/api/health" "${EXPECTED_COMMIT_SHA}"
node scripts/ci/wait-for-vercel-health.mjs "${GATE_BASE_URL}/api/health" "${EXPECTED_COMMIT_SHA}"
