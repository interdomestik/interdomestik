#!/bin/bash

load_env_file() {
	local file_path="$1"
	if [[ ! -f "${file_path}" ]]; then
		return
	fi

	while IFS= read -r raw_line || [[ -n "${raw_line}" ]]; do
		local line
		line="$(printf '%s' "${raw_line}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
		[[ -z "${line}" || "${line}" == \#* ]] && continue

		if [[ "${line}" =~ ^([A-Za-z_][A-Za-z0-9_]*)=(.*)$ ]]; then
			local key="${BASH_REMATCH[1]}"
			local original_value="${BASH_REMATCH[2]}"
			local value="${original_value}"
			local is_quoted=0

			# Preserve explicit env overrides provided by caller/CI (including empty values).
			if [[ -n "${!key+x}" ]]; then
				continue
			fi

			# Trim a single trailing CR (for CRLF files).
			value="${value%$'\r'}"

			if [[ "${value}" =~ ^\"(.*)\"$ ]]; then
				value="${BASH_REMATCH[1]}"
				is_quoted=1
			elif [[ "${value}" =~ ^\'(.*)\'$ ]]; then
				value="${BASH_REMATCH[1]}"
				is_quoted=1
			fi

			if [[ "${is_quoted}" -eq 0 ]]; then
				value="$(printf '%s' "${value}" | sed -e 's/^[[:space:]]*//' -e 's/[[:space:]]*$//')"
				if [[ "${value}" == *[[:space:]]\#* ]]; then
					value="${value%%[[:space:]]\#*}"
					value="$(printf '%s' "${value}" | sed -e 's/[[:space:]]*$//')"
				fi
			fi

			export "${key}=${value}"
		fi
	done < "${file_path}"
}
