# One-time transfer of staging.interdomestik.com

The owner controls the transfer. Keep the door closed until all five checks below pass. The
previous K0HT target returned 503. It cannot serve as a recovery target. Agents may check
local evidence only. The procedure grants no provider access or release approval.

1. Freeze competing writers, including Git integrations, pending CD runs, alias automation
   and operator changes. Name one operator. Record the approved current main SHA, change
   window and abort conditions. Use a fresh dispatch after merging CD control changes.
2. Inventory every page of domains, aliases and deployments, both project and team IDs,
   the exact source mapping, destination immutable ID, hostname, SHA, TLS and backend
   revision. Keep credentials out of evidence. Verify the source is still the recorded
   K0HT deployment. Stop on drift or any affected name beyond `staging.interdomestik.com`.
3. Qualify K6JB protection for custom domains with scope `all` and no exceptions. Under
   the freeze, the owner must manually re-provision `VERCEL_AUTOMATION_BYPASS_SECRET`
   once in the GitHub `staging` environment with K6JB's automation bypass for promotion,
   health checks, P0 and rollback. Verify `STAGING_PREVIEW_BOOTSTRAP_BYPASS_SECRET` also
   belongs to K6JB for the Preview phase. Leave production unchanged. Never record
   either value. Prove anonymous access is challenged and protected access returns
   the expected staging SHA. Keep the staging database and restricted runtime role isolated.
4. For a populated K6JB with the original mapping, dispatch CD on main with target
   `staging`, `staging_preview_mode=candidate-only` and the exact `staging_preview_sha`.
   Check the immutable deployment ID, both attested digests, health, protected browser
   evidence and unchanged source. Obtain owner approval for that exact candidate.
   The smoke check leaves ordinary P0 unproven. Bootstrap is only for zero Previews.
5. Rehearse recovery under the freeze. Obtain explicit owner approval for a separate
   healthy, protected K6JB recovery deployment with verified identity, compatible backend
   and exact SHA. Rehearse restoring that ID and checking provider mapping, TLS, protection,
   attestation, health and P0. Never use a K0HT write as recovery.

Only then may the owner use [Move Domain](https://vercel.com/docs/domains/working-with-domains/transfer-your-domain)
manually, after checking the complete affected-domain list again. Stop if the operation
includes an apex, tenant host, DNS zone or any other domain. Verify the single verified
domain and alias now point to the approved K6JB Preview. Recheck TLS, anonymous denial,
protected health, runtime attestation and canonical P0 before reopening. If verification
fails, use the rehearsed K6JB recovery under the freeze. Reversing domain ownership
requires separate approval.

## Subsequent staging CD

Freeze competing writers for each assignment and any rollback. The provider ownership
check and alias write are separate requests. Dispatch `staging` on current main with
`staging_preview_mode=canonical` and its full approved `staging_preview_sha`. Use a new
run, never a rerun. Unqualified CD remains refused for K6JB. Ordinary staging Preview
builds targeting K0HT stop with `staging-preview-legacy-write-refused`.

The protected Preview must pass before movement. Inspect the alias
preimage, runtime attestation in enforce mode, canonical P0 without fallback and any
rollback receipt. A non-cancellation failure after movement triggers recovery only if
the provider still confirms the recorded candidate and the exact previous K6JB deployment
remains healthy. A refusal before assignment can leave no receipt and turn the rollback
job red. A missing receipt cannot establish whether the alias moved. On cancellation,
missing receipts, `assigning`, drift or an unconfirmed restore, keep writes frozen.
Compare live ownership and both immutable IDs with the run evidence.
Never retry a write blindly. Keep the freeze until the owner reconciles the mapping and
verifies the recovered service.
