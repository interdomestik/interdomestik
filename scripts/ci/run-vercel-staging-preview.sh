#!/usr/bin/env bash
set -euo pipefail

preview_guard='scripts/ci/vercel-staging-preview-bootstrap.mjs'

verify_dispatch() {
  if [[ "${CD_CALLER_WORKFLOW_REF}" != 'interdomestik/interdomestik/.github/workflows/cd.yml@refs/heads/main' ||
    "${ENABLE_VERCEL_DEPLOYMENTS}" != '1' ||
    "${COMMIT_SHA}" != "${GITHUB_SHA}" ||
    ! "${ATTESTED_IMAGE_DIGEST}" =~ ^sha256:[a-f0-9]{64}$ ]]; then
    echo 'staging-preview-artifact-dispatch-refused' >&2
    exit 1
  fi
  case "$(node "${preview_guard}" mode)" in
    'bootstrap=true'|$'repeat=candidate-only\nbootstrap=false'|$'repeat=canonical\nbootstrap=false') ;;
    *) echo 'staging-preview-artifact-dispatch-refused' >&2; exit 1 ;;
  esac
}

prepare_preview() {
  verify_dispatch
  export -n VERCEL_AUTOMATION_BYPASS_SECRET
  VERCEL_AUTOMATION_BYPASS_SECRET="${VERCEL_AUTOMATION_BYPASS_SECRET}" \
    node "${preview_guard}" preflight-pull >> "${GITHUB_OUTPUT}"
  npm exec --yes --ignore-scripts --package=vercel@68.6.0 -- vercel pull --yes --environment=preview
  if [[ "${CD_TARGET}" == staging-preview-bootstrap ]]; then
    export INTERDOMESTIK_STAGING_PREVIEW_BOOTSTRAP=true
  else
    export INTERDOMESTIK_STAGING_PREVIEW_REPEAT=true
  fi
  INTERDOMESTIK_DEPLOY_ENV=staging \
    node scripts/ci/run-with-vercel-env-file.mjs preview

  local metadata_dir='.vercel/output/static/.well-known'
  local digest
  mkdir -p "${metadata_dir}"
  digest="$(node scripts/ci/hash-vercel-output.mjs)"
  cat > "${metadata_dir}/interdomestik-release-attestation.json" <<JSON
{"environment":"staging","commitSha":"${COMMIT_SHA}","sourceImageDigest":"${ATTESTED_IMAGE_DIGEST}","vercelOutputDigest":"${digest}"}
JSON
  printf 'vercel_output_digest=%s\n' "${digest}" >> "${GITHUB_OUTPUT}"
}

deploy_preview() {
  verify_dispatch
  if [[ "$(node scripts/ci/hash-vercel-output.mjs)" != "${VERCEL_OUTPUT_DIGEST}" ]]; then
    echo 'staging-preview-artifact-digest-mismatch' >&2
    exit 1
  fi
  export -n VERCEL_AUTOMATION_BYPASS_SECRET
  VERCEL_AUTOMATION_BYPASS_SECRET="${VERCEL_AUTOMATION_BYPASS_SECRET}" \
    node "${preview_guard}" preflight-deploy

  local base_url hostname metadata
  base_url="$(node scripts/ci/run-vercel-deploy-with-timeout.mjs --timeout-seconds "${VERCEL_DEPLOY_TIMEOUT_SECONDS:-900}" -- deploy --yes --prebuilt --archive=tgz --env "COMMIT_SHA=${COMMIT_SHA}" --target=preview)"
  if [[ "${base_url}" != https://* ]]; then base_url="https://${base_url}"; fi
  hostname="${base_url#https://}"
  VERCEL_AUTOMATION_BYPASS_SECRET="${VERCEL_AUTOMATION_BYPASS_SECRET}" \
    node "${preview_guard}" identify "${hostname}" >> "${GITHUB_OUTPUT}"
  metadata="$(ATTESTATION_FETCH_MAX_REDIRECTS=0 METADATA_URL="${base_url}/.well-known/interdomestik-release-attestation.json" VERCEL_AUTOMATION_BYPASS_SECRET="${VERCEL_AUTOMATION_BYPASS_SECRET}" node scripts/ci/fetch-vercel-attestation.mjs)"
  METADATA="${metadata}" node scripts/ci/verify-vercel-attestation.mjs
  printf 'hostname=%s\n' "${hostname}" >> "${GITHUB_OUTPUT}"
}

record_evidence() {
  verify_dispatch
  local evidence_dir="${RUNNER_TEMP}/staging-preview-bootstrap"
  mkdir -p "${evidence_dir}"
  node "${preview_guard}" report "${PREVIEW_HOST}" > "${evidence_dir}/health.json"
  node scripts/ci/vercel-staging-preview-browser.mjs "${PREVIEW_HOST}" > "${evidence_dir}/e2e.json"
}

case "${1:-}" in
  prepare) prepare_preview ;;
  deploy) deploy_preview ;;
  evidence) record_evidence ;;
  promote)
    verify_dispatch
    [[ "${CD_STAGING_PREVIEW_MODE}" == canonical ]]
    node scripts/ci/configure-vercel-gate-url.mjs promote >> "${GITHUB_OUTPUT}"
    ;;
  cleanup) rm -rf .vercel ;;
  *) echo 'staging-preview-unknown-phase' >&2; exit 1 ;;
esac
