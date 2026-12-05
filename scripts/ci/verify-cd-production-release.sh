#!/usr/bin/env bash
set -euo pipefail

mkdir -p "${EVIDENCE_DIR}/logs" "${EVIDENCE_DIR}/notes" "${EVIDENCE_DIR}/release-gates"
node scripts/ci/wait-for-vercel-health.mjs "${BASE_URL}/api/health"
node scripts/ci/fetch-vercel-health.mjs "${BASE_URL}/api/health" "${EXPECTED_COMMIT_SHA}"
pnpm -s release:gate:raw --envName production --suite all --baseUrl "${BASE_URL}" \
  --outDir "${EVIDENCE_DIR}/release-gates" 2>&1 | tee "${EVIDENCE_DIR}/logs/release-gate-production.log"
