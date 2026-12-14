#!/usr/bin/env bash
# A1 PR1 disposable PG17.12 lane (A1-DG). Absent before the A1 files land; partial delivery fails.
set -euo pipefail
a1_state=$(node scripts/ci/db-lanes/pg17-staging-lane.mjs)
case "$a1_state" in
  absent) echo 'A1 reset lane: A1 not present' ;;
  ready) pnpm --filter @interdomestik/database run test:a1-reset:pg17 ;;
  *) echo "A1 reset lane: unexpected state ${a1_state}" >&2; exit 1 ;;
esac
