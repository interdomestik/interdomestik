#!/usr/bin/env bash

# Sourced by the workflow to inherit the step's shell options.
case "$1" in
  pg)
    if [[ "$MIGRATION_OUTCOME" != success ]]; then
      echo '::error::PG tests require a successful journal build'
      exit 1
    fi
    node scripts/ci/db-lanes/run.mjs pg
    ;;
  unit)
    inventory=failure
    unit=skipped
    if node scripts/ci/db-lanes/inventory.mjs; then
      inventory=success
      unit=failure
      if node scripts/ci/db-lanes/run.mjs unit; then unit=success; fi
    fi
    echo "inventory=$inventory" >> "$GITHUB_OUTPUT"
    echo "unit=$unit" >> "$GITHUB_OUTPUT"
    [[ "$inventory" == success && "$unit" == success ]]
    ;;
  summary)
    failed=0
    for lane in CONTRACT INVENTORY UNIT MIGRATION PG; do
      key="${lane}_OUTCOME"
      outcome="${!key}"
      printf '%s: %s\n' "$lane" "${outcome:-missing}" | tee -a "$GITHUB_STEP_SUMMARY"
      if [[ "$outcome" != success ]]; then failed=1; fi
    done
    exit "$failed"
    ;;
  *)
    echo 'Expected an advisory database step: pg, unit, or summary' >&2
    exit 1
    ;;
esac
