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

The verified evidence supplies the W7a-2a environment, door, commit SHA, build ID, image digest,
build digest, configuration digest and provenance digest. Provider-resolved deployment identity
and the remaining independent expectations are required before authenticating a signed record.

## Tests

The standard contract shards run the artifact, build, configuration, handoff, provenance and
CD release preparation contracts under `scripts/ci/`.
