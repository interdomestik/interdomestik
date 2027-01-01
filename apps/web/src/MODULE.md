# MODULE — web server layer (`apps/web/src`: server actions, route handlers, the action wrapper)

## WP-11 failed deliveries

The admin delivery page reads the failed or unconfirmed view of the access tenant with a view-bound cursor. The merged action retains the existing admin admission and adds renewal rows only for a tenant administrator in their home tenant. Claim redrive requires a proven failed delivery.

The WP-14 renewal panel calls a separate read action with an empty request object. The action admits a tenant administrator only when the session's home tenant matches the access tenant. The success data contains rows for display, optional profile links and an overflow flag. The page and retry share a result translator that hides the panel on `FORBIDDEN` or `UNAUTHORIZED` and shows a generic retryable error for other failures and rejected calls. Both delivery views remain available.

Module contract, adopted from the review of 2026-11-13 (run A). Paths that begin with `A/` or `inputs/` cite the review record, which is kept outside this repository. Written by a helper on Opus 5.5 from the R1 reports and the code at `ef1bd0ef5`; reviewed by the main session on Fable 5.2, which re-read: the counts of the wrapper, the two paths that open a second tenant transaction, the anonymous lead action and the proxy matcher. The other lines rest on R1's security and server-context reports. Rules of `AGENTS.md` that bind this area: R-05, R-08, R-15, R-17, R-20, R-34. Line numbers into `docs/engineering/DIRECTION.md` are those of 2026-11-17, 01:00Z; the work-package numbers are the stable reference. **Corrected in R3 (2026-11-17)** after the independent review of R2b (comment R2b-C03): every statement of this file was checked against the pinned commit and the active finding records by a helper on Opus 5.5 (`A/raw/R3/modules/modcheck.md`), and the main session re-read the lines behind each correction it took. "Owned" means the package whose exported commands should write a table; `packages/database` declares every table and owns commands for the pilot category of `tenant_settings` (R-16).

## Responsibility

The HTTP and RSC surface of the product: route handlers under `app/api/`, exported `'use server'` actions, and the wrapper that is supposed to put authentication, tenancy and a uniform result in front of every action.

The Free Start draft lifecycle delegates write admission to its internal `actions/free-start-drafts/write-admission.core.ts` module.

`createClaimFromSavedDraft` accepts an optional `pageLocale` for the generated claim title and description. It uses the app default for an absent or unsupported locale. Draft ownership, claim identity and replay use the existing server context.

The admin claim detail `ClaimHeader` composes private breadcrumb and summary components. They render the claim data and links supplied to the header inside the existing client component tree.

The private `components/office` presentation parts compose the case table, filters, pagination,
list states and record panels. Callers supply display facts, translated copy and links.
Case phase marks for member and office views share the private `components/case-phase` module.

The agent leads page delegates its reads to `adapters/crm/agent-leads-repository.ts`. The
repository reads member leads within the existing tenant, agent and branch scope and shares
the pending-payment predicate between the list and count. The leads entry test covers caller
admission and the restricted-role leads suite covers database visibility.

## Public API

The unlinked, non-indexed `/account-tab` page renders one `data-viewer` element with the
current Better Auth session's opaque viewer or an empty value for a signed-out request.
The page is dynamic and no-store. Its server component uses the session reader with cookie
caching and refresh disabled. A failed read fails the page.
Better Auth's existing expired-session cleanup is outside the tab guard and can remove an expired session row during lookup.
The pre-acceptance legal step is outside the tab guard. It displays pending legal texts and no personal fields. Its signed browser form token includes the member's user ID.
Role layouts use the same opaque tenant, user and session-role viewer. The browser marker is
advisory. Sign-out and login mount write a fresh `out:` mark. With storage blocked, tabs rely
on checks on mount, focus, visibility and page restore.
An offline or frozen tab depends on a later event to observe an account change.

`POST /api/policies/analyze` answers an internal failure with status 500 and the fixed text
`Server error`; the server log names the cause by labels only (stage, kind, class, code, status, run).
Refusals of input, rate and admission keep their responses. A failed dispatch records
`policy_extract_dispatch_failed` with the same public message on the newly queued run.

WP-18 S2b adds the assigned staff import screen `/[locale]/staff/import` and its four actions in
`actions/member-import/staff.ts`: `listStaffImports`, `previewAssignedImport`, `submitMemberImport`
and `getStaffImportOutcome`. All four admit primary `staff` only. `synthetic-context.server.ts`
opens the Billing portal only in the `local-e2e` class, with two explicit disposable URLs of one
database, a restricted tenant login that proves its posture, and a fresh session without cookie
cache or refresh. The page answers 404 and the actions answer unavailable everywhere else. The page reads
the session from the request headers, so a failed session read is an error. Both import pages and
their navigation use Billing's fixture registry and the synthetic runtime check. The staff file
actions opt into the wrapper's `upload` bound with `accept: { extension, mime }`. The wrapper refuses
oversized files and files of the wrong kind from verified metadata before copying bytes. A file with
no browser MIME type still needs the accepted extension.

WP-18 S2c adds the four delegated review actions in `actions/member-import/review.ts`:
`listReviewableImports`, `reviewMemberImport` (load, prepare or renew), `decideMemberImport` and
`getReviewOutcome`. All four admit primary `tenant_admin` only and use the same synthetic runtime,
session and tenant checks through `openImportReviews`. Billing owns the delegation, the separation
from submitter and verifier, the proofs and the receipt. Answers hold facts and codes and assume no
layout. Their screen is `/[locale]/admin/import/review` (`features/admin/member-import`), which exists
only in the same runtime; elsewhere it answers 404. One reducer in `review/` holds its state. A
decision that was sent stays unresolved until a receipt of the actor is found.

The managed built-app proof uses the ordinary authentication and tenant-authority paths. Its harness
gives the app a per-run read-only identity login as `DATABASE_URL` and the unchanged restricted
runtime login as `DATABASE_URL_RLS`, both on one generated database of an exclusively assigned
disposable cluster. The harness fixes the tested commit once at the start; the launched build and the
evidence name it, and a checkout that moved fails the run. No application code knows about that run.

WP-19 signed and direct evidence confirmations share the upload adapter under
`features/claims/upload/server/`. Intent and stored-object checks run before the write
transaction. A metadata replay hint can skip object reads, and replay success still requires
the same locked claims and documents checks. Confirmation records applicable consent, and
AI queueing and dispatch for this path are dormant.

Password sign-up and unknown-address door OTP send require `pilot/public_intake` for the ingress tenant. Better Auth disables public sign-up unless `IDENTITY_PUBLIC_SIGN_UP` is exactly `open`. Door OTP checks the request host and forwarded host, then requires exact door ingress and an explicit default tenant before applying the IP limit or parsing the body. The OTP host check accepts `staging.interdomestik.com` without a port only in the staging release class. Known accounts must belong to the door tenant and still have pending tenant classification. Door verify also requires a verified email and returns `INVALID_OTP` for an absent account before calling Better Auth, regardless of the intake phase. Tenant classification confirmation returns `EMAIL_NOT_PROVEN` until the account holder has proven their email.

Different-email recovery requires a valid `DEFAULT_PUBLIC_TENANT_ID` that matches the fresh session's access tenant. All three actions return `CLOSED` before proof, mail or rate-limit work when `pilot/public_intake` is closed or unreadable. Replacement confirmation also holds a shared lock on the tenant's switch row through the address update and commit. A close that commits first prevents the update. If recovery locks the switch first, the close waits for recovery to commit.

The closed-pilot deploy requires both pilot switches to be absent (closed) from deployment. B1-a is closed after 300 continuous seconds from deployment and after 300 continuous seconds from any later `public_intake` close commit. Better Auth sign-in OTPs expire after 300 seconds and restored challenges retain their original expiry. The post-pilot fix must bind sign-in codes to the account at issuance before public intake opens.

`setPilotSwitch` declares the `super_admin` and `tenant_admin` roles and a strict input schema on `defineAction`. It uses the session's access tenant. The database pilot command requires the current revision and writes the switch and its audit row in one transaction.

Both Paddle webhook routes respond with HTTP 503 and `Retry-After` before request processing. Member cancellation and payment-update actions return `CLOSED` before session lookup or idempotency and the pricing page renders display-only plans while Paddle is closed.

The enabled billing-test activation and staff sponsor approval actions report `CLOSED` when new sales are paused. Staff handover closure reports `CLOSED` when the Paddle read-back is unavailable because Paddle is closed.

The authorized sponsor cron reports `sponsor_retention_dormant` for each hourly tenant pass. Mail runs through the delivery outbox with its own dispatch-time cutoff. The authorized GET includes mail outcomes in the tenant summaries. It returns HTTP 500 with `success: false` and the summaries when any tenant reports a failure, after running independent work for the other tenants. The public sponsor opt-out POST applies token authority in the billing mutation. Missing, ambiguous, revoked, consumed and expired origins receive the same public refusal.

The staff-detail RLS lane runs the hourly cron and public opt-out route proofs through `src/app/api/cron/sponsors/sponsor-routes.rls.test.ts` in a single restricted-role fixture.

`importMembers` checks `pilot/new_sales` in each sponsored registration transaction. At the first closed row the action returns `CLOSED` with the partial import summary. Earlier committed rows remain available.

The agent lead payment and status actions return `CLOSED` when `pilot/new_sales` refuses a payment start or a status-only conversion. The lead commands apply the check in the tenant write transaction.

Verification queue and detail responses include observedVersion alongside updatedAt. The role-guarded cash action requires that displayed version, plus a UUID v4 key for needs-info. Each caller retains an ambiguous intent and refreshes on conflict. Only rejection can report a pending notice. Needs-info commits its inbox notice with the decision and schedules best-effort email afterwards.

`resubmitCashAttemptAction` uses `defineAction` with the `agent` role and a strict input schema. The assigned agent can resubmit a cash attempt for a lead in the session tenant. Verification and resubmission return `CONFLICT` when another writer changes the observed cash attempt before the update. The losing transaction rolls back without a decision or resubmission audit.

`apps/web/src/lib/safe-action.ts:14-26` — `ActionResult<T>`, a **promise** of the union `ActionSuccess<T> | ActionError` (`{success:true,data?}` | `{success:false,error,code?,issues?}`): the alias wraps the promise at `:26`, so it types what an action returns, not the awaited value (corrected in the closing pass, review comment R3-C05); `:91-144` — `runAuthenticatedAction(handler)`, which resolves the session, throws on a missing tenant and maps `UnauthorizedError` / `MissingTenantError` to the codes `UNAUTHORIZED` / `MISSING_TENANT` (`:170-176`). Route handlers are reached by path, not by import. `apps/web/src/proxy.ts:8-10` does **not** run for `/api`.

**WP-02 part 1 (2026-11-19).** `apps/web/src/lib/safe-action.ts` now exports `defineAction` and `defineFormAction` (`:120`, `:129`): a definition with a literal `name`, a declared `basis` (`{ kind: 'role', roles }`, with roles from shared-auth's catalogue `ROLES` (`packages/shared-auth/src/permissions.ts`), or `{ kind: 'self' }`; `public` is refused at definition time in every environment until the flip PR of CHK-04 and CHK-26), a strict input schema and a `subject` for the refusal record; both return the one `ActionResult<T>`. The WP-02 part 1b input guard captures and bounds the schema at definition, then builds a private Zod parser. After authentication and the declared basis pass, the guard takes an owned input snapshot, parses it and checks the handler copy against the captured shape. The handler receives plain objects, dense arrays and private Dates and Files. In this guard, async refinements are not supported in 1b-1; adding them later needs its own design and review. Use the exported `actionNormalizers` for the five admitted string normalisers. Prototype integrity failures reject at the wrapper boundary. Refusal subjects use the submitted ID, captured from the snapshot once it exists. An upload may hold the submitted File, the read buffer and the private File together. The transport body limit bounds that memory cost. A handler returns its value or `actionFailure(code, …)` (`safe-action.failure.ts`); a refusal (`REFUSAL_CODES`, `safe-action.types.ts`) of a caller with a session and a tenant is recorded once as an `action.refused` `audit_log` row through `writeAuditEvent` (`lib/audit.core.ts`); an anonymous caller (`UNAUTHORIZED`) or a session without a tenant (`MISSING_TENANT`) is refused with a warning and no audit row. `runAuthenticatedAction` (`:150`) stays for the unmigrated actions, which CHK-04's baseline records, and shares authentication, the classifier and the refusal record (operation `legacy`). `runPublicIntake` (`safe-action.public.ts`) is a pure function with no production caller. The registry of entries reachable without a session is `apps/web/src/lib/public-entry-points.json`.

WP-10 10.11 slice A uses a counted `subject` as the case or document target. A definition whose subject is `self` or `none` can declare a separate `refusalTarget` from its input. Legacy callers can pass an operation name, target and raw input in the second argument. Server code can use `markTargetRefused` to carry the actual lookup subject on a classified failure without altering its response. A guarded handler defaults to its parsed subject. Branded refusal codes retain their audit record, including concealed case refusals. The wrapper records through the caller's tenant authority and reports failed writes with fixed text, operation, code and error type.

**Named limit (10.11 slice A).** Legacy result compatibility applies to handler results whose promise behavior remains stable from handler resolution through wrapper completion. Results that acquire or change a callable `then` during refusal recording are unsupported. Such a result may reject or settle to a different answer, including apparent success. No current product handler was found with this behavior. Refusal recording remains awaited and authorization remains unchanged.

**WP-02 part 1b-2.** `apps/web/src/lib/safe-route.ts` exports `defineRoute` for session-backed POST, PUT, PATCH and DELETE handlers. Export the method directly from a literal definition with the matching method, a role or self basis, a refusal subject and strict schemas for the input parts it accepts. The wrapper checks browser origin and fetch metadata, optional rate limiting, session and basis, then parses params, query and bounded JSON. The handler receives the established protected action context and returns data, a branded action failure or an explicit `routeReply`. Responses use `Cache-Control: no-store`. Authenticated refusals use the action refusal writer. CHK-04 recognizes this form for session writes.

`defineRoute` and the legacy `guardSessionWrite` helper share the origin check in `lib/safe-route.origins.ts`. The check requires an exact configured origin and `Sec-Fetch-Site: same-origin` before session lookup, rate limits, or body reads. `defineRoute` records origin refusals through the action refusal writer. The legacy handlers require JSON or multipart according to their body contract. Data deletion also accepts an empty body without a content type. Every client needs a valid session and the declared basis. Handlers must return typed failures for errors derived from submitted data and reserve throws for errors from server code and dependencies.

Exercise browser writes locally on a configured origin that the browser treats as trustworthy, such as the `ida.localhost` origin in the Chromium gate. Browsers omit Fetch Metadata on plain HTTP `nip.io` aliases.

`node scripts/ci/session-write-check.mjs .` scans writing route exports and their re-exports for cookie-session mutations without `defineRoute` or an early `guardSessionWrite` call. The existing entry-point check reports these findings pending the R-10 trial on the last 20 merged PRs.

### Scheduled work (WP-14 PR 1)

[`lib/cron/scheduled-jobs.ts`](lib/cron/scheduled-jobs.ts) exports the read-only `scheduledJobs` inventory of cron routes and Inngest timers. Engagement, NPS and dunning return a literal 410 before authentication, rate limiting or job work. Public NPS token submission and sponsor opt-out remain available independently. The sponsor cron has no schedule and keeps its bearer contract during the WP-09 compatibility transition. Forecast snapshot backfill is bearer-authenticated and manual-only. `/api/cron/notifications` is an unscheduled bearer-authenticated GET that can drain due notification deliveries and returns HTTP 500 if any tenant sweep fails.

The forecast snapshot GET route is bearer-authenticated and dormant, with no Vercel schedule. The route stores its outcome for every tenant; WP-15 owns monitoring and alerts. `lib/cron/forecast-snapshot-last-success.ts` accepts a response as a success only for a valid completed run in which every considered item succeeded, with zero failures, deferrals and version conflicts. A timeout counts as a work-item failure. The existing HTTP 200 response can also report a partial run.

`/api/inngest` serves `notification-deliveries`, policy extraction, claim intake extraction and legal document extraction in cloud mode. The notification worker runs every five minutes (`*/5 * * * *`). Its signed execution mints an Inngest capability and drains due records through WP-11's per-tenant authorities. The `membership-renewal-notices` timer is defined and not served (dormant). GET returns authenticated SDK introspection with `Cache-Control: private, no-store` and `Vary: x-inngest-signature`, or an uncacheable generic 401. POST and PUT use the SDK's signature validation. Their HTTP 401 responses carry `Cache-Control: private, no-store`, including when `INNGEST_STREAMING=force`. The receiver's SDK adapter omits the streaming response transform. PUT returns a signed, read-only manifest for in-band sync and refuses out-of-band and environment-forced fallback before delegation. The SDK accepts its primary and fallback signing keys. The registry records the three methods separately.

**Registry and last success.** [`lib/cron/scheduled-work.ts`](lib/cron/scheduled-work.ts) is the registry of jobs: state, one mechanism, schedule (the intended one while dormant), entry points, activation step and, for a sending job, its real-database delivery proofs. Every run stores its outcome per tenant with `recordScheduledRun`: no cause moves the last success, any cause moves the last failure. A job in several passes stores a success only when its last pass ends and no pass failed for that tenant. The rows are `tenant_settings` of category `scheduled_job_runs` (`recordScheduledJobRun` in `@interdomestik/database`), one per tenant and job, with codes only. `readScheduledWorkStatus(authority)` joins registry and rows for an administrator; no screen shows it yet. A job that is switched off for a tenant records nothing.

To add a job: (1) add an entry to `scheduledWork`, dormant, with its schedule and `deliveryProof: null` if it sends nothing; (2) write the work of one tenant as a function that returns `{ causes }` and pass it to `runScheduledWork(id, ingress, runTenant)`, which lists the tenants, keeps the time budget, catches, and stores the outcome (add your cause codes to the fixed list in `packages/database/src/scheduled-job-runs.ts`; any other text is stored as `unknown`); (3) wrap that call in an Inngest function whose id and cron are those of the entry, throw `NonRetriableError` when the result is not `ok`, and add the id to `scheduledJobs.inngestTimers` as dormant. Do not add it to `inngestFunctions`: serving a timer is WP-15's step. The tests of both registries fail until the three places agree.

## Owned tables

None of its own: this layer writes the tables of `packages/database` through the domain packages or directly. That is the problem to watch — **124 of 348 write sites are in the web app, and 24 of 81 written tables have more than one writer** (MAIN-07, `docs/engineering/DIRECTION.md:53`); no check enforces layers inside the app (MAIN-06).

## Invariants

- **Every exported server action passes the wrapper — NOT ENFORCED and largely false.** MEASURED (`A/raw/R2b/corrections/c10-baselines.json`, `chk04`, at this SHA): 92 `'use server'` files with **232** counted exports; **76 files reach the wrapper by neither route**, 14 reference `runAuthenticatedAction` directly and 2 through a re-export — **16 of 92**. (The same file records its limit: whether each individual export is _built_ by the wrapper needs a syntax-tree check and was not measured.)
- Authorization inside an action — **opt-in across 12 guard helpers**, not a property of the wrapper (SEC-06, `apps/web/src/lib/safe-action.ts:91-144`, `A/modules/security.md:146`).
- Every entry point validates its input — **NOT ENFORCED**: R1's surface inventory counts 282 entry points (50 route × method + 232 actions), 88 actions and 6 routes without validation, 182 actions and 16 routes without a limiter (`A/modules/security.md:31-40`). The action figures are **mechanical** (lead level), the route figures mostly read.
- A body is parsed by a schema before it is written — **NOT ENFORCED**: an unvalidated body is spread into a notification-preference write, letting a signed-in user set `userId` and write another user's row (SEC-02, S0, `apps/web/src/app/api/settings/notifications/_core.ts:107-118`).
- An action that creates a row requires a session — **NOT ENFORCED** on four rows: `sendThankYouLetter` and `previewThankYouLetter` have no checks at all and no production importer (SEC-01), and `createCommission` has no role check (SEC-04, `apps/web/src/actions/commissions.core.ts:31-56`). `submitLead` inserts a `leads` row for a caller without a session and has no rate limit (SEC-10, `apps/web/src/actions/leads.core.ts`, whose sole importer `components/claims/call-me-now-dialog.tsx:13` is mounted nowhere — MEASURED in `A/raw/R2b/entry/public-entry-inventory.md:141`).
- A failure is observable — **NOT ENFORCED**: 263 of 573 server-side catch blocks discard the error, logging is 531 unstructured console calls and the structured logger has no importer (SCTX-06); the admin claims list and the Ops Center return a typed `read_failed` and offer a retry (SCTX-11), but `getAdminClaimStats` still returns zeros after an error and no screen may show them; the Sentry scrubber removes tenant, user, entity and message and there is no request correlation id (SCTX-05).
- A tenant transaction is not nested — **NOT ENFORCED**, and one of the two known offenders is in this layer: `apps/web/src/features/admin/verification/server/mutations/verify-attempt.ts:92,166` calls `apps/web/src/lib/notifications/recipient-role.ts:18`, which opens a second transaction; the member membership page does the same through `apps/web/src/app/[locale]/(app)/member/membership/_core.ts:57,82` → `apps/web/src/lib/entity-disclosure.core.ts:76` (DATA-13). Neither can complete on the hosting platform, where each pool holds one connection (`packages/database/src/db.ts:40-41`).

### W3-1 multipart writing contract

An evidence POST can declare `mode: 'multipart'`, `basis: { kind: 'officeOrSelf' }`,
the claim subject from `query.claimId`, a rate limit and a required `preflight`.
The wrapper checks one session and its principal, selects office (staff, admin,
tenant_admin, super_admin) or self (member, legacy user) and requires current
member acceptance. The preflight must explicitly approve the external claim,
case scope, origin and any required header intent before the body is read.
Both callbacks receive the same protected context and selected branch.

The fixed form allows one evidence file (4 MiB), category, locale, optional
consent and information request, and an optional matching claim ID in either
field order. The complete request is capped at 4 MiB + 64 KiB. The handler
receives the admitted claim ID. Multipart refusals require an audit outcome
under the authenticated authority. A failed write returns 503. The failure
catalogue adds conflict (409), payload too large (413) and unsupported media
type (415). JSON keeps its existing schemas, file ban and 1 MiB ceiling.
Both modes count bytes as chunks arrive and cancel on the first chunk over
the limit. The wrapper and the legacy parser share localized upload errors
through `lib/evidence-upload-error-response.ts`.
This wrapper increment leaves the five legacy evidence entries in place.

## Tenant boundary

Admin claim detail resolves its verified session and authority once for the
detail, document metadata and assignable staff reads. Its optional
`documentsAfter`, `staffAfter` and `staffSearch` query parameters only steer
pagination and search. Home details are looked up through the guarded caller
for the exact claim selected by the restricted read.

WP-10 public intake resolves the tenant from request headers using the release-specific ingress table. The server checks `pilot/public_intake` under the public site authority before action work starts and uses that authority for the effect. Pricing also requires `pilot/new_sales` and a matching checkout tenant. Draft create and update use the filing screen's active-membership check to admit verified owners under the same tenant authority. Other signed-in owners still need open `pilot/public_intake` and verified email to write drafts. Draft writes always require a session.

The web build scripts check the release environment before Next inlines public settings. The Next production build phase verifies that the supplied manifest matches the refused public names resolved from the build environment. The Node server checks the manifest and runtime environment in `instrumentation.ts` at startup. Production refusal messages list variable names.

A hosted release also prints one `[startup-settings]` line at start (`lib/startup-settings/`): names, reasons and public identities, never a secret value. A production release stops when a required setting is missing, malformed, shared by two secrets, on an untrusted host or of another project, when the two database addresses name different databases, or when the public tenant is not the pilot entity. Staging prints the same line and starts.

The tenant comes from the session's authority, resolved per request (`apps/web/src/lib/tenant-authority.server.ts:27-47`) and carried into `withTenantAuthority`. An exported action that _takes_ an authority argument is safe by construction: a client cannot produce a registered token (`A/modules/tenancy.md:170`). The proxy is not a tenant source and never sees `/api` (`apps/web/src/proxy.ts:8-10`), so route handlers get no proxy-set header and no proxy security header (SEC-07).

## Where a new entry point goes (added after the drill of R3)

A new server action is a file `apps/web/src/actions/<area>/<name>.ts` that begins with `'use server'` (place: `apps/web/src/actions/staff-claims/information-request.ts:1-29`). It is the body of `runAuthenticatedAction` and takes the session and the tenant authority from the context that the wrapper hands it (`apps/web/src/lib/safe-action.ts:30-42,91-144`); it holds no context helper and copies none of the 24 `context.core.ts` files. Since WP-02 part 1 a new action is built with `defineAction` or `defineFormAction` and a declared basis, a strict input schema and a subject (R-05); an entry that needs no session also stands in `apps/web/src/lib/public-entry-points.json`. A new route handler is added only when a caller that is not this application needs one; `/api` gets nothing from the proxy and authorizes itself (R-34).

## Live and not live

A caller **without a session** reaches, per `A/raw/R2b/entry/public-entry-inventory.md`: the whole `/api/auth/*` surface including `POST /api/auth/sign-up/email`, which is enabled, guarded by a tenant-context check only and **has no mounted UI** (`:35`); the e-mailed-code paths; Free Start, of which three entries need **no** session — the intake `submitFreeStartIntake` (`apps/web/src/actions/free-start/submit.core.ts:46-64`, "anonymous public intake"), the claim-pack action and the e-mailed code of "secure save" (`:67-69`) — while its six draft actions need one (`:70`); the E2E helper route `/api/e2e/branches`, which is closed only while `E2E_API_SECRET` is unset and, with the secret configured, accepts a request that carries it under `NODE_ENV=production` too (`apps/web/src/app/api/e2e/branches/route.ts:18-43`; WP-10 makes production refuse the variable); pages without a session (section C); 13 route handlers without authentication, all of which R1 judged intended or inert (`A/modules/security.md:42`); and 10 action rows without authentication, 4 of them a real gap (`A/modules/security.md:44`). Section H lists what a closure **must not break**: the activation invite → password-reset chain, sign-in by password and by code, session reads, the sponsor opt-out link, claim tracking by token and share packs (`…/public-entry-inventory.md:199-212`). Not live: `RegisterForm` is referenced only by its own test and `/[locale]/register` redirects to `/pricing` (`:35`); the dead prototype and legacy entry points of SEC-09; four cron routes have no scheduler in the repository (MAIN-11; SCTX-08 is another name of the same record).

## Proxy: identical tenant cookie on homepage actions (WP-10, owner 2026-11-24 "Yes, approve")

Since 2026-12-23 (R-37) this holds for server actions on every route, not only the homepage.

`apps/web/src/lib/proxy-logic.ts` does not re-issue the `tenantId` cookie for a server-action POST (`next-action`, no
`x-nextjs-data`) on any route whose incoming cookie already equals the host-resolved tenant, so Next does not read the
whole route again after every action. Every other request writes the cookie as before, and every hardening header is set in
every case (`proxy-secure.ts:97-112`). Regression matrix: `proxy-front-door.test.ts` and `proxy-action-cookie.test.ts`.

**What an action must do itself.** Next reads the route again only when the action calls `revalidatePath` or `refresh`, or
the caller calls `router.refresh`. Without one of them the open page keeps its data, and so does a page reached with the
browser's Back button. An action that changes data a page shows must therefore refresh explicitly, and so must a refused
plain form that shows no message. Prefer `refresh` in the action: it also works when the page is left before the answer.
`refresh` keeps pages that a link loaded in full ahead of time (`prefetch`, today the Members and Agents links of the admin
menu); a change shown there needs `revalidatePath`. The audit log is a page too: an action that only writes an entry must refresh. Browser proof:
`e2e/gate/tenant-cookie-action-refresh.spec.ts` and `e2e/gate/tenant-cookie-back-navigation.spec.ts`.

**What the skip omits.** It keeps the host-resolved tenant, the session authority and every configured hardening
header. It omits only `Set-Cookie` (and Next's `x-middleware-set-cookie`) for `tenantId`, so that response does not renew
the cookie: a matching cookie keeps its current expiry instead of a fresh 30 days, and `Path=/`, `HttpOnly`,
`SameSite=Lax` and the request-dependent `Secure` flag are not reapplied (`tenant/tenant-cookie.ts:17-29`). The next
request that reaches the cookie write sets it again, for example a page GET on the tenant host; responses that never
write a tenant cookie (the country-host cutover redirect, `proxy-logic.ts:14-18`) do not. The owner approved this omission.

**Named limit.** Next 16.4.5 normalizes transport paths such as `/<locale>.rsc` before the proxy runs and passes no marker
(`node_modules/next/dist/server/web/adapter.js:113`), so the omission applies to them under the same condition. Pages
Router data requests (`/_next/data/…json`) carry `x-nextjs-data`, set by the Next router before the adapter
(`server/lib/router-utils/resolve-routes.js:272`), and still write the cookie. The matrix asserts both through the
installed adapter.

## Tests to run

The staff claim page's `staff-claim-register` companion wires the existing register and evidence reads to their page links. `ClaimCorrespondenceOutboundFields` renders the outbound form fields. Verify these through the staff claim route and staff claim component unit suites.

WP-12 adds four `staffClaims` actions in `actions/staff-claims/recipient-proof.ts`.
Strict transport schemas accept case and correspondence IDs, dispatch proof, observation
evidence or correction input. The existing domain commands own validation and live staff
assignment under the session authority. Unreachable IDs return `NOT_FOUND`. The reader
returns the saved dispatch, frozen file times and observation history to the assigned staff
register. After a lost answer, a mounted editor retries the same payload and correlation ID.

The `admin-claim-detail-paging.spec.ts` gate uses the restricted reader entry point. Its private helpers cover document pagination, concurrent access changes, and the optional EXPLAIN budget using the guarded fixture controller and restricted reader connection. The gate also checks the detail page's ready marker and document panel.

The web app's unit suite (vitest) and the Playwright e2e suite under `apps/web/e2e/`. The unit suite runs in CI inside the coverage step: `.github/workflows/ci.yml:138` (`pnpm coverage:gate`, whose `test:coverage` runs the web suite, `shared-auth` and every `domain-*` package, `package.json:86-87`; the step is skipped when coverage is reused, `ci.yml:137`). The browser suites run at `ci.yml:184` (`e2e:guards`) and `ci.yml:202` (`e2e:gate`) and in `e2e-pr.yml` and `e2e-nightly.yml` (the unit's reading). Since WP-02 part 1, CHK-04 (the wrapper), CHK-05 (write provenance), CHK-05b (cast response bodies), CHK-26 (the public-entry registry, both directions) and UNAUTH-TEXT run as one script, `node scripts/ci/server-mutation-check.mjs --base <sha>`, in the advisory workflow `server-mutation-report.yml` against `scripts/ci/server-mutation-baseline.json`; every check is in `report` mode until its own flip PR. Their fixture tests are `scripts/ci/server-mutation-check.*.test.mjs`; the refusal row's row policy is tested by `packages/database/test/audit-log-refusal-rls.test.ts` (`test:rls`). CHK-08 (catch clauses) and CHK-20 (the result type) remain proposals.

## Do not reach into

A domain package's deep path from a route handler or an action, rather than its declared exports (MAIN-06/MAIN-07 are the measured consequence). `dbAdmin` or `packages/database/src/db.ts` from a feature. Opening a second tenant transaction from a helper that already received a `tx` (DATA-13).

## Decided for this module (owner, 2026-11-17; a decision, not a verified property of today's code)

- A service worker never caches an authenticated response, and sign-out clears the caches (answer 27 e).

## Open findings

SEC-01 to SEC-13 (`A/modules/security.md:141-149`; SEC-10 to SEC-13 added in R2b; SEC-12 is S3 since R3), SCTX-01 to SCTX-17 as far as each has a record of its own (`A/modules/server-context-and-diagnosability.md:207-218`; SCTX-04, SCTX-08 and SCTX-12 are recorded as CASE-07, MAIN-11 and BIL-13), MAIN-06, MAIN-07, DATA-13. Work packages: WP-01 (the unvalidated body, the unguarded exported actions, the two nested transactions), WP-02 (the wrapper with a declared basis and a schema), WP-10 (the closed pilot and the entry registry).

## WP-12.1 pilot evidence and member claim detail

The `e2e/gate/claim-correspondence-inbound.spec.ts` pre-check covers PDF publication, member access and rollback. The `e2e/gate/claim-correspondence-cutover.spec.ts` gate covers provider credential expiry, with staff action capture and replay in `claim-correspondence-cutover-actions.fixture.ts`. The inbound member fixture holds member setup, access and rollback helpers for these gate specs.

Pilot uploads use a committed visibility decision and a signed create-only form capped at 1 MiB. The staff register presents received citations through the ordinary audited download route. The mounted MK member detail rechecks the authenticated owner in the evidence statement. The unmounted older member claim detail `_core.ts` still splits its owner and document reads and needs the same current-owner binding before reuse.

## Release preparation build identity

The preparation build generates the typed release stamp only in disposable contexts. The health
service prefers its compiled commit and environment and retains the public build metadata shape.
The checked-in null stamp selects the existing runtime metadata fallback. Both preparation
builders validate their effective settings in the Next preflight after environment loading.

The member cases page reads `status`, `search` and `page` from its address and calls
`getMemberCases` after member acceptance. The list query obtains the same request's cached
admission and uses its authority to open the tenant transaction. Counts, rows and
the earliest waiting request are rendered from the same result. The candidate and request reads
are repeated around page hydration. A changed snapshot is retried twice before the page offers
a retry at the same address. Drafts remain visible under All and Draft.

`GET /api/claims` retains its existing admission and generic list response. The retired
`memberView=1` projection, including its viewer and next-request fields, has no callers.
The page and route share input parsing. A page value that is not a positive safe integer
defaults to 1. A marked upload link from a next step checks the request again on arrival.
