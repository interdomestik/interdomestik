# Staging staff–member–admin acceptance scenario

Scope: S7-LIVE-STAFF-MEMBER-ACCEPTANCE. Prepared 2026-10-01; this document is a test procedure, not a passing receipt. Record execution in the existing slice receipt.

## Setup and authority

- An agent runs only the observation parts of this procedure: login/logout, identity checks, reads, searches and timings. No agent writes to staging (`AGENTS.md`, R-24). The owner runs every write step, including the admin assignment in step 5 and the update and note in step 6; the agent records each as owner-run or blocked.
- Read current-program.md, current-tracker.md, the linked architecture program/tracker and relevant accepted ADRs. Resolve actual shipped M0–M5 state from current source and gates; never treat a planned milestone as implemented.
- Use https://staging.interdomestik.com only. Owner-authorized synthetic accounts: member.ks.a2@interdomestik.com, staff.ks@interdomestik.com and admin.ks@interdomestik.com. Confirm each account's displayed identity and role after normal UI login.
- Local credentials: /Users/arbenlila/.codex/private/interdomestik-staging-accounts.json. Owner fills sharedPassword once. Read as JSON data, never source as shell code. Do not echo password, capture it in screenshots, copy it into Git, receipts, prompts for external reviewers, or browser storage exports.
- Use the Browser skill and the explicitly selected in-app browser. Tabs can share a session: log out and verify the next identity; separate tabs alone do not isolate accounts. Do not inject sessions or bypass login. Stop dependent steps if login/logout fails, retaining the observed failure.
- Record deployed SHA, browser surface, date, fixture IDs, actor and result for each step. Automated execution is distinct from Arben's human acceptance.

## Execution

| Step | Actor                 | Action                                                                                                                                                                                           | Required result                                                                                                                                             |
| ---- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1    | Member                | Log in; inspect dashboard, unfiltered case list and two owned case details; reload each.                                                                                                         | Same accessible case IDs across views; details load without 404; status projections agree.                                                                  |
| 2    | Member                | Search an owned case by a supported label/identifier; clear query, filter status, back/forward.                                                                                                  | No lost characters or stale results; empty state only for a genuinely empty result.                                                                         |
| 3    | Member → Staff        | Click logout; revisit protected member page; log in as staff.                                                                                                                                    | Old identity is no longer accessible after refresh; staff identity and correct portal appear.                                                               |
| 4    | Staff                 | Locate the member and the same case; confirm tenant and assignment.                                                                                                                              | Search finds the expected synthetic fixture under supported search semantics; assignment permits the operation.                                             |
| 5    | Admin, only if needed | Log out/in as admin; inspect synthetic member and case assignment using supported UI. If necessary, assign the selected synthetic case to the test staff through the normal supported operation. | Admin remains a governance actor. No role elevation or direct database changes to make tests pass. If assignment operation is unavailable, record blocked.  |
| 6    | Staff                 | On the confirmed fixture, submit one allowed public update with a unique TEST-S7 timestamp marker. Add a separately marked internal note only where supported.                                   | One acknowledged save, no duplicate mutation; supported status transition only. Internal content is explicitly private.                                     |
| 7    | Member                | Log out/in as member; open the same case and refresh.                                                                                                                                            | Public update appears once with correct state; internal marker and staff-only controls are absent.                                                          |
| 8    | Member                | Visit the previously observed staff/admin URLs.                                                                                                                                                  | Access denied or safely redirected; no privileged content. Cross-tenant checks require an approved other-tenant synthetic fixture; otherwise mark untested. |
| 9    | Staff → Member        | Recheck persisted state after logout/login.                                                                                                                                                      | Same durable result and ownership scope; no stale previous-role state.                                                                                      |

Known prerequisite failure: on 2026-10-01 member dashboard showed five cases; case list showed zero; golden_ks_a_claim_02 and golden_ks_a_claim_10 returned 404, including reload. Resolve and rerun step 1 before any dependent case writes. Do not report the journey as passed while this persists.

Use existing synthetic fixtures first. Do not create billing transactions, send external notifications, upload personal documents, perform irreversible legal decisions, or delete audit history for cleanup. If a selected operation has such side effects, choose an authorized harmless alternative or record that step blocked.

## Search timing

Measure member-case search and staff/admin member/case search separately on supported fields. Record one first attempt and five repeated attempts with identical query and data; mark cache state unknown unless demonstrated. Start at final keystroke/submit and stop when the correct settled result is visible. Record time to loading feedback separately. Capture numeric samples, median and range, result correctness, browser and SHA. Do not call five samples a reliable p95. Browser automation wall-clock overhead is included; separate network/server timings only when actually observed. Use an existing approved latency budget if present; otherwise report baseline, not an invented pass threshold. Compare before/after only with the same procedure and fixture.

## M0–M5 conformance before every implementation

Record applicable ADR/invariant, existing code boundary, and focused regression proof in the existing receipt. Check transition sole-writer and guards (M0); event/read-model foundations (M1); case/recovery separation and staff operational ownership (M2); server-resolved access tenant, RLS and cache isolation, distinct from host/legal/booking identity (M3); derived product views and mandatory applicable AI/billing contracts (M4); and only the actually authorized live-cutover compatibility state (M5). Preserve Better Auth as sole identity/session owner and the enforced provider-agnostic shared-auth contract under PD-R5-IAM v1.1, with declared adapters and reviewed transitional exceptions; current enforcement remains partial. Preserve canonical routes and page-ready contracts. A staging defect does not authorize architecture refactoring, proxy edits, a live cutover or bypassing RLS.

## Completion

Record pass/fail/blocked/untested per step with evidence and fixture mutations in the existing receipt. Retain synthetic TEST markers as evidence; list any cleanup still needed. Reconcile canonical program/tracker through the existing authorized amendment after delivery evidence. Never equate green CI, prepared scenario, or agent browser execution with human sign-off.

## Owner visual direction — 2026-10-01

Arben supplied PHOTO-2026-09-28-14-35-36.jpg and PHOTO-2026-09-28-19-00-27.jpg as the future design direction and explicitly said the present design will change completely. Treat current screens as behavior under test, not a visual baseline to preserve.

Owner clarification (2026-10-01): the images are directional inspiration only. Their colors, palette, styling, layout, navigation and copy are NOT approved design decisions and must not be adopted automatically. Before designing or changing UI/UX, follow the installed Interdomestik skill: research current design practices and current end-to-end journeys for members, agents, staff and admins using relevant primary sources and comparable products. Record checked sources/date, adopt-or-reject reasoning, and testable usability benefits in the existing task artifact. Evaluate accessible, responsive alternatives against actual user needs and current M0–M5 architecture; do not copy a mockup or adopt a trend merely because it is fashionable. Reuse still-applicable research only when its scope and freshness are justified. Keep role-specific needs and cross-role handoffs explicit.

Keep acceptance based on outcomes, stable accessibility semantics and contractual page-ready markers. Avoid tests coupled to present card positions, CSS classes or exact decoration. Update UI locators with each design change while preserving privacy, role separation, tenant isolation, draft-versus-submitted truth, and consistent case state across views.

Visual references do not prove shipped capabilities or authorize promises: offline, biometric login, notifications, automatic estimates, flight availability and free/paid service claims must match approved scope and implemented behavior. This direction does not start a redesign or change M0–M5 architecture by itself.

## One-time transfer of staging.interdomestik.com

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

### Subsequent staging CD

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
