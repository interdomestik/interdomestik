# MODULE — `packages/domain-claims`

## WP-12 recipient proof (0132)

The `./claims/correspondence` API exports `recordOutboundCorrespondenceWithProof` for a new outbound entry with recipient proof. The existing outbound schema and writer still take ordinary correspondence. Proof-aware commands and the case reader require the assigned staff principal. The writer reserves the proof before the register insert and seals the manifest after the existing register links and audit. The SQL routines check live assignment and the applicable authority at the final write.

`recordCorrespondenceObservation` records delivery or acknowledgment. `correctCorrespondenceObservation` appends a reason and releases the corrected pointer. `readCorrespondenceRecipientProof` returns unknown, sent, delivered or acknowledged for one outbound entry, with the manifest and observation history available to assigned staff. The existing reply and branch summaries keep their established inputs. An exact replay returns the original ID after checking present access, also when later facts would refuse a new request. A reference with a control or invisible character, and text without a visible one, is `invalid`.

## Responsibility

Owns the claim case: its lifecycle state and the guarded transition between states, assignment to a staff owner, the staff and admin read scopes, the support handoff, and the claim pack. The event table is the case history.

## Public API

The staff page can pass a `queue` option to `getStaffClaimsList` for a filtered page,
counts across that same searchable queue, and the earliest overdue and upcoming deadlines.
The result's `capped` flag identifies a search window with more than 2,000 candidates. The read
takes the reader's assigned cases first, then unassigned cases, newest first in each set. The
retained cases are paged newest first. When `assignedCap` is non-null, it gives the assigned-case
scan limit. The late count then covers only retained cases and neither queue-wide deadline is
reported. A localized task-label search checks the derived task or the unassigned state within
those candidates.
The existing tenant, branch and assignment scope applies to every result. Request and register
attention is available only for the assigned staff member under the existing read admissions.
The branch manager uses the plain list and count.

`getStaffClaimDetail` includes the case title in the admitted case projection.
`readStaffCaseQueueAttention(session, authority, claimId)` provides the assigned queue’s
task and deadline for one case. The existing queue reader and scoped inputs enforce the staff
identity, tenant, branch and current assignment. Read failures propagate.

`listClaims` refuses an agent session, an agent authority, or the retired `agent_queue` scope before opening a transaction. Claims listing for other roles continues through the existing tenant and caller scope.

The claim message write command refuses an agent principal before reading the claim or opening a transaction.

The staff and admin actions call `changeClaimStatus` from `./claims/change-status` and `changeClaimAssignment` from `./staff-claims/assign`. Both commands take the actor from the tenant authority principal. A successful status change returns the canonical claim ID for cache refresh. `./claims/transition-guard` exposes the status graph and guard. Submission, creation and draft updates use `./claims/submit`, `./claims/create` and `./claims/draft`.

`./claims/service-level` calculates deadlines at 16:00 Europe/Skopje on the first working day strictly after the local request date, regardless of arrival time. `serviceLevelDeadline` and `answeredOnTime` accept an optional list of local holiday dates (`YYYY-MM-DD`). The default is empty pending an approved list. `./claims/service-level-report` reports claim submissions in `claims` (`claim_submitted`), member messages in `memberMessages` (`member_message`), and Help Now handoffs in `supportHandoffs`. Set the server environment variable `SERVICE_LEVEL_REPORTING_START` to an ISO date in UTC or an ISO instant with an offset. The report returns `reporting_start_unset` when that setting is missing or unparseable.

`./staff-claims/save-no-fee-evidence` exports `saveNoFeeEvidenceCore(authority, input)`, its strict input schema and `readNoFeeEvidenceForAssignedStaff` (also on the package root). The command records why a case closes as resolved without a success fee. The input is only the claim ID and a reason code from `NO_FEE_EVIDENCE_REASON_CODES` (`./staff-claims/types`); the actor, tenant and branch come from the session authority principal, and only `staff` is admitted. In one tenant transaction it locks the claim first (`FOR NO KEY UPDATE`, the order of the decision and status writers), rechecks on the locked row that the claim is in the actor's tenant and branch scope and assigned to the actor, locks the no-fee row, upserts it (one row per claim; a repeat replaces the reason) and inserts the `claim.no_fee_evidence_saved` audit row with the previous reason code. An audit failure rolls the evidence back. The read returns only the reason code and the date, and only to the claim's assigned staff member. The restricted-role proof is `packages/database/test/no-fee-evidence-rls.test.ts`.

`./staff-claims/scope` exposes `buildStaffClaimReadScope` for staff-recipient eligibility and `canStaffReadClaim` for applying it in a caller-owned transaction. The scope accepts staff identity and branch as values or as columns in a joined query. `buildStaffCaseChangeWhere` is the one scope of the staff case-changing commands — status change, recovery decision, escalation agreement, success-fee collection and no-fee evidence (order #112.5): the read scope narrowed to the claim's assignee (`claims.staff_id` = actor), so a branch colleague cannot change someone else's case. A status change also admits an unassigned case, which the same transaction assigns to the actor. Each command applies it to its locked claim read inside the write transaction, so a reassignment that commits first is refused (`not_found` or `Claim not found or access denied`, no write). The assignment itself follows the same rule (order #112.5b): `changeClaimAssignment` reads the claim under the same scope with `assignee_or_unassigned`, so a `staff` actor takes over an unassigned case or hands over or unassigns their own, and a colleague's assigned case reads as `not_found` (no write, no audit), including when a reassignment commits while the command waits on the lock; the office lead (`admin`, `tenant_admin`) keeps any case of the tenant. Administrator powers are unchanged: `admin`, `tenant_admin` and `super_admin` keep public status changes on any case of the tenant; branch managers keep no write. The restricted-role proof is `packages/database/test/staff-case-change-rls.test.ts`. `canStaffChangeCase(authority, claimId)` (`./staff-claims/case-change-access`, also on the package root) is the same scope as one read-only check, without lock or write: the recovery-decision and escalation-agreement web actions call it before the commercial idempotency helper, so anyone but the assignee is refused before a key is reserved or a stored outcome replayed; the helper is unchanged, and the command's locked re-check still refuses a reassignment that lands between the two (then the helper releases its reservation as before). Web proof: `apps/web/src/actions/staff-claims/case-write-replay.rls.test.ts`. Escalation agreement and success fee take actor, branch and tenant from the authority principal and refuse a mismatched session.

`recordCaseAuthority` (`./claims/case-authorities`) records a grant under the locked register transaction. If any row of the same kind on the case is unrevoked (active or merely expired) it answers `conflict`; only when every earlier row of that kind is explicitly revoked does it insert a NEW row (new correlation id), with the same in-transaction `claim_authority.granted` audit row as any grant (an audit failure rolls the grant back). It never updates a revoked or expired row back to active, and a replay by correlation id stays idempotent. Migration `0123` backs it with a partial unique index.

`getMemberClaimTitle` reads the title needed by legacy in-app notifications. It requires the admitted member's session authority and scopes the lookup to the authority's tenant and owner and the supplied claim ID. An absent or invisible claim returns `null`.

The package root exports `countStaffClaims(filters)` and `getStaffClaimsList(params)` for the staff queue. Both resolve the reader from a registered tenant authority and apply the same tenant, branch, assignment, search, status and diaspora filters under `withTenantAuthority`. Their actor and branch scope come from that authority. They return `null` without opening a query when it grants no staff claim reader, and propagate query failures. The count returns the filtered queue's total independently of pagination. The list takes an explicit `limit` and an optional `offset` that defaults to zero, ordered by claim update time descending and claim ID descending. The caller uses the total to bound the requested page. Count and list are separate reads, so concurrent changes can move the total or a row between them.

`./support-handoffs/create` stores one message per draft: `operationId` is made when the draft is begun and gives the row its primary key. A repeat of the same message returns the stored id and writes no second row and no second audit record; the same id with another text, case, member or tenant is refused (`CONFLICT`). `./support-handoffs/receipt` exports `getMemberSupportHandoffReceipt(authority, handoffId)` and `getMemberSupportHandoffReceiptOfDraft(authority, operationId)` for the member's help page: the member's own message under exactly this id, with its stored time, whether it was answered and whether it was closed. Member and tenant come from the session authority only; every other role and a message of another member or tenant give null. A failed read throws.

The package root exports `getMemberPendingInformationRequest(authority)` for the admitted member dashboard. It reads the earliest due open information request that has no submitted evidence, with the request ID breaking deadline ties. The projection holds the claim and request IDs, the member-visible document description and reason, and the office deadline. `waitingClaimIds` names every case of the member with such a request, the case of the returned request first. The registered session authority supplies the tenant, owner and role. The lookup admits members and the legacy `user` role for their own claims. A principal whose current role is `agent` receives `null` before the lookup, including for formerly owned claims. It returns `null` on a denied capability or when no request awaits evidence and propagates read failures. The selector is read-only and never reads insurer correspondence or changes upload, fulfilment, lifecycle, or storage access. The restricted-role proof is in `packages/database/test/claim-information-requests.test.ts` (`pnpm --filter @interdomestik/database test:rls`).
The member list reuses this request selector through the package export `claims/member-pending-information-request`. The selector takes the current tenant transaction and the member scope projected from the authority that opened it. It checks session purpose, tenant alignment and member role before returning the query for that person's cases. The list uses the first outstanding request per case for its rows and counts.

`./claims/draft` — `updateDraftClaimCore` returns `UpdateDraftClaimResult`: `{ success: true }` or `{ success: false, error, code? }`. `code` is the contract a screen maps to catalogue text (R-09); `error` is an English diagnostic, never shown as is. Codes: `CONFLICT` (the draft's owner or lifecycle changed: nothing was written, reload and retry); `INVALID_PATH` (a new file without a verified initial upload intent, a read-only role, or an object already the document of another case, decided only after the intent was verified); `INVALID_BUCKET`, `INVALID_TYPE`, `INVALID_SIZE` (file metadata); `INVALID_PAYLOAD` (the same object twice in one request). Without `code`: not found, access denied, not a draft, schema refusal, or an unexpected failure (logged). `files` lists the files to attach: every entry is verified, a file already attached to this draft too (it then needs a still-valid intent and is not inserted again); a client should send only new files. Attachments are never removed by this command. Today no rendered screen calls the draft update (`apps/web/src/components/claims/claim-edit-form.tsx.disabled`); the screen that re-enables it maps these codes.

`./office-agent-contact` owns the staff-to-agent contact request command and projections (order #127). An assigned staff member or a branch manager of the case's active branch can request contact, using the exact case only to establish authority. The persisted request is member/branch scoped and carries no case data. A request belongs to the sole current active `agent_clients` row and is replayed only for the same actor, office, member and attribution. The agent projection returns request ID, name and existing client email. An identical completed outcome can be retried without another write. Commands and notifications share the tenant transaction and audit row. When the current creator is ineligible and the branch has no unique eligible manager, the outcome remains visible to scoped office staff with a recorded `no_eligible_office_recipient` audit reason. Same-ID revival restores visibility without writing; a new attribution ID cannot inherit a request.

`./case-access` serves suspension trigger (a) of `docs/engineering/DIRECTION.md`, part 6.4. `readRefusedAccess` reads one tenant's recorded refusals on a case or a document, `readVisibleSubjects` answers which of the given ids that tenant can see, and `findCrossTenantAttempts` compares the answers in memory. `readCaseAccessReview` gives the figures of the weekly review per person. All of them only read, one tenant at a time under its own authority, and return ids and figures. The web app writes the `case.opened` record and schedules the jobs (`apps/web/src/lib/pilot-triggers`).

The weekly access review includes `unknownRefusals` per actor and tenant. A refused case or document with an unknown ID can never establish a cross-tenant attempt. The draft update and support handoff creation commands tag target-lookup refusals for the web wrapper's audit, independently of the public action response.

## Owned tables

`claims` and the claim counters (`packages/database/src/schema/claim-core.ts`, `claim-counters.ts`, `counters.ts`); the claim support tables and threads (`claim-support-tables.ts`, `claim-threads.ts`: `claim_messages`, `claim_stage_history`, `claim_threads`); information requests and their evidence links; the commercial and recovery tables; `support_handoffs` (declared in `schema/crm.ts:750`, not in a claim schema file); `case_scoped_access_grants`, the time-bound access of another entity to one case, which the database contract assigns to this package: the only code that inserts a grant is this package's jurisdiction handoff (`src/claims/jurisdiction-handoff-store-insert.ts:31`), which has no production caller today (TEN-03), and the documents route reads the table (`apps/web/src/app/api/documents/durable-case-grants.ts`) (added in the closing pass, review comment R3-C05); and `claim_transition_evidence`, the proof rows that the transition guard reads (`schema/claim-transition-evidence.ts:25`) — the assigned-staff vehicle evidence command writes the two authorized proof kinds and audits the attestation. **Not owned here:** `claim_documents` belongs to the documents area (`apps/web/src/lib/storage/MODULE.md`); this package cites a document and writes its row only through that area's command. That is the target: today both write it (the web app at 8 sites, this package at 2; the unit's count). The R2b text claimed the document rows and the transition evidence for both areas at once. Written from outside the owner: R1 measured 166 Drizzle call sites in the claims stratum — 33 scoped-helper, 91 hand-written, 42 with no tenant token (`A/modules/tenancy.md:88`); `apps/web/src/features/admin/claims/**` and `apps/web/src/actions/**` wrote claim rows directly at the time of that review. `claim_messages` and `claim_counters` are each **declared twice** (DATA-09, `packages/database/src/schema/claim-threads.ts:70-120`); that one twin describes columns that do not exist is `UNVERIFIED` here.

`claim_response_requests` records the request and first answer for a claim submission or qualifying member message. Only a new public staff message answers either kind. Status changes, stage notes and internal messages give no credit. Both the report and the next reply treat a legacy status stamp without an answer message ID as pending. No previous replies are reconstructed. The table is declared in `packages/database/src/schema/claim-response-requests.ts`. `support_handoff_first_responses.first_public_response_at` (one row per handoff, written in the transaction of its first public response) records the first public answer for handoff reporting.

## Invariants

- `./admin-claims/visible-ops-claim` exports the pure `canViewAdminClaims` role predicate, which the web claims visibility module re-exports. This subpath also exports `readOpsClaimAuthority(authority)` for admission before opening a transaction and `selectVisibleOpsClaim(tx, { authority, claimId })` to build a fixed subquery in that transaction. Both require registered, unexpired authority and return null unless it is session authority with matching tenant IDs and an admitted principal. The subquery matches the exact claim, uses the effective access tenant with the null-access home fallback, and uses its private branch SQL fragment to confine branch managers to their verified branch. The documents owner uses the same subquery for initial selection and its document visibility recheck, inside the transaction opened with that authority.

- There is **no `status` column**: the status is the pair `case_lifecycle_state` + `recovery_lifecycle_state` with a `lifecycle_version` counter (`packages/database/src/schema/claim-core.ts:36-48`; mapping at `src/claims/lifecycle-state.ts:18-55`). Nine statuses (`A/modules/case-handoff.md:47`).
- Only 27 directed transitions are allowed, plus a same-status call — enforced in code by `ALLOWED_CLAIM_STATUS_TRANSITIONS` (`src/claims/transition-guard.ts:50-60,66-69`, MEASURED in `A/modules/case-handoff.md:51`). Database CHECKs pin the status pairs (`packages/database/src/schema/claim-core.ts:84-101`).
- The staff and admin actions use the shared status command. It locks the scoped claim, applies the decline and recovery prerequisites and checks the lifecycle guard before writing. The lifecycle version also guards the write. Recovery transitions lock the agreement and membership inputs and use one effective time for coverage and usage.
- Claim numbers are unique within a tenant and allocated atomically — database: unique `(tenant_id, claim_number)` and a counter PK `(tenant_id, year)` (`schema/claim-core.ts:83`; `packages/database/src/claim-number.ts:128-138`).
- A claim is assigned only to staff who can see it — **NOT ENFORCED** (CASE-01, S2): a claim can be assigned to staff of another branch, who then cannot open it, and nobody is alerted (`src/staff-claims/assign.ts` and `src/staff-claims/scope.ts`). Root cause: **five different staff-scope predicates** (CASE-05, `scope.ts:24-36`, `access-policy.ts:46-63`, `upload/server/access.ts:47-51`).
- A closed claim (resolved or rejected) keeps its assignment — enforced in code for every role: `changeClaimAssignment` answers `terminal` on the locked row (`src/staff-claims/assign.ts`), and a staff note on a closed, unassigned claim does not assign it (`src/claims/change-status-write.ts`). A status change that reopens it assigns it as before.
- A claim always has a branch — **NOT ENFORCED**: a claim without one is invisible to branch-bound staff queues (CASE-08, `submit-assignment.ts:121`; `staff-claims-list-filters.ts:51-53`).
- A message is refused on a closed claim — **NOT ENFORCED** (CASE-06, `actions/messages/send.ts:39-55`: the send never reads the claim's status). A public staff reply notifies the owner and answers open requests. A qualifying owner message creates a response request and notifies scoped staff or the tenant administrator.
- The case history is complete and append-only — **NOT ENFORCED**: audit tables are mutable in the database and three paths write the audit row **after** commit and swallow the failure (DATA-06; CASE-12, `lib/audit.core.ts:46-81`).
- Claim amounts are integers in minor units with a currency — **NOT ENFORCED**: `amount decimal(10,2)`, nullable `currency text DEFAULT 'EUR'`, no CHECK (`schema/claim-core.ts:53-54`).
- A claim document belongs to its claim's tenant — application only for plain evidence; the database enforces it with composite FKs for request-linked evidence (`schema/claim-support-tables.ts:19-25,40`; `drizzle/0094_request_linked_evidence.sql:20-21`).

## Tenant boundary

The package-private `staff-claims/active-branch-staff.ts` resolves an active staff actor from a registered session authority. It requires matching authority and access tenants and a nonblank branch. Shift handover policies use it before applying their case and shift checks.

WP-19 evidence confirmation calls `./claims/evidence-confirmation` inside the existing session
tenant transaction. `lockClaimForEvidence` rechecks home and effective access, member ownership
or workforce scope on the locked claim, then locks the open information request when applicable.
The same transaction checks request linkage on replay and uses `linkInformationRequestEvidence`
to append the link and its audit row after a new document is created; the same transaction
writes the claim's current assignee an in-app notice (`information_request_answered`).

`createInformationRequest` accepts a request while the claim is in an active status
(`INFORMATION_REQUEST_STATUSES`: submitted, submitted_to_airline, verification, evaluation,
negotiation, court) and refuses draft, resolved and rejected claims. The staff claim page shows the
request form to the assignee for the same list, read from the dependency-light
`./claims/information-request-statuses` export. A new request first locks the claim member as a
recipient in the claim tenant (refused with `invalid_state` otherwise), then writes that member an
in-app `document_requested` notice in the request's transaction; a replay writes none. `changeClaimAssignment` writes a new assignee other than the actor an in-app
`claim_assigned` notice in the assignment transaction. These notices are in-app only: the e-mail
outbox admits a fixed set of kinds.
The dependency-free `./claims/member-upload-role` export supplies the member-side role predicate
to both the claim lock and the web upload validators.

`./claims/send-message` composes the message write, response requests and notifications in one tenant transaction. Message and recovery decision commands take the actor from the tenant authority principal and require the session to match. The recovery decision action uses `resolveRecoveryDecisionActor` to apply the same check before reserving an idempotency key. An admin can post an internal message only in their home tenant. Staff routing and the send-time staff eligibility check use the same staff claim read scope. `./claims/notification-delivery-runner` drives the queue through the communications worker operations.

Reads and writes run inside `withTenantAuthority`; the staff read scope adds branch and ownership predicates on top (`src/staff-claims/scope.ts:24-36`). Document access on this journey is tenant-bound and role-bound. The evidence-upload commands refuse a current agent principal, including for formerly owned claims and claims with an active client link. Document reads use their existing role and claim checks. The historical R1 review is recorded at `A/modules/case-handoff.md:204-206`.

## Live and not live

Live: draft → submit → the staff queue, assignment, the transition command, messages, evidence upload and download, the support handoff (`open → accepted → closed`, `src/support-handoffs/lifecycle.ts:86-107,239-260`). Not live: the **jurisdiction handoff has no production caller** — 627 LOC in 14 files (CASE-10, `A/raw/CASE/entry-point-reachability.txt`); the staff and admin status actions notify the claim owner after a real status change. The transition guard requires proof rows in `claim_transition_evidence` for vehicle negotiation, injury negotiation, injury court or resolution, and airline submission (`src/claims/transition-evidence.ts`, `src/claims/transition-guard.ts`). The assigned-staff vehicle command supplies the reviewed valuation and signed service-consent witnesses. Injury and airline witnesses remain outside this writer. Transitions requiring missing or revoked proof are refused.

## Tests to run

`pnpm --filter @interdomestik/domain-claims test`. R1 MEASURED **197 test files** across the 16 directories of this journey, but read titles only, so the strength of each assertion is UNVERIFIED (`A/modules/case-handoff.md:225`). Named: `src/claims/transition-lifecycle-cas.test.ts`, `src/staff-claims/assign.idempotency.test.ts`, `src/support-handoffs/lifecycle.test.ts`, plus the web-app ops-action tests (`A/modules/case-handoff.md:228-235`). They run in CI inside the coverage step: `.github/workflows/ci.yml:138` (`pnpm coverage:gate`, whose `test:coverage` runs the web suite, `shared-auth` and every `domain-*` package, `package.json:86-87`; the step is skipped when coverage is reused, `ci.yml:137`).

## Do not reach into

The internal status transition writer. Call the shared command through its public export. The five scope predicates outside `src/staff-claims/scope.ts` (CASE-05). The claim tables from `apps/web/src/features/admin/claims/**` directly rather than through this package's exports.

## Decided for this module (owner, 2026-11-17; decisions, not verified properties of today's code)

- A status that the member can see notifies the member, from every entry point (answer 16; CASE-03 is a defect, WP-11).
- Staff get no access to a member's draft, protected files included; a branch manager sees no document, message or note content, only counts; staff have no free private chat: every internal message is tied to a case or a request and is audited (answer 27 b, c, d).

## Vehicle transition evidence (office pilot)

`staff-claims/vehicle-transition-evidence-documents.ts` holds the scoped document reads for candidate selection and refusal attribution. The command checks for an absent document only after a refusal, using the same principal transaction and the locked claim scope.

`writeVehicleTransitionEvidence` records reviewed vehicle valuation and signed paper service consent from finalized documents of the home claim. The assigned staff explicitly attests to the document, and the form carries the document version it showed (`readAssignedVehicleCandidateDocuments`, which returns each eligible document's name and version from one scoped statement, so the name shown and the digest compared come from the same row); the command locks the claim, then the document, and refuses an attestation whose version is no longer the locked document's. A record or revocation and its audit row commit together: the database trigger writes the audit row in the evidence statement. Assigned staff or the tenant office lead can revoke a vehicle proof. `readAssignedVehicleTransitionEvidence` exposes active proof IDs and source document IDs to the assigned staff only, in one statement that carries the assignment, branch, submitted-claim and vehicle predicates, and lists an active row it cannot verify (no document or no matching digest) so staff can revoke it. The scope excludes delegated claims and medical evidence. The transition guard counts a vehicle proof only when it names a document whose current digest matches, with the documents locked until commit, and ignores revoked proof.

## Case authorities, correspondence and Green Card fields (WP-12 v13)

This section records the approved WP-12 contract, design v14.1 (appended tables; Astra design round 13 YES). This package owns `claim_authorities`, `claim_correspondence`, `claim_correspondence_documents` and `claim_case_fields`. The register grants no access to anyone. The authorization record is the owner's 2026-11-22 “Yes, authorize” and, for the v14 changes, the owner's 2026-11-23 “Yes, re-authorize”.

### Stored columns

| Table                            | Columns                                                                                                                                                                                                                                                                                                                                                                                                                          |
| -------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `claim_authorities`              | `id`, `tenant_id`, `claim_id`, `correlation_id`, `kind`, `scope`, `evidence_document_id`, `evidence_bucket`, `evidence_file_path`, `version`, `jurisdiction_country_code`, `jurisdiction_attested_by_user_id`, `jurisdiction_attested_at`, `purpose`, `granted_at`, `expires_at`, `revoked_at`, `revoked_by_user_id`, `recorded_by_staff_id`, `created_at`                                                                       |
| `claim_correspondence`           | `id`, `tenant_id`, `claim_id`, `correlation_id`, `direction`, `party_kind`, `party_organisation`, `party_reference`, `party_contact_name`, `channel`, `occurred_at`, `body`, `in_reply_to_id`, `recovery_authority_id`, `representation_authority_id`, `sharing_authority_id`, `shared_document_count`, `sharing_attested_by_user_id`, `sharing_attested_at`, `follow_up_at`, `decided_at`, `recorded_by_staff_id`, `created_at` |
| `claim_correspondence_documents` | `tenant_id`, `claim_id`, `correspondence_id`, `claim_document_id`, `document_bucket`, `document_file_path`, `created_at`                                                                                                                                                                                                                                                                                                         |
| `claim_case_fields`              | `tenant_id`, `claim_id`, `other_vehicle_country_code`, `insurance_proof_reference`, `outside_handling_party`, `coverage_verification_status`, `case_follow_up_at`, `updated_by_staff_id`, `updated_at` (one row per claim at most; no row means the defaults)                                                                                                                                                                    |

### Commands and queries

- `recordCaseAuthority`, `revokeCaseAuthority`, `listCaseAuthorities`.
- `recordOutboundCorrespondence`, `recordInboundCorrespondence`, `setCorrespondenceFollowUp`.
- `listClaimCorrespondence`, `getClaimCorrespondenceSummary`, `getGreenCardCaseFields`, `updateGreenCardCaseFields`.
- `listRegisterCitationNames` returns names for supplied, cited case documents only when the existing claim-document metadata policy admits the reader.
- Staff queue request progress uses the effective tenant and the intersection of the staff case-page scope and assignment. Register deadlines use the register's admission.

### Register invariants

- Home-tenant RLS and composite foreign keys bind the case, actors, authorities, replies and document identities. A citation's identity key to `claim_documents (tenant_id, claim_id, id)` is `ON DELETE RESTRICT ON UPDATE RESTRICT`, so a cited document cannot be deleted or replaced under the same key. The `claim_documents_coordinates_frozen` AFTER UPDATE trigger refuses any change of a case document's tenant, claim, id, bucket or path (all rows; no overwrite, R-35). The insert guards compare the readable copies with the locked document row, and an AFTER INSERT check repeats the comparison on the final citing row.
- `claim_case_fields` has at most one row per claim; no row means the defaults (`coverage_verification_status` `not_checked`, the other fields null). Its policy shows a row only while its claim is visible. The claim key cascades on a claim delete. A case-field edit is a compare-and-set against the values the editor saw.
- Each case can have one authority of each kind. A recovery agreement or signed assignment has recovery scope. A power of attorney has representation scope and requires the recorded jurisdiction and server-stamped staff attestation. Consent or lawful-basis evidence has document-sharing scope and requires a purpose. Revocation changes only the revocation actor and server time, once.
- Outbound correspondence needs both a recovery agreement and an attested power of attorney active at the guard's decision time. Sending case documents also needs active purpose-specific consent or lawful-basis evidence and a staff attestation for this disclosure. Commands lock the home claim, then authority rows in id order, then documents in id order. The guards enforce basis validity and a deferred trigger enforces the declared link count.
- Inbound correspondence may reply to an outbound row on the same case. Inbound recording, outbound follow-up changes and case-field changes remain available after a revocation. Correspondence content and document links are append-only. A contact name is stored only on the register row.
- Recording an outbound entry and setting its follow-up are separate commands. The record's correlation ID replays across follow-up changes, and a follow-up edit supplies the previously read date to detect a concurrent edit.
- Assigned staff within staff scope, `admin` and `tenant_admin` can write on a non-draft case. Scoped staff and home-tenant administrators, including `super_admin`, can read full content. Branch managers can read the count and dates for a home case in their branch. Follow-up attention is computed at read time.
- Creation, draft editing and submission require an open canonical intake category. The database applies the same rule to inserts, category changes and transitions out of draft. Real-database tests and seeds insert claims with canonical open ids. Existing non-draft claims keep their category when moving between non-draft states. Coverage verification status records what the outside party said.

### Reads

The register access module re-exports input validation and normalization from `case-register-input`. A failed scoped document lookup can carry the first unavailable requested ID to the action audit in non-enumerable refusal detail, leaving the command result shape intact. For observations, the scoped lookup precedes the insert in the same transaction. Its missing document ID is recorded only if the guard returns `P1203`. Eligibility failures for a present document retain their existing error code. The correspondence reader delegates its bounded date query to `correspondence-summary` within the same tenant transaction.

- The correspondence register is read in pages (20 per page, at most 50) through the shared page clamp; replies are read for the page's entries only. The branch summary reads the total and the latest 50 dates. Authorities need no page: at most one row per kind.

### Named limits

- The register picker shows the latest 100 eligible case documents. An outbound entry can cite at most 20 documents.
- jurisdiction rule pending legal review
- consent-purpose rule pending legal review
- member and agent reads of the register are not opened here; they open with their screens and portal predicates;
- deviation from the reuse line of DIRECTION WP-12: share packs hold only `documents` rows (`apps/web/src/app/api/documents/share-eligible-documents.ts:46-60`), while case evidence lives in `claim_documents`. Follow-up: "extend share packs to case documents";
- the database has no user principal (`packages/database/src/tenant.ts:38-44`), so actor admission on direct runtime-role writes stays in the commands. This is platform-wide; Astra r3 upheld it;
- the contact-name deletion waits for WP-13.
- Rows written outside the application whose `claim` key fields exceed the B-tree entry limit of the `claim (tenant_id, id)` unique index (about 2,700 bytes per indexed tuple) are out of scope; the release preflight reports `claim` rows with `octet_length(tenant_id) + octet_length(id) > 2000`, and a failed index build fails the whole migration.
- The citation SQL accepts only the `claim-evidence` bucket. A deployment that configures another evidence bucket cannot cite its documents until the SQL rule takes the same setting.
- In the pilot, a revoked authorization basis cannot be re-granted on the same case.
- intake (`unassigned`) uploads cannot be cited until a verified upload-to-claim binding exists; staff use the assigned-claim upload for instruments and documents to be sent;
- the existing draft-attachment defect (caller-supplied storage path on `claim_documents`, reported under R-37) is not fixed here; WP-12 only refuses such rows as evidence or sent documents.

## Open findings

CASE-01…CASE-12 (`A/modules/case-handoff.md:252-265`), DATA-06, DATA-09. Work packages: WP-11 (claim rules and notifications in the shared command; a delivery record) and WP-12 (case fields for scope B; the correspondence register). WP-12 needs WP-02 (the wrapper) and WP-05 (the checks of the screen contract) first; the deletion of what the register stores about a contact person waits for WP-13.

## WP-12.1 inbound received documents

Design v4, Astra rounds 3–7, and the owner's November 26 authorization govern this pilot. A case-home visibility decision reserves the exact PDF, recipient, assigned uploader, document ID and object key before upload. Assigned staff can record intended-for-member; a home tenant administrator can record approved-to-show. Received links cite approved ordinary documents and use an immutable per-entry seal for the exact received set. They confer no sharing authority.

The correspondence API exports `hasUniqueReceivedDocumentIds` so the staff action can reject duplicate IDs before reading the case's upload-pause state. The domain command applies the same check before querying the case.

Replaying an inbound entry with stored received-document links requires current staff and branch access. The command checks that access in the session-bound transaction before comparing the requested and stored document sets.

Staff writes intersect the branch on the staff row with any branch restriction carried by the session. The upload action reads back the approved private object and checks its byte count and digest. Publication in the restricted tenant transaction requires the database receipt.

**Activation preconditions**

Keep pilot enrollment empty until all four prerequisites have landed and passed their release proofs. Before the first case is enrolled, storage-path PR B must deliver its read-side checks and a tenant- and principal-bound PostgreSQL receipt verifier that works with the Supabase Data API disabled. The guard admission must explicitly cover both uses, receive independent R-37 review and have explicit owner authorization. After server readback of the exact private bucket and key, the verifier may record a receipt only when the stored byte count and SHA-256 match the immutable decision. PostgreSQL must refuse first publication without the receipt for that decision. The restricted writer must be unable to create or alter a receipt or assume the verifier role. Prove refusal for a missing or mismatched receipt under the actual restricted role and successful publication through the actual verifier with the Data API disabled. Keep the release-controlled issuance pause, drain and per-case legacy-credential disposition before enrollment.

1. Durable-grant authority and the case-tenant foreign key.
2. Assignment and agent-link write integrity.
3. The WP-19 documents boundary.
4. Storage-path canonicalization, authorized separately by the owner on November 26 after Astra round 8. WP-12.1 reserves the exact approved coordinates and detects aliases of reserved filenames. The prerequisite adds canonical-path checks to both document tables.

Each case also requires recorded legacy-credential disposition after the release-controlled issuance pause and drain. Keep uncertain, refused or oversize files in approved office custody. The assigned handler records the opaque receipt reference, received and hold times, and responsible role in the office record until approved release or disposition. During rollback retain reservations, publication guards, ordinary reads and legacy staff upload closure for enrolled cases.

Enrollment and pause changes serialize on the case row. The case lock protects ordinary publication across activation and received links across rollback. During a pre-enrollment pause all legacy issuers and confirmations are closed for the case. During an enrolled rollback pause, authorized member self-supply continues. Only enrolled cases create receipt seals. Each approval gives one 15-minute upload window measured from its database decision time. Reissuing an intent uses the same deadline. The current assigned handler can replay a committed publication after that window to recover the original document ID.

## Dormant jurist projection contract

The private type contract in `src/claims/jurist-projection.ts` describes list and detail reads
for a sealed legal session with matching home and access tenant. Each visible case needs exactly
one effective assignment to that jurist. Several assigned cases can appear together. The response
contains the case reference, normalized phase and optional phase time, plus direction, channel,
party kind and time from WP-12. Foreign, transferred, revoked, draft and ambiguous cases have the
same `not_found` detail result. Reader failures return `unavailable`.

D1 implements this contract only in `src/claims/__tests__/jurist/`. Its disposable PostgreSQL
17.12 proof gives a synthetic login access to narrow views owned by a separate restricted role,
forces RLS on the underlying fixture tables and ties database sessions to the synthetic principal.
The reader holds a shared tenant advisory lock, rechecks the original sealed authority after
waiting and materializes a fresh snapshot before releasing the transaction. Synthetic assignment
writers authenticate separately with unique credentials, have only the required column update
grants under login-bound tenant RLS, and take the corresponding exclusive locks in tenant order.
The admin bootstraps, observes and cancels test sessions; it does not perform the tested mutations.
The SQL projection and cursor parser share the same reference eligibility, excluding malformed
stored references before totals or pagination. A shared-branch unassigned case remains invisible.
Tests cover both revocation
orders, expiry while waiting, rollback and interruption. The package has no public export or
application caller for this contract. D2 must define the live principal and assignment producers,
cover every invalidator and prove the live route, grants and WP-12 integration before activation.

## Dormant staff pre-intake policy

`src/staff-claims/pre-intake-policy.ts` and `pre-intake-proof.ts` hold pure decision functions for
a staff member who records a phone or office contact as an internal draft and later converts it.
They read nothing and write nothing. A caller loads the draft, follow-up owner, member
verification and eligibility values and passes them in as data. Neither file is exported from the
package root.

**Creation.** `decideDraftCreation(authority, input, { actorActive, owner })` returns
`create_internal_draft` with a plan, or a refusal. The input is a strict object: `source`
(`phone` or `office`), trimmed `received` and `missing` text of at most 1000 characters (at least
one non-empty) and `followUpOwnerId`. Any other field, including a tenant, actor, storage path,
submitted flag or verification flag, gives `invalid`. The plan takes the tenant, branch and
creator from the admitted actor, never from the input.

**Conversion.** `decideDraftConversion(authority, input, context)` takes a strict
`{ draftId, expectedRevision, requestId }`; a member number or any other field gives `invalid`.
The context carries the loaded draft, follow-up owner, verification, eligibility, clock value and
an optional receipt. Only the draft's creator, or its designated follow-up staff member, can act
on it. Results: `convert` with a plan that names the draft, actor, member, verification and case
fields digest; `replay` with the existing claim ID; `conflict`; `verification_required`;
`invalid`; `not_found`. A draft that is already converted returns `replay` only for the receipt's
own actor and an identical request, and `conflict` for a different request. Otherwise the draft
must be `internal` and its revision must equal `expectedRevision`, or the result is `conflict`.

**Trusted inputs.** The member verification and the eligibility result are separate values that
the caller must produce from trusted lookups; the policy checks their binding but does not obtain
them. A conversion needs a verification that is `verified`, has a non-blank ID and member, and
matches the actor's tenant and branch, the member's tenant, the actor, the draft ID and the draft
revision. It must be current (`issuedAtMs <= now < expiresAtMs`, safe integers) and carry a
64-character lowercase hexadecimal case-fields digest. The eligibility must be `eligible` with
`legalAcceptanceVerified`, and name the same verification ID and digest. Anything else gives
`verification_required`. The follow-up owner counts only if active, with role `staff`, the
expected ID and the same tenant and branch.

**Tenant and branch.** Both functions first admit the actor through `readActiveBranchStaff`: the
caller's `actorActive` flag must be `true`, the authority must be a `session` authority whose
home and access tenants match, with role `staff`, a user ID and a non-blank branch. A failed
admission, a missing draft, a draft of another tenant or branch, a caller who is neither creator
nor follow-up owner, and an unfit follow-up owner at creation all return the same
`{ ok: false, code: 'not_found' }`. An unadmitted caller therefore learns nothing about drafts.

**Tests.** `pre-intake-policy.test.ts` covers refusal for a non-staff, non-session or inactive
actor; both sources; client-supplied fields; the received-or-missing rule; an inactive or foreign
follow-up owner; a conversion plan; the follow-up staff member's own verification; concealment
for other actors, branches and tenants and for a missing draft; each verification and
eligibility binding failure; and replay and conflict on an exact and a different retry.

**Activation limits.** The module is dormant. No route, server action, command, schema, table or
transaction uses it, and no draft, verification or receipt is stored. The writer, the loaders,
the verification and eligibility producers, the receipt store, claim creation on
`convert` and audit are all unbuilt. Activation is a separate reviewed PR (#112 item 2) that must
update this contract with its caller, storage and tests.
