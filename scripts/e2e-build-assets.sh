#!/usr/bin/env bash
# Sourced by the gatekeeper (before building) and the Playwright server (before serving).
# Both use the same standalone output. Only the gatekeeper may remove stale output.

ensure_disk_space() {
  # Next.js standalone output tracing can produce multiple GB of files.
  # Avoid ENOSPC by cleaning stale build artifacts before we start.
  echo "🧹 [Gatekeeper] Cleaning stale build artifacts..."
  if [[ "${VERIFY_PARALLEL:-}" == "1" ]]; then
    rm -rf apps/web/.next .turbo
  else
    rm -rf apps/web/.next .turbo || true
  fi

  local AVAILABLE_KB
  AVAILABLE_KB="$(df -Pk . | awk 'NR==2 { print $4 }')"
  if [ -z "${AVAILABLE_KB}" ]; then
    return 0
  fi

  # If we're still very low on disk, optionally prune the pnpm store.
  # This is safe but can be slow, so we only do it under pressure.
  if [[ "$DISPOSABLE_PROOF" != "1" && "${VERIFY_PARALLEL:-}" != "1" && "${AVAILABLE_KB}" -lt $((6 * 1024 * 1024)) ]]; then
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

link_static_dir() {
	local targetDir="$1"
	mkdir -p "$(dirname "${targetDir}")"
	if [[ "${PW_PARALLEL_BUILD:-}" == "1" ]]; then
		# Concurrent servers may install the same link. Never unlink a live asset path.
		if [[ ! -L "$targetDir" ]]; then
			ln -sn "${BUILD_STATIC_DIR}" "${targetDir}" 2>/dev/null || [[ -L "$targetDir" ]]
		fi
		[[ "$(readlink "$targetDir")" == "$BUILD_STATIC_DIR" ]]
	else
		ln -sfn "${BUILD_STATIC_DIR}" "${targetDir}"
	fi
}

link_standalone_static_assets() {
	if [[ ! -d "${BUILD_STATIC_DIR}" ]]; then
		return 0
	fi

	link_static_dir "${STANDALONE_STATIC_DIR}"
	link_static_dir "${LEGACY_STANDALONE_APP_STATIC_DIR}"

	local standaloneAppRoot
	standaloneAppRoot="$(resolve_standalone_app_root || true)"
	if [[ -n "${standaloneAppRoot}" ]]; then
		link_static_dir "${standaloneAppRoot}/.next/static"
	fi
}
