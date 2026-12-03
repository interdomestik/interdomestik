#!/bin/bash

load_env_file() {
	local filePath="$1"
	if [[ ! -f "${filePath}" ]]; then
		return
	fi

	while IFS= read -r rawLine || [[ -n "${rawLine}" ]]; do
		local line
		line="$(printf '%s' "${rawLine}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
		[[ -z "${line}" || "${line}" == \#* ]] && continue

		if [[ "${line}" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
			local key="${BASH_REMATCH[1]}"
			local originalValue="${BASH_REMATCH[2]}"
			local value="${originalValue}"
			local isQuoted=0

			# Preserve explicit env overrides provided by caller/CI (including empty values).
			if [[ -n "${!key+x}" ]]; then
				continue
			fi

			# Trim a single trailing CR (for CRLF files).
			value="${value%$'\r'}"

			if [[ "${value}" =~ ^\"(.*)\"$ ]]; then
				value="${BASH_REMATCH[1]}"
				isQuoted=1
			elif [[ "${value}" =~ ^\'(.*)\'$ ]]; then
				value="${BASH_REMATCH[1]}"
				isQuoted=1
			fi

			if [[ "${isQuoted}" -eq 0 ]]; then
				value="$(printf '%s' "${value}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
				if [[ "${value}" == *[[:space:]]\#* ]]; then
					value="${value%%[[:space:]]\#*}"
					value="$(printf '%s' "${value}" | sed -e 's/[[:space:]]*$//')"
				fi
			fi

			export "${key}=${value}"
		fi
	done < "${filePath}"
}
