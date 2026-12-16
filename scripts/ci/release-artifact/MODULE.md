# Release artifact (W7a-3a)

This module owns release preparation, including dispatch and configuration, build identity,
Vercel output inventory, provider verification and the artifact handoff. It may import offline
helpers from [release identity](../release-identity/MODULE.md). Dependencies flow from artifact
preparation to release identity.

## Immutable preparation

The CD scope admits a single fresh, main-branch preparation dispatch for the exact approved
commit. Both jobs bind the scope receipt and protected approval to that attempt. The producer
builds Vercel output and an OCI candidate in disposable source trees with one compiled identity.
The configuration v1 commitment covers both effective projections, including fingerprints of
client keys and explicit absence of optional keys. Build evidence carries no raw keys,
credentials or pulled environment. Preparation gives neither builder Sentry upload credentials.

The v2 manifest projects the build identity and image digest. Its output digest names the
canonical inventory of the complete deployable tree and producer identity. The consumer checks
the immutable artifact ID and transport digest, restores a private verified tree, then checks the
retained image provenance, SPDX bundle and file-subject inventory bundle against the exact
signing workflow and attempt. It recomputes the configuration, inventory and provenance digests.
Every refusal keeps the release on HOLD. Successful independent verification ends at
`ARTIFACT_VERIFIED`.

Preparation uses Vercel standalone output so the health entry point and its chunks are
materialized. Inspection calls the compiled health identity export in a restricted context
and checks its returned stamp against the approved build identity and measured inputs.
The deterministic handoff tar uses bounded local PAX records for long paths
and link targets. The consumer validates the whole archive before restoring any entry.

The CLI confines release inputs and outputs to the runner temporary directory (the system
temporary directory for local runs). Within each build, output, evidence or restore tree,
`paths.mjs` checks lexical and physical containment. Inventory preserves link metadata for
the tree validator. Writes require a real parent and never follow a link at the destination.

The verified evidence supplies the W7a-2a environment, door, commit SHA, build ID, image digest,
build digest, configuration digest and provenance digest. Provider-resolved deployment identity
and the remaining independent expectations are required before authenticating a signed record.

## Limit of compiled identity inspection (A14)

The packaged-output inspector (`scripts/ci/release-artifact/inspect-build.mjs`) proves that the
packaged health code carries exactly the approved stamp and that the stamp reader enforces origin
comparison. It does not prove what `GET /api/health` returns, because it executes the isolated
stamp-reader factory, not its callers.

Owner decision 2026-12-15: the response-path proof belongs to W7a-3b and must pass before any
promotion.

- B12a: boot the packaged standalone server and require `GET` and challenged `POST /api/health`
  to return SHA, build ID and origin equal to the stamp. A database failure returns 503 with the
  build object, so read the body.
- B12b: on the built artifact, a changed `commitSha` projection in `health.service` and a
  `parseStamp` wrapper substituting the SHA are refused, in both TypeScript and SWC-minified form.
- B12c: conflicting `COMMIT_SHA`, `GITHUB_SHA` and `VERCEL_GIT_COMMIT_SHA` values do not change
  the response.
- B12d: the hosted qualification covers the Vercel function.

W7a-3a promotes nothing. Its terminal state is `ARTIFACT_VERIFIED`.

## Tests

The standard contract shards run the artifact, build, configuration, handoff, provenance and
CD release preparation contracts under `scripts/ci/`.
